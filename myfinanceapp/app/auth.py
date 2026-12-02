"""
Authentication module for Finance Tracker
Handles user authentication, password hashing, and MFA.
"""

import hashlib
import secrets
import sqlite3
from pathlib import Path
from datetime import datetime, timedelta
from typing import Optional, Dict, Any, Tuple
import base64
import hmac
import struct
import time

import paths

# Optional: pyotp for TOTP MFA (install with: pip install pyotp)
try:
    import pyotp
    PYOTP_AVAILABLE = True
except ImportError:
    PYOTP_AVAILABLE = False


#: Phone access keys start with this, which is how a request tells one from a
#: login token.
DEVICE_KEY_PREFIX = "mfk_"


class AuthManager:
    """Manages user authentication and MFA."""

    #: Wrong passwords or MFA codes from one address before it is locked out.
    LOCK_FAILURES = 5
    LOCK_MINUTES = 15
    #: Wrong passwords or codes from all addresses together, per hour, before
    #: the account itself is locked: the backstop against spread-out guessing.
    ACCOUNT_FAILURES = 30
    #: How often a phone key's "last used" is written; every request would be a write.
    KEY_USE_RESOLUTION_MINUTES = 60

    def __init__(self, db_path: str = None):
        self.db_path = db_path if db_path is not None else str(paths.DB_PATH)
        # FinanceDatabase does this too. Without it, AuthManager fails outright
        # when it is the first thing to touch a data directory that does not
        # exist yet — which is exactly the import order in backend/main.py.
        Path(self.db_path).parent.mkdir(parents=True, exist_ok=True)
        self._ensure_auth_tables()

    def _get_connection(self) -> sqlite3.Connection:
        """Get database connection with row factory."""
        conn = sqlite3.connect(self.db_path)
        conn.row_factory = sqlite3.Row
        # Without this, the ON DELETE CASCADE on mfa_backup_codes and the
        # ON DELETE SET NULL on login_history are silently ignored.
        conn.execute("PRAGMA foreign_keys=ON")
        return conn

    def _ensure_auth_tables(self):
        """Create authentication tables if they don't exist."""
        conn = self._get_connection()
        cursor = conn.cursor()

        # Users table
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                username TEXT NOT NULL UNIQUE,
                email TEXT NOT NULL UNIQUE,
                password_hash TEXT NOT NULL,
                salt TEXT NOT NULL,
                role TEXT DEFAULT 'user',
                is_active BOOLEAN DEFAULT 1,
                requires_password_change BOOLEAN DEFAULT 0,
                mfa_enabled BOOLEAN DEFAULT 0,
                mfa_secret TEXT,
                failed_login_attempts INTEGER DEFAULT 0,
                locked_until TIMESTAMP,
                last_login TIMESTAMP,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        """)

        # Check if requires_password_change column exists (for migration)
        cursor.execute("PRAGMA table_info(users)")
        columns = [column[1] for column in cursor.fetchall()]
        if 'requires_password_change' not in columns:
            cursor.execute("ALTER TABLE users ADD COLUMN requires_password_change BOOLEAN DEFAULT 0")
        # Written into every login token; bumping it ends every session at once.
        if 'token_version' not in columns:
            cursor.execute("ALTER TABLE users ADD COLUMN token_version INTEGER DEFAULT 0")
        # The last TOTP time step accepted: a code cannot be used twice.
        if 'mfa_last_step' not in columns:
            cursor.execute("ALTER TABLE users ADD COLUMN mfa_last_step INTEGER")
        # Failures before this moment no longer count towards a lockout.
        if 'failures_reset_at' not in columns:
            cursor.execute("ALTER TABLE users ADD COLUMN failures_reset_at TIMESTAMP")
        # Each person's look (2.32.0): 'classic' or 'new', and for the new look
        # the theme: 'device' (follow the system), 'light' or 'dark'.
        if 'ui_look' not in columns:
            cursor.execute("ALTER TABLE users ADD COLUMN ui_look TEXT DEFAULT 'classic'")
        if 'ui_theme' not in columns:
            cursor.execute("ALTER TABLE users ADD COLUMN ui_theme TEXT DEFAULT 'device'")

        # Login history for audit
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS login_history (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER,
                username TEXT NOT NULL,
                success BOOLEAN NOT NULL,
                ip_address TEXT,
                user_agent TEXT,
                failure_reason TEXT,
                timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
            )
        """)

        # Phone access keys: read-only, created once, valid until revoked. Only
        # a hash is kept, so a copy of the database does not reveal them.
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS device_keys (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                name TEXT NOT NULL,
                key_hash TEXT NOT NULL UNIQUE,
                key_prefix TEXT NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                last_used_at TIMESTAMP,
                revoked_at TIMESTAMP,
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            )
        """)

        # MFA backup codes
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS mfa_backup_codes (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                code_hash TEXT NOT NULL,
                used BOOLEAN DEFAULT 0,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                used_at TIMESTAMP,
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            )
        """)

        conn.commit()
        conn.close()

        # Create default admin user if no users exist
        self._ensure_default_admin()

    def _ensure_default_admin(self):
        """Create default admin user if no users exist.

        Uses ADMIN_DEFAULT_PASSWORD env var if set, otherwise generates a random password
        and prints it to stdout (visible in container logs on first run).
        """
        conn = self._get_connection()
        cursor = conn.cursor()

        # Check if any users exist
        cursor.execute("SELECT COUNT(*) as count FROM users")
        result = cursor.fetchone()
        user_count = result['count']

        if user_count == 0:
            # Use env var or generate random password
            import os
            default_password = os.getenv("ADMIN_DEFAULT_PASSWORD", "")
            if not default_password:
                default_password = secrets.token_urlsafe(16)
                print(f"[AUTH] Default admin user created. Password: {default_password}")
                print("[AUTH] Change this password immediately via the UI or set ADMIN_DEFAULT_PASSWORD env var.")

            salt = self._generate_salt()
            password_hash = self._hash_password(default_password, salt)

            cursor.execute("""
                INSERT INTO users (username, email, password_hash, salt, role, requires_password_change)
                VALUES (?, ?, ?, ?, ?, ?)
            """, ("admin", "admin@localhost", password_hash, salt, "admin", 1))
            conn.commit()

        conn.close()

    # ========== Password Hashing ==========

    def _generate_salt(self) -> str:
        """Generate a random salt for password hashing."""
        return secrets.token_hex(32)

    def _hash_password(self, password: str, salt: str) -> str:
        """Hash password with salt using SHA-256 + PBKDF2."""
        # Using PBKDF2 with SHA-256, 100k iterations
        password_bytes = password.encode('utf-8')
        salt_bytes = salt.encode('utf-8')

        # PBKDF2 implementation using hashlib
        dk = hashlib.pbkdf2_hmac('sha256', password_bytes, salt_bytes, 100000)
        return base64.b64encode(dk).decode('utf-8')

    def _verify_password(self, password: str, salt: str, password_hash: str) -> bool:
        """Verify password against stored hash."""
        computed_hash = self._hash_password(password, salt)
        # Use constant-time comparison to prevent timing attacks
        return hmac.compare_digest(computed_hash, password_hash)

    # ========== User Management ==========

    def create_user(self, username: str, email: str, password: str, role: str = 'user', requires_password_change: bool = True) -> Tuple[bool, str]:
        """
        Create a new user account.
        By default, new users are required to change password on first login.
        Returns (success, message).
        """
        from validators import validate_password_strength
        is_valid, errors = validate_password_strength(password)
        if not is_valid:
            return False, "; ".join(errors)

        if not username or len(username) < 3:
            return False, "Username must be at least 3 characters long"

        if '@' not in email or '.' not in email:
            return False, "Invalid email format"

        salt = self._generate_salt()
        password_hash = self._hash_password(password, salt)

        conn = self._get_connection()
        cursor = conn.cursor()

        try:
            cursor.execute("""
                INSERT INTO users (username, email, password_hash, salt, role, requires_password_change)
                VALUES (?, ?, ?, ?, ?, ?)
            """, (username.lower(), email.lower(), password_hash, salt, role, requires_password_change))
            conn.commit()
            user_id = cursor.lastrowid
            conn.close()
            return True, f"User created successfully with ID {user_id}"
        except sqlite3.IntegrityError as e:
            conn.close()
            if 'username' in str(e):
                return False, "Username already exists"
            elif 'email' in str(e):
                return False, "Email already exists"
            return False, f"Database error: {str(e)}"

    def get_user_by_id(self, user_id: int) -> Optional[Dict[str, Any]]:
        """Get user by ID."""
        conn = self._get_connection()
        cursor = conn.cursor()
        # Same non-secret columns as get_user_by_username, minus the credentials.
        # The two getters returned different field sets for the same entity, so
        # code written against one broke when handed the other —
        # requires_password_change was missing here despite being read by callers.
        cursor.execute("""
            SELECT id, username, email, role, is_active, mfa_enabled,
                   requires_password_change, last_login, created_at,
                   failed_login_attempts, locked_until
            FROM users WHERE id = ?
        """, (user_id,))
        result = cursor.fetchone()
        conn.close()

        if result:
            return dict(result)
        return None

    def get_user_by_username(self, username: str) -> Optional[Dict[str, Any]]:
        """Get user by username (for internal use, includes sensitive data)."""
        conn = self._get_connection()
        cursor = conn.cursor()
        cursor.execute("SELECT * FROM users WHERE username = ?", (username.lower(),))
        result = cursor.fetchone()
        conn.close()

        if result:
            return dict(result)
        return None

    UI_LOOKS = ('classic', 'new')
    UI_THEMES = ('device', 'light', 'dark')

    def get_appearance(self, username: str) -> Dict[str, str]:
        """The person's look and theme; an unknown user gets the defaults."""
        conn = self._get_connection()
        try:
            row = conn.execute("SELECT ui_look, ui_theme FROM users WHERE username = ?",
                               (username.lower(),)).fetchone()
        finally:
            conn.close()
        look = row[0] if row and row[0] in self.UI_LOOKS else 'classic'
        theme = row[1] if row and row[1] in self.UI_THEMES else 'device'
        return {'look': look, 'theme': theme}

    def set_appearance(self, username: str, look: str, theme: str) -> bool:
        if look not in self.UI_LOOKS or theme not in self.UI_THEMES:
            return False
        conn = self._get_connection()
        try:
            cursor = conn.execute("UPDATE users SET ui_look = ?, ui_theme = ? WHERE username = ?",
                                  (look, theme, username.lower()))
            conn.commit()
            return cursor.rowcount == 1
        finally:
            conn.close()

    def update_user_password(self, user_id: int, new_password: str, clear_password_change_requirement: bool = True) -> Tuple[bool, str]:
        """Update user password and optionally clear password change requirement."""
        from validators import validate_password_strength
        is_valid, errors = validate_password_strength(new_password)
        if not is_valid:
            return False, "; ".join(errors)

        salt = self._generate_salt()
        password_hash = self._hash_password(new_password, salt)

        conn = self._get_connection()
        cursor = conn.cursor()

        # A new password ends every session signed in with the old one.
        if clear_password_change_requirement:
            cursor.execute("""
                UPDATE users
                SET password_hash = ?, salt = ?, requires_password_change = 0,
                    token_version = COALESCE(token_version, 0) + 1, updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
            """, (password_hash, salt, user_id))
        else:
            cursor.execute("""
                UPDATE users
                SET password_hash = ?, salt = ?,
                    token_version = COALESCE(token_version, 0) + 1, updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
            """, (password_hash, salt, user_id))

        conn.commit()
        affected = cursor.rowcount
        conn.close()

        if affected > 0:
            return True, "Password updated successfully"
        return False, "User not found"

    def list_users(self) -> list:
        """List all users (admin function)."""
        conn = self._get_connection()
        cursor = conn.cursor()
        cursor.execute("""
            SELECT id, username, email, role, is_active, mfa_enabled,
                   last_login, created_at, failed_login_attempts
            FROM users ORDER BY created_at DESC
        """)
        results = cursor.fetchall()
        conn.close()
        return [dict(row) for row in results]

    def update_user(self, user_id: int, email: str = None, role: str = None) -> Tuple[bool, str]:
        """Update user email and/or role."""
        conn = self._get_connection()
        cursor = conn.cursor()

        # Build update query dynamically based on what's provided
        updates = []
        params = []

        if email is not None:
            if '@' not in email or '.' not in email:
                return False, "Invalid email format"
            updates.append("email = ?")
            params.append(email.lower())

        if role is not None:
            if role not in ['admin', 'user']:
                return False, "Invalid role. Must be 'admin' or 'user'"
            updates.append("role = ?")
            params.append(role)

        if not updates:
            return False, "No fields to update"

        updates.append("updated_at = CURRENT_TIMESTAMP")
        params.append(user_id)

        try:
            cursor.execute(f"""
                UPDATE users
                SET {', '.join(updates)}
                WHERE id = ?
            """, params)
            conn.commit()
            affected = cursor.rowcount
            conn.close()

            if affected > 0:
                return True, "User updated successfully"
            return False, "User not found"
        except sqlite3.IntegrityError as e:
            conn.close()
            if 'email' in str(e):
                return False, "Email already exists"
            return False, f"Database error: {str(e)}"

    def delete_user(self, user_id: int) -> bool:
        """Delete a user account."""
        conn = self._get_connection()
        cursor = conn.cursor()
        cursor.execute("DELETE FROM users WHERE id = ?", (user_id,))
        conn.commit()
        affected = cursor.rowcount
        conn.close()
        return affected > 0

    # ========== Authentication ==========

    def authenticate(self, username: str, password: str, ip_address: str = None,
                    user_agent: str = None) -> Tuple[bool, str, Optional[Dict[str, Any]]]:
        """
        Authenticate user with username and password.
        Returns (success, message, user_data).
        """
        user = self.get_user_by_username(username)

        if not user:
            self._log_login_attempt(None, username, False, ip_address, user_agent, "User not found")
            return False, "Invalid username or password", None

        # Locked out from this address, or the account from everywhere.
        locked = self.lockout(user, ip_address)
        if locked:
            self._log_login_attempt(user['id'], username, False, ip_address, user_agent, "Locked out")
            return False, locked, None

        # Check if account is active
        if not user['is_active']:
            self._log_login_attempt(user['id'], username, False, ip_address, user_agent, "Account disabled")
            return False, "Account is disabled", None

        # Verify password
        if not self._verify_password(password, user['salt'], user['password_hash']):
            self._increment_failed_attempts(user['id'])
            self._log_login_attempt(user['id'], username, False, ip_address, user_agent, "Invalid password")
            locked = self.lockout(user, ip_address)
            if locked:
                return False, f"Too many failed attempts. {locked}", None
            return False, "Invalid username or password", None

        # Check if MFA is required
        if user['mfa_enabled']:
            # Partial success: the failures stay counted until the code is
            # right, or a known password would reset the count for code guessing.
            return True, "MFA_REQUIRED", {
                'id': user['id'],
                'username': user['username'],
                'email': user['email'],
                'role': user['role'],
                'mfa_enabled': True,
                'mfa_required': True
            }

        # Full authentication success
        self._reset_failed_attempts(user['id'], clear_lockout=False)
        self._update_last_login(user['id'])
        self._log_login_attempt(user['id'], username, True, ip_address, user_agent, None)

        user_data = {
            'id': user['id'],
            'username': user['username'],
            'email': user['email'],
            'role': user['role'],
            'mfa_enabled': user['mfa_enabled'],
            'requires_password_change': user.get('requires_password_change', False)
        }

        return True, "Authentication successful", user_data

    def lockout(self, user: Dict[str, Any], ip_address: Optional[str]) -> Optional[str]:
        """Why this user cannot sign in from this address right now, or None.

        Counted from the login history: failed passwords and MFA codes from the
        address since its last successful sign-in, over the last 15 minutes, and
        from every address over the last hour. Locking the account after five
        failures from anywhere let anyone lock its owner out.
        """
        conn = self._get_connection()
        try:
            reset = user.get('failures_reset_at') or '1970-01-01'
            from_here = conn.execute("""
                SELECT COUNT(*) FROM login_history
                 WHERE user_id = ? AND success = 0 AND failure_reason != 'Locked out'
                   AND COALESCE(ip_address, '') = COALESCE(?, '')
                   AND timestamp > datetime('now', ?) AND timestamp > ?
                   AND timestamp > COALESCE((
                       SELECT MAX(timestamp) FROM login_history
                        WHERE user_id = ? AND success = 1
                          AND COALESCE(ip_address, '') = COALESCE(?, '')), '1970-01-01')
            """, (user['id'], ip_address, f'-{self.LOCK_MINUTES} minutes', reset,
                  user['id'], ip_address)).fetchone()[0]
            everywhere = conn.execute("""
                SELECT COUNT(*) FROM login_history
                 WHERE user_id = ? AND success = 0 AND failure_reason != 'Locked out'
                   AND timestamp > datetime('now', '-60 minutes') AND timestamp > ?
            """, (user['id'], reset)).fetchone()[0]
        finally:
            conn.close()
        if from_here >= self.LOCK_FAILURES:
            return f"Locked for {self.LOCK_MINUTES} minutes after too many failed attempts"
        if everywhere >= self.ACCOUNT_FAILURES:
            return "Account locked for an hour after too many failed attempts"
        return None

    def record_mfa_failure(self, user: Dict[str, Any], ip_address: Optional[str] = None,
                           user_agent: Optional[str] = None) -> None:
        """A wrong MFA code counts towards the lockout like a wrong password."""
        self._log_login_attempt(user['id'], user['username'], False, ip_address, user_agent,
                                "Invalid MFA code")

    def record_login_success(self, user: Dict[str, Any], ip_address: Optional[str] = None,
                             user_agent: Optional[str] = None) -> None:
        """A sign-in completed by its MFA code."""
        self._reset_failed_attempts(user['id'], clear_lockout=False)
        self._update_last_login(user['id'])
        self._log_login_attempt(user['id'], user['username'], True, ip_address, user_agent, None)

    def bump_token_version(self, user_id: int) -> None:
        """End every session of this user: their tokens carry the old version."""
        conn = self._get_connection()
        conn.execute("UPDATE users SET token_version = COALESCE(token_version, 0) + 1 WHERE id = ?",
                      (user_id,))
        conn.commit()
        conn.close()

    # ========== Phone access keys ==========

    @staticmethod
    def _key_hash(key: str) -> str:
        return hashlib.sha256(key.encode()).hexdigest()

    def create_device_key(self, user_id: int, name: str) -> Tuple[int, str]:
        """A new key, returned once: only its hash is stored."""
        key = DEVICE_KEY_PREFIX + secrets.token_urlsafe(32)
        conn = self._get_connection()
        cursor = conn.execute(
            "INSERT INTO device_keys (user_id, name, key_hash, key_prefix) VALUES (?, ?, ?, ?)",
            (user_id, (name or "Phone").strip()[:80] or "Phone", self._key_hash(key), key[:12]))
        conn.commit()
        key_id = cursor.lastrowid
        conn.close()
        return key_id, key

    def find_device_key(self, key: str) -> Optional[Dict[str, Any]]:
        """The key and its user, when the key is valid and not revoked."""
        conn = self._get_connection()
        row = conn.execute("""
            SELECT k.id, k.name, k.last_used_at, u.id AS user_id, u.username, u.role,
                   u.is_active, u.requires_password_change
              FROM device_keys k JOIN users u ON u.id = k.user_id
             WHERE k.key_hash = ? AND k.revoked_at IS NULL
        """, (self._key_hash(key),)).fetchone()
        if row and (not row['last_used_at'] or conn.execute(
                "SELECT ? < datetime('now', ?)",
                (row['last_used_at'], f'-{self.KEY_USE_RESOLUTION_MINUTES} minutes')).fetchone()[0]):
            conn.execute("UPDATE device_keys SET last_used_at = CURRENT_TIMESTAMP WHERE id = ?",
                         (row['id'],))
            conn.commit()
        conn.close()
        return dict(row) if row else None

    def list_device_keys(self, user_id: Optional[int] = None) -> list:
        """Keys still valid, a user's or everyone's."""
        conn = self._get_connection()
        rows = conn.execute("""
            SELECT k.id, k.name, k.key_prefix, k.created_at, k.last_used_at, u.username
              FROM device_keys k JOIN users u ON u.id = k.user_id
             WHERE k.revoked_at IS NULL AND (? IS NULL OR k.user_id = ?)
             ORDER BY k.created_at DESC
        """, (user_id, user_id)).fetchall()
        conn.close()
        return [dict(r) for r in rows]

    def revoke_device_key(self, key_id: int, user_id: Optional[int] = None) -> bool:
        """Revoke one key; with user_id, only if it is that user's."""
        conn = self._get_connection()
        affected = conn.execute("""
            UPDATE device_keys SET revoked_at = CURRENT_TIMESTAMP
             WHERE id = ? AND revoked_at IS NULL AND (? IS NULL OR user_id = ?)
        """, (key_id, user_id, user_id)).rowcount
        conn.commit()
        conn.close()
        return affected > 0

    def revoke_all_device_keys(self, user_id: int) -> int:
        conn = self._get_connection()
        affected = conn.execute(
            "UPDATE device_keys SET revoked_at = CURRENT_TIMESTAMP WHERE user_id = ? AND revoked_at IS NULL",
            (user_id,)).rowcount
        conn.commit()
        conn.close()
        return affected

    def _increment_failed_attempts(self, user_id: int):
        """Increment failed login attempts counter."""
        conn = self._get_connection()
        cursor = conn.cursor()
        cursor.execute("""
            UPDATE users
            SET failed_login_attempts = failed_login_attempts + 1,
                updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
        """, (user_id,))
        conn.commit()
        conn.close()

    def _reset_failed_attempts(self, user_id: int, clear_lockout: bool = True):
        """Reset the failure counter; with clear_lockout (an admin reset), earlier
        failures stop counting towards a lockout from any address."""
        conn = self._get_connection()
        cursor = conn.cursor()
        cursor.execute(f"""
            UPDATE users
            SET failed_login_attempts = 0, locked_until = NULL,
                {"failures_reset_at = CURRENT_TIMESTAMP," if clear_lockout else ""}
                updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
        """, (user_id,))
        conn.commit()
        conn.close()

    def _update_last_login(self, user_id: int):
        """Update last login timestamp."""
        conn = self._get_connection()
        cursor = conn.cursor()
        cursor.execute("""
            UPDATE users
            SET last_login = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
        """, (user_id,))
        conn.commit()
        conn.close()

    def _log_login_attempt(self, user_id: Optional[int], username: str, success: bool,
                           ip_address: str = None, user_agent: str = None,
                           failure_reason: str = None):
        """Log login attempt for audit."""
        conn = self._get_connection()
        cursor = conn.cursor()
        cursor.execute("""
            INSERT INTO login_history (user_id, username, success, ip_address, user_agent, failure_reason)
            VALUES (?, ?, ?, ?, ?, ?)
        """, (user_id, username, success, ip_address, user_agent, failure_reason))
        conn.commit()
        conn.close()

    # ========== MFA (Multi-Factor Authentication) ==========

    def setup_mfa(self, user_id: int) -> Tuple[bool, str, str]:
        """
        Setup MFA for user. Returns (success, secret, provisioning_uri).
        The provisioning URI can be used to generate QR code.
        """
        if not PYOTP_AVAILABLE:
            return False, "", "pyotp library not installed. Install with: pip install pyotp"

        user = self.get_user_by_id(user_id)
        if not user:
            return False, "", "User not found"

        # Generate secret
        secret = pyotp.random_base32()

        # Generate provisioning URI for QR code
        totp = pyotp.TOTP(secret)
        provisioning_uri = totp.provisioning_uri(
            name=user['email'],
            issuer_name="Finance Tracker"
        )

        # Store secret (will be activated after verification)
        conn = self._get_connection()
        cursor = conn.cursor()
        cursor.execute("""
            UPDATE users
            SET mfa_secret = ?, updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
        """, (secret, user_id))
        conn.commit()
        conn.close()

        return True, secret, provisioning_uri

    def verify_and_enable_mfa(self, user_id: int, totp_code: str) -> Tuple[bool, str]:
        """
        Verify TOTP code and enable MFA for user.
        Returns backup codes on success.
        """
        if not PYOTP_AVAILABLE:
            return False, "pyotp library not installed"

        conn = self._get_connection()
        cursor = conn.cursor()
        cursor.execute("SELECT mfa_secret FROM users WHERE id = ?", (user_id,))
        result = cursor.fetchone()

        if not result or not result['mfa_secret']:
            conn.close()
            return False, "MFA not set up for this user"

        secret = result['mfa_secret']
        totp = pyotp.TOTP(secret)

        if not totp.verify(totp_code, valid_window=1):
            conn.close()
            return False, "Invalid TOTP code"

        # Enable MFA
        cursor.execute("""
            UPDATE users
            SET mfa_enabled = 1, updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
        """, (user_id,))

        # Generate backup codes
        backup_codes = []
        for _ in range(10):
            code = secrets.token_hex(4).upper()  # 8 character hex code
            backup_codes.append(code)
            code_hash = hashlib.sha256(code.encode()).hexdigest()
            cursor.execute("""
                INSERT INTO mfa_backup_codes (user_id, code_hash)
                VALUES (?, ?)
            """, (user_id, code_hash))

        conn.commit()
        conn.close()

        # Format backup codes for display
        codes_str = "\n".join([f"{i+1}. {code}" for i, code in enumerate(backup_codes)])
        return True, f"MFA enabled successfully!\n\nBackup codes (save these securely):\n{codes_str}"

    def verify_mfa_code(self, user_id: int, code: str) -> bool:
        """Verify MFA code (TOTP or backup code)."""
        if not PYOTP_AVAILABLE:
            return False

        conn = self._get_connection()
        cursor = conn.cursor()
        cursor.execute("SELECT mfa_secret, mfa_enabled, mfa_last_step FROM users WHERE id = ?",
                       (user_id,))
        result = cursor.fetchone()

        if not result or not result['mfa_enabled']:
            conn.close()
            return False

        # Try TOTP first, one step either side for clock drift. A code is
        # accepted once: its time step must be later than the last one used.
        secret = result['mfa_secret']
        totp = pyotp.TOTP(secret)
        now_step = int(time.time() // totp.interval)
        for step in (now_step - 1, now_step, now_step + 1):
            if hmac.compare_digest(totp.generate_otp(step), str(code).strip()):
                if result['mfa_last_step'] is not None and step <= result['mfa_last_step']:
                    break
                cursor.execute("UPDATE users SET mfa_last_step = ? WHERE id = ?", (step, user_id))
                conn.commit()
                conn.close()
                return True

        # Try backup code
        code_hash = hashlib.sha256(code.upper().encode()).hexdigest()
        cursor.execute("""
            SELECT id FROM mfa_backup_codes
            WHERE user_id = ? AND code_hash = ? AND used = 0
        """, (user_id, code_hash))
        backup_result = cursor.fetchone()

        if backup_result:
            # Mark backup code as used
            cursor.execute("""
                UPDATE mfa_backup_codes
                SET used = 1, used_at = CURRENT_TIMESTAMP
                WHERE id = ?
            """, (backup_result['id'],))
            conn.commit()
            conn.close()
            return True

        conn.close()
        return False

    def disable_mfa(self, user_id: int) -> bool:
        """Disable MFA for user."""
        conn = self._get_connection()
        cursor = conn.cursor()
        cursor.execute("""
            UPDATE users
            SET mfa_enabled = 0, mfa_secret = NULL, updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
        """, (user_id,))

        # Remove backup codes
        cursor.execute("DELETE FROM mfa_backup_codes WHERE user_id = ?", (user_id,))

        conn.commit()
        affected = cursor.rowcount
        conn.close()
        return affected > 0

    # ========== Login History ==========

    def get_login_history(self, user_id: int = None, limit: int = 50) -> list:
        """Get login history, optionally filtered by user."""
        conn = self._get_connection()
        cursor = conn.cursor()

        if user_id:
            cursor.execute("""
                SELECT * FROM login_history
                WHERE user_id = ?
                ORDER BY timestamp DESC LIMIT ?
            """, (user_id, limit))
        else:
            cursor.execute("""
                SELECT * FROM login_history
                ORDER BY timestamp DESC LIMIT ?
            """, (limit,))

        results = cursor.fetchall()
        conn.close()
        return [dict(row) for row in results]
