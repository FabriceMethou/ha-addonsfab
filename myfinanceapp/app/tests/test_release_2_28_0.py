"""
2.28.0: the alerts go to Signal too, through the user's signal-cli-rest-api.

- Each alert once; one the server could not take waits for the next try.
- Nothing from before Signal was turned on, nothing older than a day.
- Settings checked (numbers with their country code, groups as group.xxx),
  changed by an administrator only; the test message says what went wrong.

Run:
  cd app && JWT_SECRET_KEY=test PYTHONPATH=$PWD \
    $VENV/bin/python -m pytest tests/test_release_2_28_0.py -v
"""
from datetime import date

import pytest
import requests

import budget_alerts
import signal_notify
from api.auth import User, get_current_user
from tests.test_release_2_27_0 import NOV, budget, check, home, spend  # noqa: F401

SETTINGS = {"enabled": True, "url": "http://truenas.local:8080", "number": "+4915100000001",
            "recipients": ["+4915100000001", "+4915100000002"]}


class FakeSignal:
    def __init__(self):
        self.sent, self.down, self.refuse = [], False, None

    def post(self, url, json=None, timeout=None):
        if self.down:
            raise requests.exceptions.ConnectionError("refused")
        if self.refuse:
            return FakeResponse(400, {"error": self.refuse})
        self.sent.append({"url": url, **json})
        return FakeResponse(201, {"timestamp": "1"})


class FakeResponse:
    def __init__(self, status, body):
        self.status_code, self._body, self.text = status, body, str(body)

    def json(self):
        return self._body


@pytest.fixture
def signal(monkeypatch):
    fake = FakeSignal()
    monkeypatch.setattr(signal_notify.requests, "post", fake.post)
    return fake


def turn_on(api):
    response = api.put("/api/notifications/signal", json=SETTINGS)
    assert response.status_code == 200, response.text
    # Alerts are dated by SQLite, to the second; let "since" be a bit earlier.
    api.db.set_preference(signal_notify.PREF_SINCE, "2000-01-01 00:00:00")


def test_an_alert_goes_to_signal_once(api, home, signal):
    turn_on(api)
    budget(home, 100.0)
    spend(home, 95.0, "2026-11-02")
    check(home)
    assert signal_notify.deliver_pending(api.db) == 1
    assert signal_notify.deliver_pending(api.db) == 0
    message = signal.sent[0]
    assert message["url"] == "http://truenas.local:8080/v2/send"
    assert message["number"] == "+4915100000001"
    assert message["recipients"] == ["+4915100000001", "+4915100000002"]
    assert message["notify_self"] is True                 # the owner's phone rings too
    assert message["message"].startswith("MyFinance · Food: 90% used\n€95.00 of €100.00")


def test_waits_while_the_server_is_down(api, home, signal):
    turn_on(api)
    budget(home, 100.0)
    spend(home, 95.0, "2026-11-02")
    check(home)
    signal.down = True
    assert signal_notify.deliver_pending(api.db) == 0
    status = api.get("/api/notifications/signal").json()["last_status"]
    assert status["ok"] is False and "Cannot reach" in status["error"]

    signal.down = False
    assert signal_notify.deliver_pending(api.db) == 1
    assert api.get("/api/notifications/signal").json()["last_status"]["ok"] is True


def test_nothing_from_before_signal_was_turned_on(api, home, signal):
    budget(home, 100.0)
    spend(home, 95.0, "2026-11-02")
    check(home)                                           # before Signal
    with api.db.db_connection() as conn:                  # (times are to the second)
        conn.execute("UPDATE notifications SET created_at = datetime('now', '-5 seconds')")
    api.put("/api/notifications/signal", json=SETTINGS)   # "since" = now
    assert signal_notify.deliver_pending(api.db) == 0
    assert signal.sent == []


def test_nothing_when_off(api, home, signal):
    turn_on(api)
    api.put("/api/notifications/signal", json={**SETTINGS, "enabled": False})
    budget(home, 100.0)
    spend(home, 95.0, "2026-11-02")
    check(home)
    assert signal_notify.deliver_pending(api.db) == 0


def test_nothing_older_than_a_day(api, home, signal):
    turn_on(api)
    budget(home, 100.0)
    spend(home, 95.0, "2026-11-02")
    check(home)
    with api.db.db_connection() as conn:
        conn.execute("UPDATE notifications SET created_at = datetime('now', '-2 days')")
    assert signal_notify.deliver_pending(api.db) == 0


@pytest.mark.parametrize("change, error", [
    ({"url": "truenas:8080"}, "http://"),
    ({"number": "015100000001"}, "country code"),
    ({"recipients": ["+49151", "Marie"]}, "Marie"),
    ({"recipients": []}, "Fill in"),
])
def test_settings_are_checked(api, change, error):
    response = api.put("/api/notifications/signal", json={**SETTINGS, **change})
    assert response.status_code == 400
    assert error in response.json()["detail"]


def test_a_group_is_a_recipient(api):
    response = api.put("/api/notifications/signal",
                       json={**SETTINGS, "recipients": ["group.dGVzdA=="]})
    assert response.status_code == 200, response.text


def test_only_an_administrator_changes_them(api):
    api.app.dependency_overrides[get_current_user] = lambda: User(username="marie")
    assert api.put("/api/notifications/signal", json=SETTINGS).status_code == 403
    assert api.post("/api/notifications/signal/test", json=SETTINGS).status_code == 403
    assert api.get("/api/notifications/signal").status_code == 200


def test_the_test_message(api, signal):
    response = api.post("/api/notifications/signal/test", json=SETTINGS)
    assert response.status_code == 200, response.text
    assert "Test message" in signal.sent[0]["message"]

    signal.refuse = "Invalid account (phone number), make sure you linked it"
    response = api.post("/api/notifications/signal/test", json=SETTINGS)
    assert response.status_code == 400
    assert "linked it" in response.json()["detail"]


def test_the_bell_hands_new_alerts_to_signal(api, home, signal, monkeypatch):
    monkeypatch.setattr(budget_alerts, "default_warning_level", lambda: 90)
    monkeypatch.setattr(signal_notify, "deliver_in_background", signal_notify.deliver_pending)
    turn_on(api)
    budget(home, 100.0)
    spend(home, 120.0, date.today().isoformat())
    api.get("/api/notifications/")
    assert len(signal.sent) == 1
