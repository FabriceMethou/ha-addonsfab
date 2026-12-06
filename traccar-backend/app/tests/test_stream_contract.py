"""The live messages match the contract the app is tested against.

The 1.1.0 stream sent positions without their fix time, and the app's crash
check quietly stopped working. The fixture below is copied verbatim into the
app's test resources, where the app parses it.
"""
import json
from datetime import datetime, timezone
from pathlib import Path

import pytest

from app.alerts import public_alert
from app.engine import _member_status, device_issues, live_message

FIXTURE = json.loads((Path(__file__).parent / "fixtures" / "stream_messages.json").read_text())


def test_position_message_has_exactly_the_contract_fields():
    message = live_message(7, {
        "fix_time": datetime(2026, 9, 27, 18, tzinfo=timezone.utc),
        "latitude": 48.8566, "longitude": 2.3522, "speed_kmh": 42.5, "course": 90.0,
        "altitude": 35.0, "accuracy": 8.0, "address": "1 Rue de Rivoli", "battery": 64.0,
        "charging": True, "alarm": "sos", "activity": "in_vehicle",
    })
    assert message == FIXTURE["position"]


def test_alert_message_has_exactly_the_contract_fields():
    alert = {k: v for k, v in FIXTURE["alert"].items() if k != "type"}
    assert {"type": "alert", **public_alert(alert)} == FIXTURE["alert"]


@pytest.mark.parametrize("kind", ["member_status", "device", "history_updated", "note"])
def test_other_messages_are_documented(kind):
    assert FIXTURE[kind]["type"] == kind
    assert "device_id" in FIXTURE[kind]


def test_member_status_message_has_exactly_the_contract_fields():
    state = {"status_json": json.dumps({"app_version": "1.2.0", "power_save": True,
                                        "battery_optimized": True})}
    assert _member_status(7, "paused", state) == FIXTURE["member_status"]


def test_issues_come_most_harmful_first_and_old_phones_have_none():
    everything = {"power_save": True, "background_restricted": True, "precise_location": False,
                  "location_permission": "while_in_use", "battery_optimized": True}
    assert device_issues(everything) == [
        "power_save", "background_restricted", "approximate_location",
        "while_app_open", "battery_optimized"]
    # An app older than 1.2.5 sends none of the new keys.
    assert device_issues({"tracking": "active", "location_permission": "always",
                          "location_enabled": True, "battery_optimized": False}) == []
