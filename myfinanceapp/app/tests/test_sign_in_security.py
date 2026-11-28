"""
Signing in, through the real auth routes (2.17.0).

The app is reachable from the internet through a Cloudflare tunnel, so:
- five wrong passwords lock the address they came from, not the account, so a
  stranger cannot lock its owner out; thirty from anywhere lock the account;
- wrong MFA codes count the same way, and a code works once;
- a token carries its user's token version, so a password change or "Log out
  everywhere" ends every session, and a session ends 30 days after sign-in;
- the phone app uses an access key: created once, read-only, never admin,
  revocable;
- a password change that is owed is enforced by the API, not only the website.

Run:
  cd app && JWT_SECRET_KEY=test PYTHONPATH=$PWD \
    ../.venv-dev/bin/python -m pytest tests/test_sign_in_security.py -v
"""
import os
import sys
import time
from datetime import datetime, timedelta, timezone

import pyotp
import pytest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
sys.path.insert(0, os.path.join(ROOT, "backend"))

PASSWORD = "Str0ngPassw0rd"
NEW_PASSWORD = "An0therStr0ng1"


@pytest.fixture
def app(monkeypatch, tmp_path):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient

    from api import accounts
    from api import auth as auth_api
    from auth import AuthManager
    from database import FinanceDatabase

    path = str(tmp_path / "finance.db")
    db = FinanceDatabase(db_path=path)
    manager = AuthManager(db_path=path)
    monkeypatch.setattr(auth_api, "auth_mgr", manager)
    monkeypatch.setattr(accounts, "db", db)
    for name, role in (("alice", "admin"), ("bob", "user")):
        ok, message = manager.create_user(name, f"{name}@example.com", PASSWORD, role=role,
                                          requires_password_change=False)
        assert ok, message

    application = FastAPI()
    application.include_router(auth_api.router, prefix="/api/auth")
    application.include_router(accounts.router, prefix="/api/accounts")
    client = TestClient(application, raise_server_exceptions=False)
    client.manager = manager
    return client


def login(app, user="alice", password=PASSWORD, ip="198.51.100.7"):
    return app.post("/api/auth/token", data={"username": user, "password": password},
                    headers={"CF-Connecting-IP": ip})


def bearer(token):
    return {"Authorization": f"Bearer {token}"}


def tokens(app, **kwargs):
    response = login(app, **kwargs)
    assert response.status_code == 200, response.text
    return response.json()


# ── lockout ──────────────────────────────────────────────────────────────────

def test_wrong_passwords_lock_the_address_not_the_account(app):
    for _ in range(5):
        assert login(app, password="wrong", ip="203.0.113.66").status_code == 401
    refused = login(app, ip="203.0.113.66")
    assert refused.status_code == 401 and "Locked for 15 minutes" in refused.json()["detail"]
    assert login(app, ip="198.51.100.7").status_code == 200     # the owner, elsewhere


def test_many_addresses_lock_the_account(app):
    for n in range(30):
        login(app, password="wrong", ip=f"203.0.113.{n}")
    refused = login(app, ip="198.51.100.7")
    assert refused.status_code == 401 and "Account locked" in refused.json()["detail"]


def test_the_login_history_records_the_visitor_behind_the_tunnel(app):
    login(app, ip="198.51.100.42")
    history = app.manager.get_login_history()
    assert history[0]["ip_address"] == "198.51.100.42"


# ── MFA ──────────────────────────────────────────────────────────────────────

@pytest.fixture
def mfa(app):
    user = app.manager.get_user_by_username("alice")
    _, secret, _ = app.manager.setup_mfa(user["id"])
    totp = pyotp.TOTP(secret)
    ok, _ = app.manager.verify_and_enable_mfa(user["id"], totp.now())
    assert ok
    return totp


def verify(app, pending, code, ip="198.51.100.7"):
    return app.post("/api/auth/mfa/verify", json={"token": code},
                    headers={**bearer(pending), "CF-Connecting-IP": ip})


def test_wrong_mfa_codes_lock_the_address(app, mfa):
    pending = tokens(app)["access_token"]
    for _ in range(5):
        assert verify(app, pending, "000000").status_code == 401
    refused = verify(app, pending, mfa.now())
    assert refused.status_code == 401 and "Locked" in refused.json()["detail"]


def test_a_known_password_does_not_reset_the_count_of_wrong_codes(app, mfa):
    for _ in range(5):
        pending = tokens(app)["access_token"]        # the right password every time
        verify(app, pending, "000000")
    # Locked from this address: the right password does not even reach the code.
    refused = login(app)
    assert refused.status_code == 401 and "Locked" in refused.json()["detail"]


def test_an_mfa_code_works_once(app, mfa):
    code = mfa.now()
    assert verify(app, tokens(app)["access_token"], code).status_code == 200
    assert verify(app, tokens(app)["access_token"], code).status_code == 401


# ── sessions ─────────────────────────────────────────────────────────────────

def test_logging_out_everywhere_ends_every_session(app):
    first, second = tokens(app), tokens(app)
    response = app.post("/api/auth/logout-all", json={}, headers=bearer(first["access_token"]))
    assert response.status_code == 200
    for session in (first, second):
        assert app.get("/api/auth/me", headers=bearer(session["access_token"])).status_code == 401
        assert app.post("/api/auth/refresh",
                        json={"refresh_token": session["refresh_token"]}).status_code == 401
    assert app.get("/api/auth/me", headers=bearer(tokens(app)["access_token"])).status_code == 200


def test_a_password_change_ends_other_sessions_and_keeps_this_one(app):
    other, this = tokens(app), tokens(app)
    response = app.post("/api/auth/change-password",
                        json={"old_password": PASSWORD, "new_password": NEW_PASSWORD},
                        headers=bearer(this["access_token"]))
    assert response.status_code == 200, response.text
    assert app.get("/api/auth/me", headers=bearer(other["access_token"])).status_code == 401
    assert app.get("/api/auth/me", headers=bearer(this["access_token"])).status_code == 401
    assert app.get("/api/auth/me",
                   headers=bearer(response.json()["access_token"])).status_code == 200


def test_a_session_ends_thirty_days_after_sign_in(app):
    from api.auth import create_refresh_token
    started = int((datetime.now(timezone.utc) - timedelta(days=31)).timestamp())
    stale = create_refresh_token({"sub": "alice", "tv": 0, "sess": started})
    response = app.post("/api/auth/refresh", json={"refresh_token": stale})
    assert (response.status_code, response.json()["detail"]) == (401, "Session expired: sign in again")


def test_refreshing_keeps_the_sign_in_time(app):
    import jwt
    from api.auth import ALGORITHM, SECRET_KEY
    first = tokens(app)["refresh_token"]
    again = app.post("/api/auth/refresh", json={"refresh_token": first}).json()["refresh_token"]
    claims = [jwt.decode(t, SECRET_KEY, algorithms=[ALGORITHM]) for t in (first, again)]
    assert claims[0]["sess"] == claims[1]["sess"]


def test_an_owed_password_change_blocks_the_data(app):
    user = app.manager.get_user_by_username("bob")
    app.manager.update_user_password(user["id"], NEW_PASSWORD, clear_password_change_requirement=False)
    with app.manager._get_connection() as conn:
        conn.execute("UPDATE users SET requires_password_change = 1 WHERE id = ?", (user["id"],))
    session = tokens(app, user="bob", password=NEW_PASSWORD)
    blocked = app.get("/api/accounts/", headers=bearer(session["access_token"]))
    assert (blocked.status_code, blocked.json()["detail"]) == (403, "Change your password first")
    assert app.get("/api/auth/me", headers=bearer(session["access_token"])).status_code == 200


# ── phone access keys ────────────────────────────────────────────────────────

def phone_key(app, user="alice"):
    session = tokens(app, user=user)
    response = app.post("/api/auth/device-keys", json={"name": "Pixel"},
                        headers=bearer(session["access_token"]))
    assert response.status_code == 200, response.text
    return session, response.json()


def test_a_phone_key_reads_and_never_expires(app):
    _, created = phone_key(app)
    assert created["key"].startswith("mfk_")
    assert app.get("/api/accounts/", headers=bearer(created["key"])).status_code == 200


def test_a_phone_key_cannot_change_anything(app):
    _, created = phone_key(app)
    response = app.post("/api/accounts/", json={"name": "X"}, headers=bearer(created["key"]))
    assert (response.status_code, response.json()["detail"]) == (403, "A phone access key can only read")
    assert app.post("/api/auth/device-keys", json={"name": "Another"},
                    headers=bearer(created["key"])).status_code == 403


def test_a_phone_key_is_never_admin(app):
    """A backup download would hand over the password hashes and MFA secrets."""
    session, created = phone_key(app)
    assert app.get("/api/auth/users", headers=bearer(session["access_token"])).status_code == 200
    assert app.get("/api/auth/users", headers=bearer(created["key"])).status_code == 403


def test_only_a_hash_of_the_key_is_stored(app):
    _, created = phone_key(app)
    with app.manager._get_connection() as conn:
        stored = [tuple(r) for r in conn.execute("SELECT key_hash, key_prefix FROM device_keys")]
    assert created["key"] not in str(stored)


def test_keys_are_listed_and_revoked_from_the_website(app):
    session, created = phone_key(app)
    listed = app.get("/api/auth/device-keys", headers=bearer(session["access_token"])).json()["keys"]
    assert [(k["id"], k["name"]) for k in listed] == [(created["id"], "Pixel")]
    assert app.delete(f"/api/auth/device-keys/{created['id']}",
                      headers=bearer(session["access_token"])).status_code == 200
    assert app.get("/api/accounts/", headers=bearer(created["key"])).status_code == 401


def test_the_phone_can_disconnect_itself(app):
    _, created = phone_key(app)
    assert app.delete("/api/auth/device-keys/current", headers=bearer(created["key"])).status_code == 200
    assert app.get("/api/accounts/", headers=bearer(created["key"])).status_code == 401


def test_logging_out_everywhere_can_disconnect_the_phones_too(app):
    session, kept = phone_key(app)
    app.post("/api/auth/logout-all", json={}, headers=bearer(session["access_token"]))
    assert app.get("/api/accounts/", headers=bearer(kept["key"])).status_code == 200

    session, revoked = phone_key(app)
    app.post("/api/auth/logout-all", json={"revoke_device_keys": True},
             headers=bearer(session["access_token"]))
    assert app.get("/api/accounts/", headers=bearer(revoked["key"])).status_code == 401


def test_a_password_change_can_disconnect_the_phones(app):
    session, created = phone_key(app)
    app.post("/api/auth/change-password",
             json={"old_password": PASSWORD, "new_password": NEW_PASSWORD, "revoke_device_keys": True},
             headers=bearer(session["access_token"]))
    assert app.get("/api/accounts/", headers=bearer(created["key"])).status_code == 401


def test_a_user_cannot_revoke_someone_elses_key(app):
    _, alices = phone_key(app, user="alice")
    bob = tokens(app, user="bob")
    assert app.delete(f"/api/auth/device-keys/{alices['id']}",
                      headers=bearer(bob["access_token"])).status_code == 404
    assert app.get("/api/accounts/", headers=bearer(alices["key"])).status_code == 200
