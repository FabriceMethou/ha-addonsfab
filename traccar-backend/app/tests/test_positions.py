"""Phones post positions, status, SOS and check-ins to the backend."""
import json
import time

import httpx
import pytest
import respx

from app import forwarder
from app.broadcast import bus
from app.database import add_device_to_group, create_group, get_device_state, set_place_group
from app.routers.stream import handle_traccar_frame
from app.tests.conftest import OSMAND, TRACCAR, auth, mock_admin_session, seed_session

pytestmark = pytest.mark.asyncio

NOW_MS = int(time.time()) * 1000


def fix(offset_s: int = 0, **extra) -> dict:
    return {"time": NOW_MS + offset_s * 1000, "latitude": 48.0, "longitude": 2.0,
            "speed": 0.0, "accuracy": 8.0, "battery": 80.0, **extra}


@pytest.fixture
async def tokens():
    alice = await seed_session(device_unique_id="ml360-alice", traccar_device_id=1, display_name="Alice")
    bob = await seed_session(device_unique_id="ml360-bob", traccar_device_id=2, display_name="Bob")
    fam = await create_group("Family", "#4CAF50", owner_unique_id="ml360-alice")
    await add_device_to_group("ml360-bob", fam["id"])
    return {"alice": alice, "bob": bob, "family": fam}


def _drain(sub) -> list[dict]:
    out = []
    while not sub.queue.empty():
        out.append(json.loads(sub.queue.get_nowait()))
    return out


def _mock_no_places():
    mock_admin_session()
    respx.get(f"{TRACCAR}/api/geofences").mock(return_value=httpx.Response(200, json=[]))


@respx.mock
async def test_positions_are_forwarded_to_traccar_on_the_lan_in_order(client, tokens):
    _mock_no_places()
    osmand = respx.get(f"{OSMAND}/").mock(return_value=httpx.Response(200))
    resp = await client.post("/positions", headers=auth(tokens["alice"]), json={
        "positions": [fix(20, speed=10.0), fix(0, charging=True)],
    })
    assert resp.json() == {"accepted": 2}
    await forwarder.forward_once()
    sent = [dict(c.request.url.params) for c in osmand.calls]
    assert [int(p["timestamp"]) for p in sent] == [NOW_MS // 1000, NOW_MS // 1000 + 20]
    assert sent[0]["id"] == "ml360-alice"
    assert sent[0]["charge"] == "true"
    assert float(sent[1]["speed"]) == pytest.approx(10.0 * 3.6 / 1.852, abs=0.01)


@respx.mock
async def test_traccar_down_delays_history_but_not_detection(client, tokens):
    """Regression for I-01: alerts no longer wait for Traccar."""
    _mock_no_places()
    osmand = respx.get(f"{OSMAND}/").mock(side_effect=[
        httpx.Response(200), httpx.Response(503), httpx.Response(200), httpx.Response(200),
    ])
    bob = await bus.subscribe(device_id=2, visible={1, 2})
    resp = await client.post("/positions", headers=auth(tokens["alice"]),
                             json={"positions": [fix(0), fix(10), fix(20)]})
    assert resp.json() == {"accepted": 3}
    assert [m["type"] for m in _drain(bob)] == ["position"]      # live straight away

    await forwarder.forward_once()                               # Traccar refuses the 2nd
    health = (await client.get("/health")).json()
    assert health["status"] == "degraded"
    assert health["pending_positions"] == 2

    await forwarder.forward_once()                               # Traccar is back
    health = (await client.get("/health")).json()
    assert (health["status"], health["pending_positions"]) == ("ok", 0)
    assert [int(dict(c.request.url.params)["timestamp"]) for c in osmand.calls] == [
        NOW_MS // 1000, NOW_MS // 1000 + 10, NOW_MS // 1000 + 10, NOW_MS // 1000 + 20,
    ]


@respx.mock
async def test_a_resent_batch_is_acknowledged_without_storing_twice(client, tokens):
    _mock_no_places()
    osmand = respx.get(f"{OSMAND}/").mock(return_value=httpx.Response(200))
    body = {"positions": [fix(0), fix(10)]}
    await client.post("/positions", headers=auth(tokens["alice"]), json=body)
    await forwarder.forward_once()
    again = await client.post("/positions", headers=auth(tokens["alice"]), json=body)
    assert again.json() == {"accepted": 2}
    await forwarder.forward_once()
    assert osmand.call_count == 2


@respx.mock
async def test_live_update_reaches_the_circle_with_every_field(client, tokens):
    _mock_no_places()
    respx.get(f"{OSMAND}/").mock(return_value=httpx.Response(200))
    bob = await bus.subscribe(device_id=2, visible={1, 2})
    stranger = await bus.subscribe(device_id=9, visible={9})
    await client.post("/positions", headers=auth(tokens["alice"]),
                      json={"positions": [fix(0, course=90.0, charging=True)]})
    [update] = [m for m in _drain(bob) if m["type"] == "position"]
    assert update["device_id"] == 1
    assert update["accuracy"] == 8.0
    assert update["course"] == 90.0
    assert update["is_charging"] is True
    assert update["battery_level"] == 80.0
    assert update["fix_time"].startswith(time.strftime("%Y-", time.gmtime()))
    assert _drain(stranger) == []


@respx.mock
async def test_traccar_echo_of_a_posted_position_is_not_processed_twice(client, tokens):
    _mock_no_places()
    respx.get(f"{OSMAND}/").mock(return_value=httpx.Response(200))
    await client.post("/positions", headers=auth(tokens["alice"]), json={"positions": [fix(0)]})
    bob = await bus.subscribe(device_id=2, visible={1, 2})
    echo = {"positions": [{"deviceId": 1, "latitude": 48.0, "longitude": 2.0, "speed": 0,
                           "fixTime": time.strftime("%Y-%m-%dT%H:%M:%S.000+00:00",
                                                    time.gmtime(NOW_MS // 1000)),
                           "attributes": {}}]}
    await handle_traccar_frame(json.dumps(echo))
    assert _drain(bob) == []


@respx.mock
async def test_older_apps_positions_from_traccar_still_go_through_detection(client, tokens):
    _mock_no_places()
    bob = await bus.subscribe(device_id=2, visible={1, 2})
    frame = {"positions": [
        {"deviceId": 1, "latitude": 48.0, "longitude": 2.0, "speed": 10.0, "accuracy": 5,
         "fixTime": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
         "attributes": {"batteryLevel": 55, "alarm": "sos"}},
        {"deviceId": 2, "latitude": 48.1, "longitude": 2.1, "speed": 0,
         "fixTime": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "attributes": {}},
    ]}
    await handle_traccar_frame(json.dumps(frame))
    messages = _drain(bob)
    assert {m["device_id"] for m in messages if m["type"] == "position"} == {1, 2}
    assert [m["kind"] for m in messages if m["type"] == "alert"] == ["sos"]
    speed = next(m for m in messages if m["type"] == "position" and m["device_id"] == 1)["speed_kmh"]
    assert speed == pytest.approx(18.52)


async def test_traccar_events_are_no_longer_forwarded(client, tokens):
    bob = await bus.subscribe(device_id=2, visible={1, 2})
    await handle_traccar_frame(json.dumps({"events": [{"deviceId": 1, "type": "geofenceEnter"}]}))
    assert _drain(bob) == []


async def test_positions_require_a_token(client):
    resp = await client.post("/positions", json={"positions": []})
    assert resp.status_code == 401


# ---------------------------------------------------------------------------
# Status, SOS, check-in, alerts
# ---------------------------------------------------------------------------

async def test_status_is_stored_and_shown_to_the_circle(client, tokens):
    bob = await bus.subscribe(device_id=2, visible={1, 2})
    resp = await client.post("/status", headers=auth(tokens["alice"]),
                             json={"tracking": "paused", "app_version": "1.2.0"})
    assert resp.json() == {"sharing": "paused"}
    messages = _drain(bob)
    assert {"type": "member_status", "device_id": 1, "sharing": "paused",
            "app_version": "1.2.0", "issues": [], "bubble_until": None} in messages
    assert [m["title"] for m in messages if m["type"] == "alert"] == ["Alice paused location sharing"]


@respx.mock
async def test_sos_tells_the_circle_and_says_how_many_were_told(client, tokens):
    _mock_no_places()
    osmand = respx.get(f"{OSMAND}/").mock(return_value=httpx.Response(200))
    bob = await bus.subscribe(device_id=2, visible={1, 2})
    resp = await client.post("/sos", headers=auth(tokens["alice"]),
                             json={"latitude": 48.0, "longitude": 2.0, "accuracy": 12})
    assert resp.status_code == 201
    assert resp.json()["recipients"] == 1
    assert [m["kind"] for m in _drain(bob) if m["type"] == "alert"] == ["sos"]
    await forwarder.forward_once()
    assert dict(osmand.calls[0].request.url.params)["alarm"] == "sos"


@respx.mock
async def test_second_sos_press_is_never_swallowed(client, tokens):
    _mock_no_places()
    respx.get(f"{OSMAND}/").mock(return_value=httpx.Response(200))
    for _ in range(2):
        resp = await client.post("/sos", headers=auth(tokens["alice"]), json={"kind": "sos"})
        assert resp.status_code == 201
    alerts = (await client.get("/alerts", headers=auth(tokens["bob"]))).json()
    assert [a["kind"] for a in alerts] == ["sos", "sos"]


@respx.mock
async def test_a_retried_sos_is_one_alert_but_a_second_press_is_another(client, tokens):
    """S2: the phone's id makes a retry after a lost reply harmless."""
    _mock_no_places()
    respx.get(f"{OSMAND}/").mock(return_value=httpx.Response(200))
    first = await client.post("/sos", headers=auth(tokens["alice"]), json={"request_id": "a-1"})
    retry = await client.post("/sos", headers=auth(tokens["alice"]), json={"request_id": "a-1"})
    again = await client.post("/sos", headers=auth(tokens["alice"]), json={"request_id": "a-2"})
    assert retry.json() == first.json()
    assert again.json()["alert_id"] != first.json()["alert_id"]
    alerts = (await client.get("/alerts", headers=auth(tokens["bob"]))).json()
    assert [a["kind"] for a in alerts] == ["sos", "sos"]


@respx.mock
async def test_crash_answers_and_silent_sos(client, tokens):
    """S5, S7."""
    _mock_no_places()
    respx.get(f"{OSMAND}/").mock(return_value=httpx.Response(200))
    await client.post("/sos", headers=auth(tokens["alice"]), json={"kind": "crash_ok"})
    await client.post("/sos", headers=auth(tokens["alice"]), json={"kind": "crash_help"})
    await client.post("/sos", headers=auth(tokens["alice"]), json={"kind": "sos", "silent": True})
    alerts = (await client.get("/alerts", headers=auth(tokens["bob"]))).json()
    by_kind = {a["kind"]: a for a in alerts}
    assert by_kind["crash_ok"]["severity"] == "warning"
    assert by_kind["crash_ok"]["title"] == "Alice had a crash but is OK"
    assert by_kind["crash"]["title"] == "Crash — Alice"
    assert by_kind["crash"]["severity"] == "critical"
    assert "send a message rather than calling" in by_kind["sos"]["body"]


async def test_resolving_an_sos(client, tokens):
    resp = await client.post("/sos/resolve", headers=auth(tokens["alice"]))
    assert resp.status_code == 201
    alerts = (await client.get("/alerts", headers=auth(tokens["bob"]))).json()
    assert alerts[0]["title"] == "Alice is safe"


@respx.mock
async def test_on_my_way_names_the_destination(client, tokens):
    mock_admin_session()
    respx.get(f"{TRACCAR}/api/geofences").mock(return_value=httpx.Response(200, json=[
        {"id": 100, "name": "Home", "area": "CIRCLE (48.0 2.0, 100)"},
    ]))
    await set_place_group(100, tokens["family"]["id"])
    resp = await client.post("/checkin", headers=auth(tokens["alice"]),
                             json={"kind": "on_my_way", "place_id": 100})
    assert resp.status_code == 201
    assert resp.json()["title"] == "Alice is on the way to Home"
    assert resp.json()["recipients"] == 1


@respx.mock
async def test_checkin_here_names_the_current_place(client, tokens):
    mock_admin_session()
    respx.get(f"{TRACCAR}/api/geofences").mock(return_value=httpx.Response(200, json=[
        {"id": 100, "name": "Home", "area": "CIRCLE (48.0 2.0, 100)"},
    ]))
    respx.get(f"{OSMAND}/").mock(return_value=httpx.Response(200))
    await client.post("/positions", headers=auth(tokens["alice"]), json={"positions": [fix(0)]})
    resp = await client.post("/checkin", headers=auth(tokens["alice"]), json={"kind": "here"})
    assert resp.json()["title"] == "Alice checked in at Home"


async def test_alerts_catch_up_from_an_id(client, tokens):
    for _ in range(3):
        await client.post("/sos/resolve", headers=auth(tokens["alice"]))
    all_alerts = (await client.get("/alerts", headers=auth(tokens["bob"]))).json()
    newest_first = [a["id"] for a in all_alerts]
    assert newest_first == sorted(newest_first, reverse=True)
    since = (await client.get(f"/alerts?since_id={newest_first[1]}",
                              headers=auth(tokens["bob"]))).json()
    assert [a["id"] for a in since] == [newest_first[0]]


async def test_request_status_only_reaches_my_circle(client, tokens):
    await seed_session(device_unique_id="ml360-carol", traccar_device_id=3)
    alice = await bus.subscribe(device_id=1, visible={1, 2})
    bob = await bus.subscribe(device_id=2, visible={1, 2})
    carol = await bus.subscribe(device_id=3, visible={3})
    resp = await client.post("/request-status", headers=auth(tokens["alice"]))
    assert resp.status_code == 204
    assert _drain(bob) == [{"type": "status_request"}]
    assert _drain(alice) == []
    assert _drain(carol) == []


async def test_locate_one_member_and_keep_them_live(client, tokens):
    """M5 asks one phone; M4 asks it to keep reporting while watched."""
    await seed_session(device_unique_id="ml360-carol", traccar_device_id=3)
    bob = await bus.subscribe(device_id=2, visible={1, 2})
    resp = await client.post("/request-status?device_id=2&live_seconds=60", headers=auth(tokens["alice"]))
    assert resp.status_code == 204
    assert _drain(bob) == [{"type": "status_request", "live_seconds": 60}]
    # Nobody outside the circles, and no longer than a minute per request.
    assert (await client.post("/request-status?device_id=3", headers=auth(tokens["alice"]))).status_code == 404
    assert (await client.post("/request-status?device_id=2&live_seconds=600",
                              headers=auth(tokens["alice"]))).status_code == 422


@respx.mock
async def test_state_remembers_last_position_for_checkins(client, tokens):
    _mock_no_places()
    respx.get(f"{OSMAND}/").mock(return_value=httpx.Response(200))
    await client.post("/positions", headers=auth(tokens["alice"]), json={"positions": [fix(0)]})
    state = await get_device_state(1)
    assert (state["last_latitude"], state["last_longitude"]) == (48.0, 2.0)


@respx.mock
async def test_a_trip_saved_offline_goes_to_history_without_moving_the_map(client, tokens):
    """Back online after a flight: the family sees where she is now, and the
    flight appears in her history, but the map does not replay it."""
    _mock_no_places()
    osmand = respx.get(f"{OSMAND}/").mock(return_value=httpx.Response(200))
    bob = await bus.subscribe(device_id=2, visible={1, 2})

    arrived = fix(0, latitude=41.3, longitude=2.08)          # current: landed
    await client.post("/positions", headers=auth(tokens["alice"]), json={"positions": [arrived]})
    await forwarder.forward_once()
    first = [m for m in _drain(bob) if m["type"] == "position"]
    assert [(m["latitude"], m["longitude"]) for m in first] == [(41.3, 2.08)]

    # 230 m/s, about 830 km/h: a flight, found in the backlog.
    flight = [fix(-7200 + i * 600, latitude=48.0 - i * 0.5, speed=230.0) for i in range(12)]
    resp = await client.post("/positions", headers=auth(tokens["alice"]), json={"positions": flight})
    assert resp.json() == {"accepted": 12}
    landed = _drain(bob)
    assert [(m["type"], m.get("title")) for m in landed] == [("alert", "Alice landed at Josep Tarradellas Barcelona-El Prat Airport (BCN)")]  # L-06, A5

    await forwarder.forward_once()
    assert osmand.call_count == 13                       # all stored in the history
    messages = _drain(bob)
    assert [m["type"] for m in messages] == ["history_updated"]   # nobody's map moved
    assert messages[0]["device_id"] == 1


@respx.mock
async def test_only_the_newest_of_a_batch_moves_the_map(client, tokens):
    _mock_no_places()
    respx.get(f"{OSMAND}/").mock(return_value=httpx.Response(200))
    bob = await bus.subscribe(device_id=2, visible={1, 2})
    batch = [fix(-300 + i * 60, latitude=48.0 + i * 0.01) for i in range(6)]
    await client.post("/positions", headers=auth(tokens["alice"]), json={"positions": batch})
    updates = [m for m in _drain(bob) if m["type"] == "position"]
    assert [m["latitude"] for m in updates] == [48.05]


async def test_a_fix_dated_in_the_future_is_pulled_back_to_now(client, tokens):
    """Regression for S-01: a wrong phone clock froze the person on the map."""
    with respx.mock:
        _mock_no_places()
        await client.post("/positions", headers=auth(tokens["alice"]),
                          json={"positions": [fix(3 * 24 * 3600, latitude=10.0)]})  # 3 days ahead
        await client.post("/positions", headers=auth(tokens["alice"]),
                          json={"positions": [fix(60, latitude=11.0)]})
    state = await get_device_state(1)
    assert state["last_latitude"] == 11.0


async def test_mock_locations_are_flagged_to_the_family(client, tokens):
    with respx.mock:
        _mock_no_places()
        await client.post("/positions", headers=auth(tokens["alice"]),
                          json={"positions": [fix(0, mock=True)]})
    assert (await get_device_state(1))["last_mock"] == 1


async def test_uploads_are_limited_per_phone(client, tokens):
    codes = set()
    for _ in range(61):
        resp = await client.post("/positions", headers=auth(tokens["alice"]), json={"positions": []})
        codes.add(resp.status_code)
    assert codes == {200, 429}


async def test_settings_that_make_a_dot_late_reach_the_circle(client, tokens):
    """M1: Battery Saver and the like keep a phone sharing, but late."""
    bob = await bus.subscribe(device_id=2, visible={1, 2})
    await client.post("/status", headers=auth(tokens["alice"]), json={
        "tracking": "active", "location_permission": "always", "location_enabled": True,
        "battery_optimized": True, "power_save": True, "background_restricted": False,
        "precise_location": True, "app_version": "1.2.5",
    })
    status = next(m for m in _drain(bob) if m["type"] == "member_status")
    assert status["sharing"] == "active"
    assert status["issues"] == ["power_save", "battery_optimized"]


async def test_a_quick_note_reaches_only_its_person(client, tokens):
    """P3."""
    await seed_session(device_unique_id="ml360-carol", traccar_device_id=3)
    alice = await bus.subscribe(device_id=1, visible={1, 2})
    bob = await bus.subscribe(device_id=2, visible={1, 2})
    resp = await client.post("/notes", headers=auth(tokens["alice"]),
                             json={"device_id": 2, "text": "Charge your phone"})
    assert resp.status_code == 204
    [note] = _drain(bob)
    assert (note["type"], note["device_id"], note["from_name"], note["text"]) == \
        ("note", 1, "Alice", "Charge your phone")
    assert _drain(alice) == []
    # Nobody outside the circles, and not to oneself.
    assert (await client.post("/notes", headers=auth(tokens["alice"]),
                              json={"device_id": 3, "text": "hi"})).status_code == 404
    assert (await client.post("/notes", headers=auth(tokens["alice"]),
                              json={"device_id": 1, "text": "hi"})).status_code == 404


async def test_a_note_to_an_offline_phone_waits_for_its_connection(client, tokens):
    from app.routers import notes
    await client.post("/notes", headers=auth(tokens["alice"]), json={"device_id": 2, "text": "Call me"})
    assert [n["text"] for n in notes.take_waiting(2)] == ["Call me"]
    assert notes.take_waiting(2) == []
