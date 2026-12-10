"""
Authentication API endpoints
JWT-based authentication with multi-owner support
"""
from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.security import OAuth2PasswordBearer, OAuth2PasswordRequestForm
from pydantic import BaseModel
from datetime import datetime, timedelta, timezone
from typing import Optional
import jwt
import re
import os
import sys
sys.path.append(os.path.dirname(os.path.dirname(os.path.dirname(__file__))))

from auth import AuthManager, DEVICE_KEY_PREFIX

#: The only path a phone access key may write to (api/capture.py).
PHONE_CAPTURE_PATH = "/api/capture/notifications"
PHONE_REVIEW_PATH = re.compile(r"/api/phone/proposals/\d+/(accept|skip|already)")

# Configuration
SECRET_KEY = os.getenv("JWT_SECRET_KEY")
if not SECRET_KEY:
    raise ValueError(
        "JWT_SECRET_KEY environment variable is not set. "
        "This is required for secure authentication. "
        "Please set it before starting the application."
    )
ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = 30
REFRESH_TOKEN_EXPIRE_HOURS = 24
#: However often it is refreshed, a session ends this long after its sign-in.
SESSION_MAX_DAYS = 30

router = APIRouter()
oauth2_scheme = OAuth2PasswordBearer(tokenUrl="api/auth/token")

# Resolved centrally so every module reads and writes the same database.
# These used to recompute it from __file__ + DATABASE_PATH, which ignored
# DATA_DIR and could point auth at a different file from everything else.
from deps import DB_PATH, lazy_auth_manager
auth_mgr = lazy_auth_manager   # built on first use; see backend/deps.py

# Pydantic models
class Token(BaseModel):
    access_token: str
    refresh_token: Optional[str] = None
    token_type: str
    user: dict

class RefreshRequest(BaseModel):
    refresh_token: str

class TokenData(BaseModel):
    username: Optional[str] = None

class User(BaseModel):
    username: str
    is_admin: bool = False
    #: Set when the request came with a phone access key rather than a login.
    device_key_id: Optional[int] = None

class UserCreate(BaseModel):
    username: str
    email: Optional[str] = None
    password: str
    is_admin: bool = False

class UserUpdate(BaseModel):
    email: Optional[str] = None
    is_admin: Optional[bool] = None

class PasswordChange(BaseModel):
    old_password: str
    new_password: str
    revoke_device_keys: bool = False

class LogoutEverywhere(BaseModel):
    revoke_device_keys: bool = False

class DeviceKeyCreate(BaseModel):
    name: str

class AdminPasswordReset(BaseModel):
    new_password: str
    require_change_on_login: bool = True

class MFASetup(BaseModel):
    secret: str
    qr_code: str

class MFAVerify(BaseModel):
    token: str

def client_ip(request: Request) -> Optional[str]:
    """The address a request really came from.

    Behind the Cloudflare tunnel every request reaches nginx from cloudflared,
    which passes the visitor in CF-Connecting-IP; nginx passes its own peer in
    X-Real-IP. X-Forwarded-For was used before, but its first entry is whatever
    the client chose to send.
    """
    return (request.headers.get("cf-connecting-ip")
            or request.headers.get("x-real-ip")
            or (request.client.host if request.client else None))


def session_tokens(user_data: dict, session_start: Optional[int] = None) -> dict:
    """An access and a refresh token for a user, carrying their token version.

    The refresh token remembers when the session began, which caps it at
    SESSION_MAX_DAYS however often it is refreshed.
    """
    claims = {"sub": user_data["username"], "tv": user_data.get("token_version") or 0}
    start = session_start or int(datetime.now(timezone.utc).timestamp())
    return {
        "access_token": create_access_token(
            claims, expires_delta=timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES)),
        "refresh_token": create_refresh_token({**claims, "sess": start}),
        "token_type": "bearer",
    }


#: Reachable while a password change is still owed: signing in, managing your
#: own sign-in, and changing the password itself. Financial data waits.
_PASSWORD_CHANGE_PATHS = "/api/auth/"


def create_access_token(data: dict, expires_delta: Optional[timedelta] = None):
    """Create JWT access token"""
    to_encode = data.copy()
    if expires_delta:
        expire = datetime.now(timezone.utc) + expires_delta
    else:
        expire = datetime.now(timezone.utc) + timedelta(minutes=15)
    to_encode.update({"exp": expire, "type": "access"})
    encoded_jwt = jwt.encode(to_encode, SECRET_KEY, algorithm=ALGORITHM)
    return encoded_jwt

def create_refresh_token(data: dict) -> str:
    """Create JWT refresh token (24-hour expiry)"""
    to_encode = data.copy()
    expire = datetime.now(timezone.utc) + timedelta(hours=REFRESH_TOKEN_EXPIRE_HOURS)
    to_encode.update({"exp": expire, "type": "refresh"})
    return jwt.encode(to_encode, SECRET_KEY, algorithm=ALGORITHM)

def get_current_user(request: Request, token: str = Depends(oauth2_scheme)):
    """Verify a login token or a phone access key and return the user.

    A login token must carry the user's current token version: a password
    change or "Log out everywhere" bumps it, which ends every session at once.
    A phone key is read-only and never acts as an admin, whatever its owner is.
    """
    credentials_exception = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Could not validate credentials",
        headers={"WWW-Authenticate": "Bearer"},
    )

    if token.startswith(DEVICE_KEY_PREFIX):
        key = auth_mgr.find_device_key(token)
        if key is None or not key["is_active"]:
            raise credentials_exception
        disconnecting = (request.method == "DELETE"
                         and request.url.path.endswith("/api/auth/device-keys/current"))
        # The writes a phone may make, agreed with the user: handing over the
        # payment notifications it saw (api/capture.py), and since 2.67.0
        # reviewing them: accept as suggested, skip, already entered.
        capturing = (request.method == "POST"
                     and request.url.path.rstrip("/") == PHONE_CAPTURE_PATH)
        reviewing = (request.method == "POST"
                     and PHONE_REVIEW_PATH.fullmatch(request.url.path.rstrip("/")) is not None)
        if request.method != "GET" and not disconnecting and not capturing and not reviewing:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN,
                                detail="A phone access key can only read")
        if key["requires_password_change"] and not request.url.path.startswith(_PASSWORD_CHANGE_PATHS):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN,
                                detail="Change your password on the website first")
        return User(username=key["username"], is_admin=False, device_key_id=key["id"])

    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
        username: str = payload.get("sub")
        if username is None:
            raise credentials_exception
        # Reject refresh tokens used as access tokens
        if payload.get("type") == "refresh":
            raise credentials_exception
        # Reject MFA-pending tokens used as access tokens
        if payload.get("mfa_pending"):
            raise credentials_exception
    except jwt.PyJWTError:
        raise credentials_exception

    user_data = auth_mgr.get_user_by_username(username)
    if user_data is None:
        raise credentials_exception
    if payload.get("tv", 0) != (user_data.get("token_version") or 0):
        raise credentials_exception

    # A disabled account must stop working immediately. Without this the
    # "disable user" action did nothing until the token expired, which made the
    # button in the UI misleading.
    if not user_data.get("is_active", 1):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Account is disabled",
        )
    # Enforced here, not only by the website, which the API does not depend on.
    if (user_data.get("requires_password_change")
            and not request.url.path.startswith(_PASSWORD_CHANGE_PATHS)):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN,
                            detail="Change your password first")

    # Map role to is_admin boolean
    is_admin = user_data.get("role") == "admin"
    return User(username=user_data["username"], is_admin=is_admin)

@router.post("/token", response_model=Token)
def login(request: Request, form_data: OAuth2PasswordRequestForm = Depends()):
    """Login endpoint - returns JWT token"""
    # authenticate() records these in login_history. They used to be omitted, so
    # every row had NULL ip_address / user_agent and the Security page showed
    # empty columns. Behind nginx the real client is in X-Forwarded-For.
    ip_address = client_ip(request)
    user_agent = request.headers.get("user-agent")

    success, message, user_data = auth_mgr.authenticate(
        form_data.username,
        form_data.password,
        ip_address=ip_address,
        user_agent=user_agent,
    )

    if not success or not user_data:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=message,
            headers={"WWW-Authenticate": "Bearer"},
        )

    # Check if MFA is required
    if user_data.get("mfa_required"):
        # Return temporary token that requires MFA verification
        temp_token = create_access_token(
            data={"sub": form_data.username, "mfa_pending": True},
            expires_delta=timedelta(minutes=5)
        )
        return {
            "access_token": temp_token,
            "token_type": "bearer",
            "user": {
                "username": user_data["username"],
                "is_admin": user_data.get("role") == "admin",
                "mfa_required": True
            }
        }

    return {
        **session_tokens(auth_mgr.get_user_by_username(user_data["username"])),
        "user": {
            "username": user_data["username"],
            "is_admin": user_data.get("role") == "admin",
            "mfa_enabled": user_data.get("mfa_enabled", False),
            # The column was maintained on every path — default admin, admin
            # reset — but never surfaced, so the forced password change never
            # actually happened. The frontend routes on this flag.
            "requires_password_change": bool(user_data.get("requires_password_change", False)),
        }
    }

@router.post("/mfa/verify", response_model=Token)
def verify_mfa(request: Request, mfa_data: MFAVerify, token: str = Depends(oauth2_scheme)):
    """Verify MFA token and return full access token.

    Wrong codes count towards the lockout like wrong passwords, so the code
    cannot be guessed once the password is known.
    """
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
    except jwt.PyJWTError:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token")
    if not payload.get("mfa_pending"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST,
                            detail="MFA verification not required")

    user_data = auth_mgr.get_user_by_username(payload.get("sub") or "")
    if not user_data:
        raise HTTPException(status_code=404, detail="User not found")
    ip_address, user_agent = client_ip(request), request.headers.get("user-agent")

    locked = auth_mgr.lockout(user_data, ip_address)
    if locked:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED,
                            detail=f"{locked}: sign in again later")
    if not auth_mgr.verify_mfa_code(user_data['id'], mfa_data.token):
        auth_mgr.record_mfa_failure(user_data, ip_address, user_agent)
        locked = auth_mgr.lockout(user_data, ip_address)
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED,
                            detail=f"{locked}: sign in again later" if locked else "Invalid MFA token")

    auth_mgr.record_login_success(user_data, ip_address, user_agent)
    return {
        **session_tokens(user_data),
        "user": {
            "username": user_data["username"],
            "is_admin": user_data.get("role") == "admin",
            "mfa_enabled": True,
            "requires_password_change": bool(user_data.get("requires_password_change", False)),
        }
    }

@router.post("/refresh", response_model=Token)
def refresh_token(refresh_data: RefreshRequest):
    """Exchange a valid refresh token for new access + refresh tokens.

    The session keeps the start it was signed in at, so refreshing cannot keep
    it alive beyond SESSION_MAX_DAYS; a bumped token version ends it.
    """
    invalid = HTTPException(status_code=status.HTTP_401_UNAUTHORIZED,
                            detail="Invalid refresh token")
    try:
        payload = jwt.decode(refresh_data.refresh_token, SECRET_KEY, algorithms=[ALGORITHM])
    except jwt.ExpiredSignatureError:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED,
                            detail="Refresh token expired")
    except jwt.PyJWTError:
        raise invalid
    if payload.get("sub") is None or payload.get("type") != "refresh":
        raise invalid

    user_data = auth_mgr.get_user_by_username(payload["sub"])
    if user_data is None or not user_data.get("is_active", 1):
        raise invalid
    if payload.get("tv", 0) != (user_data.get("token_version") or 0):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED,
                            detail="Signed out: sign in again")
    # Tokens from before 2.17 carry no start: their session starts now.
    started = payload.get("sess") or int(datetime.now(timezone.utc).timestamp())
    if datetime.now(timezone.utc).timestamp() - started > SESSION_MAX_DAYS * 86400:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED,
                            detail="Session expired: sign in again")

    return {
        **session_tokens(user_data, session_start=started),
        "user": {
            "username": user_data["username"],
            "is_admin": user_data.get("role") == "admin",
            "mfa_enabled": user_data.get("mfa_enabled", False),
            "requires_password_change": bool(user_data.get("requires_password_change", False)),
        },
    }

@router.get("/me", response_model=User)
def read_users_me(current_user: User = Depends(get_current_user)):
    """Get current user info"""
    return current_user


class Appearance(BaseModel):
    #: 'classic' or 'new'
    look: str
    #: for the new look: 'device', 'light' or 'dark'
    theme: str = "device"


@router.get("/appearance")
def get_appearance(current_user: User = Depends(get_current_user)):
    """This person's look (Settings › Appearance). Classic unless they chose the new one."""
    return auth_mgr.get_appearance(current_user.username)


@router.put("/appearance")
def set_appearance(appearance: Appearance, current_user: User = Depends(get_current_user)):
    """Save this person's look; it follows them on every device."""
    if appearance.look not in auth_mgr.UI_LOOKS:
        raise HTTPException(status_code=400, detail="The look must be 'classic' or 'new'")
    if appearance.theme not in auth_mgr.UI_THEMES:
        raise HTTPException(status_code=400, detail="The theme must be 'device', 'light' or 'dark'")
    if not auth_mgr.set_appearance(current_user.username, appearance.look, appearance.theme):
        raise HTTPException(status_code=404, detail="User not found")
    return auth_mgr.get_appearance(current_user.username)

@router.post("/register", response_model=dict)
def register_user(user_create: UserCreate, current_user: User = Depends(get_current_user)):
    """Register new user (admin only)"""
    if not current_user.is_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only admins can create new users"
        )

    # Create user
    # Note: email defaults to username@local.app if not provided
    role = 'admin' if user_create.is_admin else 'user'
    email = user_create.email if user_create.email else f"{user_create.username}@local.app"
    success, message = auth_mgr.create_user(
        username=user_create.username,
        email=email,
        password=user_create.password,
        role=role,
        requires_password_change=False
    )

    if not success:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=message
        )

    return {"message": "User created successfully", "username": user_create.username}

@router.post("/change-password")
def change_password(
    request: Request,
    password_data: PasswordChange,
    current_user: User = Depends(get_current_user)
):
    """Change user password.

    Every other session ends (the token version moves on); this one gets fresh
    tokens in the response. Phone keys are revoked only when asked.
    """
    # Authenticate with old password
    success, message, user_data = auth_mgr.authenticate(
        current_user.username,
        password_data.old_password,
        ip_address=client_ip(request),
        user_agent=request.headers.get("user-agent"),
    )

    if not success or not user_data:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect current password"
        )

    # Update password
    success, message = auth_mgr.update_user_password(
        user_data['id'],
        password_data.new_password,
        clear_password_change_requirement=True
    )

    if not success:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=message
        )
    if password_data.revoke_device_keys:
        auth_mgr.revoke_all_device_keys(user_data['id'])

    fresh = auth_mgr.get_user_by_username(current_user.username)
    return {
        "message": "Password changed successfully",
        **session_tokens(fresh),
        "user": {
            "username": fresh["username"],
            "is_admin": fresh.get("role") == "admin",
            "mfa_enabled": bool(fresh.get("mfa_enabled")),
            "requires_password_change": False,
        },
    }


@router.post("/logout-all")
def logout_everywhere(request_data: LogoutEverywhere,
                      current_user: User = Depends(get_current_user)):
    """End every session of this user, this one included; optionally revoke phone keys."""
    if current_user.device_key_id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN,
                            detail="A phone access key can only read")
    user_data = auth_mgr.get_user_by_username(current_user.username)
    auth_mgr.bump_token_version(user_data['id'])
    revoked = auth_mgr.revoke_all_device_keys(user_data['id']) if request_data.revoke_device_keys else 0
    return {"message": "Signed out everywhere", "device_keys_revoked": revoked}


# ── Phone access keys ────────────────────────────────────────────────────────

@router.post("/device-keys")
def create_device_key(key_data: DeviceKeyCreate, current_user: User = Depends(get_current_user)):
    """A read-only key for the phone app, returned this once.

    Created from a signed-in session (password, and MFA when on), never from
    another key.
    """
    if current_user.device_key_id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN,
                            detail="A phone access key can only read")
    user_data = auth_mgr.get_user_by_username(current_user.username)
    key_id, key = auth_mgr.create_device_key(user_data['id'], key_data.name)
    return {"id": key_id, "name": key_data.name.strip()[:80] or "Phone", "key": key}


@router.get("/device-keys")
def list_device_keys(current_user: User = Depends(get_current_user)):
    """Your phone keys still valid; an admin sees everyone's."""
    if current_user.is_admin:
        return {"keys": auth_mgr.list_device_keys()}
    user_data = auth_mgr.get_user_by_username(current_user.username)
    return {"keys": auth_mgr.list_device_keys(user_data['id'])}


@router.delete("/device-keys/current")
def revoke_this_device_key(current_user: User = Depends(get_current_user)):
    """The phone app disconnecting itself: revokes the key it signed in with."""
    if not current_user.device_key_id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST,
                            detail="Not signed in with a phone access key")
    auth_mgr.revoke_device_key(current_user.device_key_id)
    return {"message": "Phone disconnected"}


@router.delete("/device-keys/{key_id}")
def revoke_device_key(key_id: int, current_user: User = Depends(get_current_user)):
    """Revoke one of your keys (an admin, anyone's)."""
    if current_user.device_key_id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN,
                            detail="A phone access key can only read")
    user_data = auth_mgr.get_user_by_username(current_user.username)
    if not auth_mgr.revoke_device_key(key_id, None if current_user.is_admin else user_data['id']):
        raise HTTPException(status_code=404, detail="Key not found")
    return {"message": "Key revoked"}


@router.post("/mfa/setup", response_model=MFASetup)
def setup_mfa_endpoint(current_user: User = Depends(get_current_user)):
    """Setup MFA for current user"""
    # Get user data to get user_id
    user_data = auth_mgr.get_user_by_username(current_user.username)
    if not user_data:
        raise HTTPException(status_code=404, detail="User not found")

    success, secret, qr_code = auth_mgr.setup_mfa(user_data['id'])

    if not success:
        raise HTTPException(status_code=400, detail="Failed to setup MFA")

    return {
        "secret": secret,
        "qr_code": qr_code
    }

@router.post("/mfa/enable")
def enable_mfa(
    mfa_data: MFAVerify,
    current_user: User = Depends(get_current_user)
):
    """Enable MFA after verifying initial token"""
    # Get user data to get user_id
    user_data = auth_mgr.get_user_by_username(current_user.username)
    if not user_data:
        raise HTTPException(status_code=404, detail="User not found")

    # Verify and enable MFA
    success, message = auth_mgr.verify_and_enable_mfa(user_data['id'], mfa_data.token)

    if not success:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=message
        )

    return {"message": "MFA enabled successfully"}

@router.post("/mfa/disable")
def disable_mfa_endpoint(current_user: User = Depends(get_current_user)):
    """Disable MFA for current user"""
    # Get user data to get user_id
    user_data = auth_mgr.get_user_by_username(current_user.username)
    if not user_data:
        raise HTTPException(status_code=404, detail="User not found")

    success = auth_mgr.disable_mfa(user_data['id'])

    if not success:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Failed to disable MFA"
        )

    return {"message": "MFA disabled successfully"}

@router.get("/users")
def list_users(current_user: User = Depends(get_current_user)):
    """List all users (admin only)"""
    if not current_user.is_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only admins can list users"
        )

    users = auth_mgr.list_users()
    return {"users": users}

@router.get("/login-history")
def get_login_history(
    user_id: Optional[int] = None,
    limit: int = 50,
    current_user: User = Depends(get_current_user)
):
    """Get login history (admin can see all, users can see their own)"""
    # Get current user's ID
    user_data = auth_mgr.get_user_by_username(current_user.username)
    if not user_data:
        raise HTTPException(status_code=404, detail="User not found")

    # If user_id is specified and user is not admin, verify they're requesting their own history
    if user_id is not None and not current_user.is_admin:
        if user_id != user_data['id']:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You can only view your own login history"
            )

    # If user is not admin and no user_id specified, show their own history
    if not current_user.is_admin and user_id is None:
        user_id = user_data['id']

    history = auth_mgr.get_login_history(user_id=user_id, limit=limit)
    return {"history": history}

@router.put("/users/{user_id}")
def update_user(
    user_id: int,
    user_update: UserUpdate,
    current_user: User = Depends(get_current_user)
):
    """Update a user (admin only)"""
    if not current_user.is_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only admins can update users"
        )

    # Prevent admin from removing their own admin privileges
    user_data = auth_mgr.get_user_by_username(current_user.username)
    if user_data and user_data['id'] == user_id and user_update.is_admin is False:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot remove your own admin privileges"
        )

    # Update the user
    role = 'admin' if user_update.is_admin else 'user' if user_update.is_admin is not None else None
    success, message = auth_mgr.update_user(
        user_id=user_id,
        email=user_update.email,
        role=role
    )

    if not success:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=message
        )

    return {"message": "User updated successfully"}

@router.post("/users/{user_id}/reset-password")
def admin_reset_password(
    user_id: int,
    password_data: AdminPasswordReset,
    current_user: User = Depends(get_current_user)
):
    """Reset a user's password (admin only).

    Bypasses the old-password check so an administrator can unblock a user
    who has lost access. Also clears any active lockout / failed-attempt
    counters so the user can log in immediately with the new password.
    """
    if not current_user.is_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only admins can reset user passwords"
        )

    target = auth_mgr.get_user_by_id(user_id)
    if not target:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User not found"
        )

    success, message = auth_mgr.update_user_password(
        user_id,
        password_data.new_password,
        clear_password_change_requirement=not password_data.require_change_on_login
    )

    if not success:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=message
        )

    # When require_change_on_login=True, update_user_password leaves the flag
    # untouched — force it to 1 so the user is prompted on next login.
    if password_data.require_change_on_login:
        import sqlite3
        conn = sqlite3.connect(DB_PATH)
        try:
            conn.execute(
                "UPDATE users SET requires_password_change = 1, "
                "updated_at = CURRENT_TIMESTAMP WHERE id = ?",
                (user_id,)
            )
            conn.commit()
        finally:
            conn.close()

    # Clear lockout / failed attempts so the user can sign in right away.
    auth_mgr._reset_failed_attempts(user_id)

    return {"message": "Password reset successfully"}

@router.delete("/users/{user_id}")
def delete_user(
    user_id: int,
    current_user: User = Depends(get_current_user)
):
    """Delete a user (admin only)"""
    if not current_user.is_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only admins can delete users"
        )

    # Prevent admin from deleting themselves
    user_data = auth_mgr.get_user_by_username(current_user.username)
    if user_data and user_data['id'] == user_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot delete your own account"
        )

    # Delete the user
    success = auth_mgr.delete_user(user_id)
    if not success:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User not found"
        )

    return {"message": "User deleted successfully"}
