"""
2.29.0: the phone app collects the notifications of payment apps.

Step 1 of reading payments from the phone: Google Wallet, Samsung Wallet and
Trade Republic notifications are stored as they came, nothing more. The phone
access key may add them, and still cannot write anywhere else. Only an
administrator sees them, and can delete them.

Run:
  cd app && JWT_SECRET_KEY=test PYTHONPATH=$PWD \
    $VENV/bin/python -m pytest tests/test_release_2_29_0.py -v
"""
import pytest

from api.auth import User, get_current_user
from tests.test_sign_in_security import app as auth_app, bearer, phone_key  # noqa: F401

WALLET = "com.google.android.apps.walletnfcrel"
POSTED = 1764608000000                         # 2025-12-01 16:53:20 UTC


def item(**extra):
    return {"package": WALLET, "title": "REWE", "text": "12,34 € mit Visa •• 1234",
            "posted_at": POSTED, "key": "0|com.google...|42", **extra}


@pytest.fixture
def capture_api(api, monkeypatch):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from api import capture

    monkeypatch.setattr(capture, "db", api.db)
    app = FastAPI()
    app.include_router(capture.router, prefix="/api/capture")
    app.dependency_overrides[get_current_user] = lambda: User(username="fabrice", is_admin=True)
    client = TestClient(app, raise_server_exceptions=False)
    client.db, client.app_ = api.db, app
    return client


def test_stored_as_they_came(capture_api):
    response = capture_api.post("/api/capture/notifications", json={"items": [
        item(), item(package="de.traderepublic.app", key="tr|1", title="Kartenzahlung",
                     text="Du hast 4,50 € bei Bäckerei bezahlt", big_text="long", sub_text="sub")]})
    assert response.json() == {"stored": 2, "ignored": 0}

    listed = capture_api.get("/api/capture/notifications").json()["notifications"]
    assert {n["app"] for n in listed} == {"Google Wallet", "Trade Republic"}
    wallet = next(n for n in listed if n["app"] == "Google Wallet")
    assert (wallet["title"], wallet["text"], wallet["username"]) == \
        ("REWE", "12,34 € mit Visa •• 1234", "fabrice")
    assert wallet["posted_at"] == "2025-12-01 16:53:20"


def test_a_resend_is_not_stored_twice(capture_api):
    capture_api.post("/api/capture/notifications", json={"items": [item()]})
    again = capture_api.post("/api/capture/notifications", json={"items": [item()]}).json()
    assert again == {"stored": 0, "ignored": 0}
    # The same notification updated later (same key, new time) is another one.
    later = capture_api.post("/api/capture/notifications",
                             json={"items": [item(posted_at=POSTED + 60000)]}).json()
    assert later["stored"] == 1


def test_only_payment_apps(capture_api):
    response = capture_api.post("/api/capture/notifications", json={"items": [
        item(package="com.whatsapp", key="w|1", text="Hi")]})
    assert response.json() == {"stored": 0, "ignored": 1}
    assert capture_api.get("/api/capture/notifications").json()["notifications"] == []


def test_the_phone_asks_which_apps(capture_api):
    apps = capture_api.get("/api/capture/apps").json()["apps"]
    assert apps[WALLET] == "Google Wallet"
    assert "com.samsung.android.spay" in apps and "de.traderepublic.app" in apps


def test_only_an_administrator_sees_and_deletes_them(capture_api):
    capture_api.post("/api/capture/notifications", json={"items": [item(), item(key="2")]})
    capture_api.app_.dependency_overrides[get_current_user] = lambda: User(username="marie")
    assert capture_api.post("/api/capture/notifications",
                            json={"items": [item(key="3")]}).json()["stored"] == 1
    assert capture_api.get("/api/capture/notifications").status_code == 403
    assert capture_api.delete("/api/capture/notifications").status_code == 403

    capture_api.app_.dependency_overrides[get_current_user] = \
        lambda: User(username="fabrice", is_admin=True)
    first = capture_api.get("/api/capture/notifications").json()["notifications"][0]["id"]
    assert capture_api.delete(f"/api/capture/notifications/{first}").json()["deleted"] == 1
    assert capture_api.delete("/api/capture/notifications").json()["deleted"] == 2


def test_a_phone_key_may_send_them_and_still_write_nothing_else(auth_app, monkeypatch, tmp_path):
    from api import capture
    from database import FinanceDatabase

    db = FinanceDatabase(db_path=str(tmp_path / "capture.db"))
    monkeypatch.setattr(capture, "db", db)
    auth_app.app.include_router(capture.router, prefix="/api/capture")
    _, created = phone_key(auth_app, user="bob")
    key = bearer(created["key"])

    response = auth_app.post("/api/capture/notifications", json={"items": [item()]}, headers=key)
    assert response.status_code == 200, response.text
    stored = db.get_captured_notifications()[0]
    assert (stored["username"], stored["device_key_id"]) == ("bob", created["id"])

    assert auth_app.get("/api/capture/apps", headers=key).status_code == 200
    # Still read-only everywhere else, this router included.
    assert auth_app.delete("/api/capture/notifications", headers=key).status_code == 403
    assert auth_app.post("/api/accounts/", json={"name": "X"}, headers=key).status_code == 403
    # And a phone key is never an admin, so it cannot read them back.
    assert auth_app.get("/api/capture/notifications", headers=key).status_code == 403
