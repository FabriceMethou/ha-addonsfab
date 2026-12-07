"""Bubbles (P1, S3): the family sees a rough area; the phone its exact place."""
import json
from datetime import timedelta

import httpx
import pytest
import respx

from app import bubbles, engine
from app.broadcast import bus
from app.database import iso, utcnow
from app.tests.conftest import TRACCAR, auth, mock_admin_session, seed_session
from app.tests.test_engine import HOME, T0, _alerts, _mock_places, family, pos  # noqa: F401

pytestmark = pytest.mark.asyncio


def _drain(sub) -> list[dict]:
    out = []
    while not sub.queue.empty():
        out.append(json.loads(sub.queue.get_nowait()))
    return out


def test_every_point_of_a_cell_shows_as_its_middle():
    a, b = bubbles.blur(48.001, 1.990), bubbles.blur(48.019, 2.000)
    assert a == b
    assert bubbles.blur(48.03, 2.0) != a  # the next cell north
    assert abs(a[0] - 48.001) < 0.02 and abs(a[1] - 1.990) < 0.03


def test_a_blurred_position_says_nothing_exact():
    out = bubbles.blur_entry({"latitude": 48.0012, "longitude": 2.0034, "speed_kmh": 88.0,
                              "course": 90.0, "address": "1 Rue X", "activity": "in_vehicle",
                              "accuracy": 5.0, "battery_level": 50.0, "place_since": {"100": "x"}})
    assert (out["speed_kmh"], out["course"], out["address"], out["activity"]) == (0.0, None, None, None)
    assert out["accuracy"] == bubbles.BLURRED_ACCURACY_M and out["place_since"] == {}
    assert out["battery_level"] == 50.0
    assert (out["latitude"], out["longitude"]) == bubbles.blur(48.0012, 2.0034)


@respx.mock
async def test_the_family_sees_the_blur_and_the_phone_its_own_place(family):
    _mock_places()
    await bubbles.start(1, hours=2)
    alice = await bus.subscribe(device_id=1, visible={1, 2})
    bob = await bus.subscribe(device_id=2, visible={1, 2})
    await engine.process(1, pos(0, lat=48.0012, lon=2.0034, speed_kmh=40.0))
    [own] = [m for m in _drain(alice) if m["type"] == "position"]
    [seen] = [m for m in _drain(bob) if m["type"] == "position"]
    assert (own["latitude"], own["speed_kmh"]) == (48.0012, 40.0)
    assert (seen["latitude"], seen["longitude"]) == bubbles.blur(48.0012, 2.0034)
    assert seen["speed_kmh"] == 0.0


@respx.mock
async def test_arrivals_are_not_told_during_a_bubble(family):
    _mock_places(HOME)
    await engine.process(1, pos(0))
    await bubbles.start(1, hours=2)
    await engine.process(1, pos(60, lat=48.01))
    await engine.process(1, pos(900, lat=48.0))
    assert [a["kind"] for a in await _alerts() if a["kind"] in ("arrival", "departure")] == []


async def test_alert_places_are_blurred_during_a_bubble(family):
    from app import alerts
    await bubbles.start(1, hours=1)
    alert = await alerts.raise_alert("speeding", "warning", 1, "t", "b", latitude=48.0012, longitude=2.0034)
    assert (alert["latitude"], alert["longitude"]) == bubbles.blur(48.0012, 2.0034)


async def test_an_sos_bursts_the_bubble_and_is_exact(family):
    await bubbles.start(1, hours=3)
    bob = await bus.subscribe(device_id=2, visible={1, 2})
    alert = await engine.raise_emergency(1, "sos", {"latitude": 48.0012, "longitude": 2.0034})
    assert await bubbles.get(1) is None
    assert (alert["latitude"], alert["longitude"]) == (48.0012, 2.0034)
    [status] = [m for m in _drain(bob) if m["type"] == "member_status"]
    assert status["bubble_until"] is None


async def test_starting_extending_and_ending_a_bubble(client, family):
    token = await seed_session(device_unique_id="ml360-alice", traccar_device_id=1, display_name="Alice")
    bob = await bus.subscribe(device_id=2, visible={1, 2})
    resp = await client.put("/bubble", headers=auth(token), json={"hours": 2})
    until = resp.json()["bubble_until"]
    [status] = _drain(bob)
    assert (status["type"], status["bubble_until"]) == ("member_status", until)
    started = (await bubbles.get(1))["started_at"]
    await client.put("/bubble", headers=auth(token), json={"hours": 6})
    assert (await bubbles.get(1))["started_at"] == started  # extending keeps the start
    assert (await client.put("/bubble", headers=auth(token), json={"hours": 48})).status_code == 422
    assert (await client.delete("/bubble", headers=auth(token))).status_code == 204
    assert await bubbles.get(1) is None


async def test_a_bubble_ends_by_itself(family):
    await bubbles.start(1, hours=1)
    assert await bubbles.get(1, utcnow() + timedelta(minutes=59))
    assert await bubbles.get(1, utcnow() + timedelta(minutes=61)) is None


@respx.mock
async def test_the_family_list_and_route_hide_the_bubble(client, family):
    alice = await seed_session(device_unique_id="ml360-alice", traccar_device_id=1, display_name="Alice")
    bob = await seed_session(device_unique_id="ml360-bob", traccar_device_id=2, display_name="Bob")
    mock_admin_session()
    respx.get(f"{TRACCAR}/api/devices").mock(return_value=httpx.Response(200, json=[{"id": 1, "name": "A"}]))
    fix = {"deviceId": 1, "latitude": 48.0012, "longitude": 2.0034, "speed": 10.0,
           "address": "1 Rue X", "fixTime": iso(utcnow() + timedelta(seconds=30)), "attributes": {}}
    respx.get(f"{TRACCAR}/api/positions").mock(side_effect=lambda request: httpx.Response(
        200, json=[fix] if "from" not in request.url.params else
        [{**fix, "fixTime": iso(utcnow() - timedelta(hours=2))}, fix]))
    await bubbles.start(1, hours=1)

    [seen] = (await client.get("/family", headers=auth(bob))).json()
    assert (seen["latitude"], seen["longitude"]) == bubbles.blur(48.0012, 2.0034)
    assert seen["address"] is None and seen["bubble_until"]
    [own] = (await client.get("/family", headers=auth(alice))).json()
    assert own["latitude"] == 48.0012

    params = {"device_id": 1, "from": iso(utcnow() - timedelta(hours=3)), "to": iso(utcnow())}
    assert len((await client.get("/route", headers=auth(bob), params=params)).json()) == 1
    assert len((await client.get("/route", headers=auth(alice), params=params)).json()) == 2
