"""Fixes from the 2026-09 design, logic, security and infrastructure review."""
import json
from datetime import timedelta

import aiosqlite
import httpx
import pytest
import respx
from httpx import ASGITransport, AsyncClient

from app import database, engine
from app.broadcast import bus
from app.database import (
    add_device_to_group, create_group, get_device_state, get_session, hash_token, init_db,
    recent_alerts, save_device_state, utcnow,
)
from app.main import app
from app.routers.stream import MAX_STREAMS_PER_PHONE, _open_streams, handle_traccar_frame
from app.tests.conftest import TRACCAR, auth, seed_session
from app.versions import is_supported

pytestmark = pytest.mark.asyncio


async def _family():
    alice = await seed_session(device_unique_id="ml360-alice", traccar_device_id=1, display_name="Alice")
    bob = await seed_session(device_unique_id="ml360-bob", traccar_device_id=2, display_name="Bob")
    fam = await create_group("Family", "#4CAF50", owner_unique_id="ml360-alice")
    await add_device_to_group("ml360-bob", fam["id"])
    return alice, bob, fam


def _drain(sub) -> list[dict]:
    out = []
    while not sub.queue.empty():
        out.append(json.loads(sub.queue.get_nowait()))
    return out


# --- S-05: tokens are stored hashed -----------------------------------------

async def test_tokens_are_stored_hashed_and_still_work(client):
    token = await seed_session(device_unique_id="ml360-a", traccar_device_id=1)
    async with aiosqlite.connect(database._DB_PATH, uri=True) as db:
        async with db.execute("SELECT token FROM device_sessions") as cur:
            stored = [row[0] async for row in cur]
    assert stored == [hash_token(token)]
    assert (await client.get("/groups", headers=auth(token))).status_code == 200


async def test_clear_tokens_from_an_older_version_are_hashed_on_start(tmp_path, monkeypatch):
    path = str(tmp_path / "old.db")
    monkeypatch.setattr(database, "_DB_PATH", path)
    monkeypatch.setattr(database, "_DB_URI", False)
    await init_db()
    old = "0b9c6a8e-1d2f-4c3b-9a8e-7f6d5c4b3a21"
    async with aiosqlite.connect(path) as db:
        await db.execute(
            "INSERT INTO device_sessions (token, traccar_device_id, display_name, device_unique_id)"
            " VALUES (?, 1, 'Alice', 'ml360-alice')", (old,))
        await db.commit()
    await init_db()
    await init_db()  # idempotent: a hash is never hashed again
    assert (await get_session(old))["device_unique_id"] == "ml360-alice"


# --- L-05: phones that go silent --------------------------------------------

async def _silent_for(hours: float, **state) -> None:
    await save_device_state({
        **engine._default_state(1), **state,
        "last_seen_at": database.iso(utcnow() - timedelta(hours=hours)),
    })


async def test_a_silent_phone_is_flagged_once_and_welcomed_back(client):
    await _family()
    await _silent_for(2.5)
    bob = await bus.subscribe(device_id=2, visible={1, 2})

    assert await engine.check_silent_devices() == [1]
    assert await engine.check_silent_devices() == []           # no repeat
    assert (await get_device_state(1))["sharing"] == "no_signal"

    await engine.process_status(1, {"tracking": "active"})
    titles = [m["title"] for m in _drain(bob) if m["type"] == "alert"]
    assert titles == ["Alice has not been heard from for 2 hours", "Alice is back online"]


@pytest.mark.parametrize("comes_back", ["status", "position"])
async def test_a_short_silence_shows_on_the_page_but_alerts_nobody(client, monkeypatch, comes_back):
    async def no_places(unique_id):
        return []
    monkeypatch.setattr(engine, "places_for_device", no_places)
    await _family()
    await _silent_for(1.2)
    bob = await bus.subscribe(device_id=2, visible={1, 2})
    assert await engine.check_silent_devices() == [1]
    if comes_back == "status":
        await engine.process_status(1, {"tracking": "active"})
    else:
        await engine.process(1, {"fix_time": utcnow(), "latitude": 48.0, "longitude": 2.0,
                                 "speed_kmh": 0.0, "accuracy": 10.0})
    messages = _drain(bob)
    assert [m["sharing"] for m in messages if m["type"] == "member_status"] == ["no_signal", "active"]
    assert [m for m in messages if m["type"] == "alert"] == []


async def test_a_silence_that_goes_on_alerts_later(client):
    await _family()
    await _silent_for(1.2)
    bob = await bus.subscribe(device_id=2, visible={1, 2})
    assert await engine.check_silent_devices() == [1]
    assert await engine.check_silent_devices(utcnow() + timedelta(hours=1)) == []
    await engine.check_silent_devices(utcnow() + timedelta(hours=2))
    assert len([m for m in _drain(bob) if m["type"] == "alert"]) == 1


# Oslo airport, then the same silence in the air, then neither.
@pytest.mark.parametrize("last_seen, hours, alerts", [
    ({"last_latitude": 60.1939, "last_longitude": 11.1004}, 5, 0),
    ({"last_latitude": 60.1939, "last_longitude": 11.1004}, 12.5, 1),
    ({"last_latitude": 58.0, "last_longitude": 9.0, "flight_state": "air"}, 5, 0),
    ({"last_latitude": 48.0, "last_longitude": 2.0}, 5, 1),
])
async def test_a_phone_in_flight_mode_does_not_worry_the_family(client, last_seen, hours, alerts):
    await _family()
    await _silent_for(hours, **last_seen)
    bob = await bus.subscribe(device_id=2, visible={1, 2})
    assert await engine.check_silent_devices() == [1]
    assert len([m for m in _drain(bob) if m["type"] == "alert"]) == alerts


async def test_living_beside_an_airport_is_not_flying(client):
    await _family()
    await _silent_for(3, last_latitude=60.1939, last_longitude=11.1004)
    await database.set_presence(1, 7, True, database.iso(utcnow()))
    bob = await bus.subscribe(device_id=2, visible={1, 2})
    await engine.check_silent_devices()
    assert len([m for m in _drain(bob) if m["type"] == "alert"]) == 1


async def test_a_paused_phone_is_not_reported_as_silent(client):
    await _family()
    state = engine._default_state(1)
    state["sharing"] = "paused"
    state["last_seen_at"] = database.iso(utcnow() - timedelta(hours=5))
    await save_device_state(state)
    assert await engine.check_silent_devices() == []


# --- L-09: devices that never enrolled --------------------------------------

async def test_positions_of_unenrolled_devices_raise_nothing(client):
    await _family()
    frame = {"positions": [{
        "deviceId": 55, "latitude": 48.0, "longitude": 2.0, "speed": 0,
        "fixTime": database.iso(utcnow()), "attributes": {"alarm": "sos"},
    }]}
    await handle_traccar_frame(json.dumps(frame))
    assert await get_device_state(55) is None
    assert await recent_alerts(10) == []


# --- S-10: live connections per phone ---------------------------------------

async def test_a_phone_cannot_open_endless_live_connections(client):
    alice, _, _ = await _family()
    _open_streams[1] = MAX_STREAMS_PER_PHONE
    resp = await client.get("/stream", headers=auth(alice))
    assert resp.status_code == 429


# --- S-07: crash reports are bounded ----------------------------------------

async def test_oversized_crash_reports_are_refused(client):
    resp = await client.post("/crash-report", json={
        "error_type": "X", "error_message": "m", "stacktrace": "x" * 100_000,
    })
    assert resp.status_code == 422


# --- I-05: too-old apps are told to update ----------------------------------

async def test_an_app_too_old_is_asked_to_update(client):
    alice, _, _ = await _family()
    old = await client.get("/groups", headers={**auth(alice), "X-MyLife360-Version": "1.1.0"})
    assert old.status_code == 426
    assert "update" in old.json()["detail"]
    current = await client.get("/groups", headers={**auth(alice), "X-MyLife360-Version": "1.2.4"})
    assert current.status_code == 200
    assert (await client.get("/groups", headers=auth(alice))).status_code == 200


async def test_an_app_too_old_can_still_fetch_its_update(client):
    alice, _, _ = await _family()
    resp = await client.get("/app/latest", headers={**auth(alice), "X-MyLife360-Version": "1.0.0"})
    assert resp.status_code != 426


async def test_versions_compare_as_numbers():
    assert is_supported("1.10.0", "1.2.0")
    assert is_supported("1.2.0-debug", "1.2.0")
    assert not is_supported("1.1.9", "1.2.0")


# --- L-13: phone number for the Call button ---------------------------------

@respx.mock
async def test_a_phone_number_is_shared_with_the_circle(client):
    alice, bob, _ = await _family()
    resp = await client.put("/devices/me/phone", headers=auth(alice),
                            json={"phone_number": "+33 6 12 34 56 78"})
    assert resp.json() == {"phone_number": "+33612345678"}

    respx.get(f"{TRACCAR}/api/session").mock(return_value=httpx.Response(200, json={"id": 1}))
    respx.get(f"{TRACCAR}/api/devices").mock(return_value=httpx.Response(200, json=[
        {"id": 1, "name": "Alice's phone"}, {"id": 2, "name": "Bob's phone"}]))
    respx.get(f"{TRACCAR}/api/positions").mock(return_value=httpx.Response(200, json=[]))
    family = (await client.get("/family", headers=auth(bob))).json()
    assert {m["name"]: m["phone"] for m in family} == {"Alice": "+33612345678", "Bob": None}

    cleared = await client.put("/devices/me/phone", headers=auth(alice), json={"phone_number": ""})
    assert cleared.json() == {"phone_number": None}


# --- S-04 / I-06: the admin page --------------------------------------------

async def test_the_admin_page_is_only_reachable_through_home_assistant(client):
    await _family()
    assert (await client.get("/")).status_code == 404
    assert (await client.post("/admin/revoke/1")).status_code == 404

    ingress = ASGITransport(app=app, client=("172.30.32.2", 40000))
    async with AsyncClient(transport=ingress, base_url="http://test") as ha:
        page = await ha.get("/")
        assert page.status_code == 200
        assert "Alice" in page.text and "Bob" in page.text


async def test_a_crafted_name_cannot_run_script_in_the_admin_page(client):
    await seed_session(device_unique_id="ml360-x", traccar_device_id=3,
                       display_name="x');alert(1);//<b>")
    ingress = ASGITransport(app=app, client=("172.30.32.2", 40000))
    async with AsyncClient(transport=ingress, base_url="http://test") as ha:
        page = (await ha.get("/")).text
    assert "onsubmit" not in page
    assert "<b>" not in page
    assert 'data-name="x&#x27;);alert(1);//&lt;b&gt;"' in page


async def test_revoking_a_lost_phone_cuts_it_off(client):
    alice, bob, fam = await _family()
    ingress = ASGITransport(app=app, client=("172.30.32.2", 40000))
    async with AsyncClient(transport=ingress, base_url="http://test") as ha:
        resp = await ha.post("/admin/revoke/2")
        assert resp.status_code == 303
    assert (await client.get("/groups", headers=auth(bob))).status_code == 401
    members = await client.get(f"/groups/{fam['id']}/members", headers=auth(alice))
    assert members.status_code == 200
    assert "Bob" not in members.text


# --- wifi mappings only for places the caller can see ------------------------

@respx.mock
async def test_a_wifi_mapping_needs_a_place_the_caller_can_see(client):
    alice, _, _ = await _family()
    respx.get(f"{TRACCAR}/api/session").mock(return_value=httpx.Response(200, json={"id": 1}))
    respx.get(f"{TRACCAR}/api/geofences").mock(
        return_value=httpx.Response(200, json=[{"id": 10, "name": "Home"}]))
    resp = await client.post("/wifi-mappings", headers=auth(alice),
                             json={"ssid": "Livebox-1234", "place_id": 99})
    assert resp.status_code == 404


# --- S-08: one-time enrolment codes -----------------------------------------

def _ingress():
    return AsyncClient(transport=ASGITransport(app=app, client=("172.30.32.2", 40000)),
                       base_url="http://test")


async def _make_code(label: str = "Grandma") -> str:
    async with _ingress() as ha:
        page = await ha.post("/admin/enrolment-codes", content=f"label={label}",
                             headers={"Content-Type": "application/x-www-form-urlencoded"})
    assert page.status_code == 200
    import re
    return re.search(r'class="code">([A-Z0-9 ]+)<', page.text).group(1).replace(" ", "")


@respx.mock
async def test_a_one_time_code_enrols_one_phone_only(client):
    code = await _make_code()
    respx.get(f"{TRACCAR}/api/session").mock(return_value=httpx.Response(200, json={"id": 1}))
    respx.get(f"{TRACCAR}/api/devices").mock(return_value=httpx.Response(200, json=[]))
    respx.post(f"{TRACCAR}/api/devices").mock(return_value=httpx.Response(
        201, json={"id": 20, "name": "Grandma's phone", "uniqueId": "ml360-gm"}))

    first = await client.post("/provision", json={
        "display_name": "Grandma", "device_unique_id": "ml360-gm", "enrolment_code": code.lower()})
    assert first.status_code == 201
    again = await client.post("/provision", json={
        "display_name": "Other", "device_unique_id": "ml360-x", "enrolment_code": code})
    assert again.status_code == 403

    async with _ingress() as ha:
        page = (await ha.get("/")).text
    assert "Grandma" in page and "used" in page
    assert code not in page                       # only a hash is kept


@respx.mock
async def test_a_one_time_code_survives_a_failed_enrolment(client):
    code = await _make_code()
    respx.get(f"{TRACCAR}/api/session").mock(return_value=httpx.Response(500))
    failed = await client.post("/provision", json={
        "display_name": "Grandma", "device_unique_id": "ml360-gm", "enrolment_code": code})
    assert failed.status_code == 503
    assert await database.consume_enrolment_code(code, "ml360-gm") is True


async def test_an_expired_one_time_code_is_refused(client):
    await database.create_enrolment_code("OLDCODE123", "", utcnow() - timedelta(minutes=1))
    resp = await client.post("/provision", json={
        "display_name": "X", "device_unique_id": "ml360-x", "enrolment_code": "OLDCODE123"})
    assert resp.status_code == 403


async def test_one_time_codes_are_made_only_through_home_assistant(client):
    assert (await client.post("/admin/enrolment-codes")).status_code == 404


# --- L-07: crash-check events -----------------------------------------------

async def test_crash_check_events_are_kept_for_tuning(client):
    alice, _, _ = await _family()
    resp = await client.post("/crash-events", headers=auth(alice),
                             json={"kind": "near_miss", "peak_g": 5.2, "speed_kmh": 72})
    assert resp.status_code == 204
    assert (await client.post("/crash-events", json={"kind": "near_miss"})).status_code == 401
    assert (await client.post("/crash-events", headers=auth(alice),
                              json={"kind": "whatever"})).status_code == 422
    assert (await client.post("/crash-events", headers=auth(alice),
                              json={"kind": "drove_on"})).status_code == 204
    async with _ingress() as ha:
        page = (await ha.get("/")).text
    assert "Hard knock" in page and "5.2 g" in page and "72 km/h" in page


# --- Day timeline: addresses on request, finer routes, activity -----------

@respx.mock
async def test_addresses_are_looked_up_once_per_place(client):
    alice, _, _ = await _family()
    respx.get(f"{TRACCAR}/api/session").mock(return_value=httpx.Response(200, json={"id": 1}))
    geocoder = respx.get(f"{TRACCAR}/api/server/geocode").mock(
        return_value=httpx.Response(200, text="12 Rue de la Paix, Paris"))
    first = await client.get("/geocode", headers=auth(alice), params={"latitude": 48.86901, "longitude": 2.33098})
    again = await client.get("/geocode", headers=auth(alice), params={"latitude": 48.86899, "longitude": 2.33101})
    assert first.json() == again.json() == {"address": "12 Rue de la Paix, Paris"}
    assert geocoder.call_count == 1


@respx.mock
async def test_no_geocoder_means_no_address(client):
    alice, _, _ = await _family()
    respx.get(f"{TRACCAR}/api/session").mock(return_value=httpx.Response(200, json={"id": 1}))
    respx.get(f"{TRACCAR}/api/server/geocode").mock(return_value=httpx.Response(404))
    resp = await client.get("/geocode", headers=auth(alice), params={"latitude": 1.0, "longitude": 2.0})
    assert resp.json() == {"address": None}


@respx.mock
async def test_a_day_route_can_ask_for_more_points(client):
    alice, _, _ = await _family()
    respx.get(f"{TRACCAR}/api/session").mock(return_value=httpx.Response(200, json={"id": 1}))
    respx.get(f"{TRACCAR}/api/positions").mock(return_value=httpx.Response(200, json=[
        {"latitude": 48.0, "longitude": 2.0, "speed": 0, "fixTime": f"2026-10-03T08:{i // 60:02d}:{i % 60:02d}Z",
         "attributes": {"activity": "in_vehicle"}} for i in range(1500)
    ]))
    default = await client.get("/route", headers=auth(alice), params={"device_id": 1, "from": "a", "to": "b"})
    finer = await client.get("/route", headers=auth(alice),
                             params={"device_id": 1, "from": "a", "to": "b", "max_points": 2000})
    assert len(default.json()) == 500
    assert len(finer.json()) == 1500
    assert finer.json()[0]["activity"] == "in_vehicle"


async def test_the_activity_reaches_the_family_and_traccar(client):
    alice, _, _ = await _family()
    bob = await bus.subscribe(device_id=2, visible={1, 2})
    with respx.mock:
        respx.get(f"{TRACCAR}/api/session").mock(return_value=httpx.Response(200, json={"id": 1}))
        respx.get(f"{TRACCAR}/api/geofences").mock(return_value=httpx.Response(200, json=[]))
        osmand = respx.get("http://traccar.test:5055/").mock(return_value=httpx.Response(200))
        now_ms = int(utcnow().timestamp() * 1000)
        await client.post("/positions", headers=auth(alice), json={"positions": [
            {"time": now_ms, "latitude": 48.0, "longitude": 2.0, "speed": 20.0, "activity": "in_vehicle"}]})
        from app import forwarder
        await forwarder.forward_once()
    live = [m for m in _drain(bob) if m["type"] == "position"]
    assert live[0]["activity"] == "in_vehicle"
    assert dict(osmand.calls[0].request.url.params)["activity"] == "in_vehicle"


# --- Faster refresh when someone opens the app ---------------------------

async def test_a_phone_that_missed_a_status_request_is_asked_when_it_reconnects(client):
    from app import status_requests
    alice, bob, _ = await _family()
    resp = await client.post("/request-status", headers=auth(alice))
    assert resp.status_code == 204            # Bob is not connected: he hears nothing
    assert status_requests.take(2) is True     # ...but it is remembered for him
    assert status_requests.take(2) is False    # and only once


async def test_answering_clears_the_missed_request(client):
    from app import status_requests
    alice, bob, _ = await _family()
    await client.post("/request-status", headers=auth(alice))
    with respx.mock:
        respx.get(f"{TRACCAR}/api/session").mock(return_value=httpx.Response(200, json={"id": 1}))
        respx.get(f"{TRACCAR}/api/geofences").mock(return_value=httpx.Response(200, json=[]))
        await client.post("/positions", headers=auth(bob), json={"positions": [
            {"time": int(utcnow().timestamp() * 1000), "latitude": 48.0, "longitude": 2.0}]})
    assert status_requests.take(2) is False


@respx.mock
async def test_the_family_list_shows_the_backends_newer_position(client):
    """Traccar gets positions through the outbox, later; the list must not lag."""
    alice, bob, _ = await _family()
    respx.get(f"{TRACCAR}/api/session").mock(return_value=httpx.Response(200, json={"id": 1}))
    respx.get(f"{TRACCAR}/api/geofences").mock(return_value=httpx.Response(200, json=[]))
    now_ms = int(utcnow().timestamp() * 1000)
    await client.post("/positions", headers=auth(alice), json={"positions": [
        {"time": now_ms, "latitude": 48.5, "longitude": 2.5, "speed": 10.0, "battery": 55}]})
    respx.get(f"{TRACCAR}/api/devices").mock(return_value=httpx.Response(200, json=[
        {"id": 1, "name": "Alice's phone"}, {"id": 2, "name": "Bob's phone"}]))
    respx.get(f"{TRACCAR}/api/positions").mock(return_value=httpx.Response(200, json=[
        {"deviceId": 1, "latitude": 40.0, "longitude": 1.0, "speed": 0, "fixTime": "2020-01-01T00:00:00Z",
         "attributes": {"batteryLevel": 90}}]))
    family = {m["name"]: m for m in (await client.get("/family", headers=auth(bob))).json()}
    alice_entry = family["Alice"]
    assert (alice_entry["latitude"], alice_entry["longitude"]) == (48.5, 2.5)
    assert alice_entry["battery_level"] == 55
    assert alice_entry["speed_kmh"] == pytest.approx(36.0, abs=0.1)
