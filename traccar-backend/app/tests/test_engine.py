"""The backend decides: arrivals, SOS, battery, flights, driving, sharing."""
import json
from datetime import datetime, timedelta, timezone

import httpx
import pytest
import respx

from app import engine
from app.broadcast import bus
from app.database import (
    add_device_to_group, create_group, list_alerts, list_driving_events, set_place_group,
)
from app.tests.conftest import TRACCAR, mock_admin_session, seed_session

pytestmark = pytest.mark.asyncio

HOME = {"id": 100, "name": "Home", "area": "CIRCLE (48.0 2.0, 100.0)"}
SCHOOL = {"id": 101, "name": "School", "area": "CIRCLE (48.1 2.0, 150.0)"}
T0 = datetime.now(timezone.utc).replace(microsecond=0) - timedelta(minutes=5)


def pos(seconds: int = 0, lat: float = 48.0, lon: float = 2.0, **extra) -> dict:
    return {"fix_time": T0 + timedelta(seconds=seconds), "latitude": lat, "longitude": lon,
            "speed_kmh": 0.0, "accuracy": 10.0, **extra}


@pytest.fixture
async def family():
    """Alice (1) and Bob (2) share a circle; Carol (3) is elsewhere."""
    await seed_session(device_unique_id="ml360-alice", traccar_device_id=1, display_name="Alice")
    await seed_session(device_unique_id="ml360-bob", traccar_device_id=2, display_name="Bob")
    await seed_session(device_unique_id="ml360-carol", traccar_device_id=3, display_name="Carol")
    fam = await create_group("Family", "#4CAF50", owner_unique_id="ml360-alice")
    await add_device_to_group("ml360-bob", fam["id"])
    return fam


def _mock_places(*geofences):
    mock_admin_session()
    respx.get(f"{TRACCAR}/api/geofences").mock(return_value=httpx.Response(200, json=list(geofences)))


async def _alerts(kind: str | None = None) -> list[dict]:
    rows = await list_alerts({1, 2, 3}, set(), 0, 100)
    return [r for r in reversed(rows) if kind is None or r["kind"] == kind]


def _drain(sub) -> list[dict]:
    out = []
    while not sub.queue.empty():
        out.append(json.loads(sub.queue.get_nowait()))
    return out


# ---------------------------------------------------------------------------
# Places
# ---------------------------------------------------------------------------

@respx.mock
async def test_departure_and_arrival_are_announced_after_first_sighting(family):
    _mock_places(HOME)
    assert await engine.process(1, pos(0)) is True            # first sighting: silent
    await engine.process(1, pos(60, lat=48.01))               # ~1.1 km away
    await engine.process(1, pos(900, lat=48.0))               # back home
    assert [(a["kind"], a["title"]) for a in await _alerts()] == [
        ("departure", "Alice left Home"),
        ("arrival", "Alice arrived at Home"),
    ]


@respx.mock
async def test_the_edge_of_a_place_does_not_flap(family):
    _mock_places(HOME)
    await engine.process(1, pos(0))
    # 30 m outside the edge: inside the exit margin, so no departure.
    await engine.process(1, pos(60, lat=48.0 + 130 / 111_195))
    await engine.process(1, pos(120))
    assert await _alerts() == []


@respx.mock
async def test_imprecise_fix_inside_does_not_count_as_arrival(family):
    _mock_places(HOME)
    await engine.process(1, pos(0, lat=48.01))
    await engine.process(1, pos(60, accuracy=900.0))
    assert await _alerts("arrival") == []


@respx.mock
async def test_arrivals_reach_the_circle_but_not_the_traveller_or_strangers(family):
    _mock_places(HOME)
    alice = await bus.subscribe(device_id=1, visible={1, 2})
    bob = await bus.subscribe(device_id=2, visible={1, 2})
    carol = await bus.subscribe(device_id=3, visible={3})
    await engine.process(1, pos(0, lat=48.01))
    await engine.process(1, pos(60))
    kinds = lambda sub: [m.get("kind") for m in _drain(sub) if m["type"] == "alert"]  # noqa: E731
    assert kinds(bob) == ["arrival"]
    assert kinds(alice) == []
    assert kinds(carol) == []


@respx.mock
async def test_a_circles_place_only_alerts_that_circle(family):
    others = await create_group("Others", "#000000", owner_unique_id="ml360-carol")
    await add_device_to_group("ml360-alice", others["id"])
    await set_place_group(SCHOOL["id"], others["id"])
    _mock_places(SCHOOL)
    bob = await bus.subscribe(device_id=2, visible={1, 2})
    carol = await bus.subscribe(device_id=3, visible={1, 3})
    await engine.process(1, pos(0))
    await engine.process(1, pos(60, lat=48.1))
    assert [m["kind"] for m in _drain(carol) if m["type"] == "alert"] == ["arrival"]
    assert [m for m in _drain(bob) if m["type"] == "alert"] == []


@respx.mock
async def test_late_positions_update_presence_without_alerting(family):
    _mock_places(HOME)
    old = T0 - timedelta(hours=2)
    await engine.process(1, {**pos(), "fix_time": old})
    await engine.process(1, {**pos(lat=48.01), "fix_time": old + timedelta(minutes=5)})
    assert await _alerts() == []


@respx.mock
async def test_same_position_twice_is_processed_once(family):
    _mock_places()
    assert await engine.process(1, pos(0)) is True
    assert await engine.process(1, pos(0)) is False
    assert await engine.process(1, pos(-10)) is False


# ---------------------------------------------------------------------------
# Emergencies, battery, flights
# ---------------------------------------------------------------------------

@respx.mock
async def test_sos_alarm_raises_a_critical_alert_once(family):
    _mock_places()
    await engine.process(1, pos(0, alarm="sos"))
    await engine.process(1, pos(30, alarm="sos"))
    sos = await _alerts("sos")
    assert len(sos) == 1
    assert sos[0]["severity"] == "critical"


@respx.mock
async def test_low_battery_alerts_once_until_charged(family):
    _mock_places()
    await engine.process(1, pos(0, battery=40.0))
    await engine.process(1, pos(60, battery=14.0))
    await engine.process(1, pos(120, battery=12.0))
    await engine.process(1, pos(180, battery=13.0, charging=True))
    await engine.process(1, pos(240, battery=11.0))
    assert [a["body"] for a in await _alerts("low_battery")] == ["14% left", "11% left"]


@respx.mock
async def test_autobahn_or_tgv_speeds_are_not_a_flight(family):
    _mock_places()
    for i, s in enumerate([230, 245, 250, 320, 318, 120]):
        await engine.process(1, pos(i * 60, speed_kmh=float(s)))
    assert await _alerts("flight") == []


@respx.mock
async def test_flight_takeoff_and_landing(family):
    _mock_places()
    speeds = [30, 250, 800, 820, 40, 10]
    for i, s in enumerate(speeds):
        await engine.process(1, pos(i * 60, speed_kmh=float(s)))
    assert [a["title"] for a in await _alerts("flight")] == ["Alice took off", "Alice landed"]


@respx.mock
async def test_take_off_and_landing_name_the_airports(family):
    """F1, A5: Frankfurt to Billund."""
    _mock_places()
    track = [(50.03, 8.56, 30), (50.10, 8.70, 400), (50.30, 8.90, 800),
             (55.60, 9.10, 800), (55.74, 9.15, 40), (55.74, 9.16, 10)]
    for i, (lat, lon, s) in enumerate(track):
        await engine.process(1, pos(i * 60, lat=lat, lon=lon, speed_kmh=float(s)))
    flights = await _alerts("flight")
    assert [a["title"] for a in flights] == [
        "Alice took off from Frankfurt Main Airport (FRA)",
        "Alice landed at Billund Airport (BLL)",
    ]
    assert flights[1]["body"] == "In Billund"


@respx.mock
async def test_someone_can_keep_their_flights_to_themselves(family):
    """P8."""
    _mock_places()
    await engine.process_status(1, {"tracking": "active", "share_flights": False})
    for i, s in enumerate([30, 250, 800, 820, 40, 10]):
        await engine.process(1, pos(i * 60, speed_kmh=float(s)))
    assert await _alerts("flight") == []


def test_no_airport_far_from_any():
    from app import airports
    assert airports.nearest(48.0, 2.0, 15) is None   # fields south-west of Paris
    assert airports.nearest(49.01, 2.55, 15).iata == "CDG"


# ---------------------------------------------------------------------------
# Driving
# ---------------------------------------------------------------------------

@respx.mock
async def test_hard_braking_is_recorded(family):
    _mock_places()
    await engine.process(1, pos(0, speed_kmh=80.0))
    await engine.process(1, pos(5, speed_kmh=10.0))    # 3.9 m/s² over 5 s
    events = await list_driving_events(1, T0 - timedelta(hours=1))
    assert [e["kind"] for e in events] == ["hard_brake"]
    assert events[0]["value"] == pytest.approx(3.89, abs=0.01)


@respx.mock
async def test_gentle_stop_is_not_hard_braking(family):
    _mock_places()
    await engine.process(1, pos(0, speed_kmh=50.0))
    await engine.process(1, pos(10, speed_kmh=30.0))
    assert await list_driving_events(1, T0 - timedelta(hours=1)) == []


@respx.mock
async def test_speeding_needs_two_fixes_and_is_not_repeated_within_minutes(family):
    _mock_places()
    for i, s in enumerate([120, 140, 145, 150]):
        await engine.process(1, pos(i * 10, speed_kmh=float(s)))
    events = await list_driving_events(1, T0 - timedelta(hours=1))
    # 120→140: the first fix over the limit is not enough. 140→145 records
    # the event; 145→150 is within five minutes of it.
    assert [(e["kind"], e["value"]) for e in events] == [("speeding", 145.0)]


# ---------------------------------------------------------------------------
# Sharing status
# ---------------------------------------------------------------------------

@respx.mock
async def test_pausing_and_resuming_sharing_is_announced(family):
    assert await engine.process_status(1, {"tracking": "active", "app_version": "1.2.0"}) == "active"
    assert await engine.process_status(1, {"tracking": "paused"}) == "paused"
    assert await engine.process_status(1, {"tracking": "active", "location_enabled": False}) == "location_off"
    assert await engine.process_status(1, {"tracking": "active", "location_enabled": True}) == "active"
    assert [a["title"] for a in await _alerts()] == [
        "Alice paused location sharing",
        "Alice turned location off",
        "Alice is sharing location again",
    ]


# ---------------------------------------------------------------------------
# R7: a vague fix far away, too soon, is the phone guessing
# ---------------------------------------------------------------------------

@respx.mock
async def test_a_vague_far_jump_moves_nobody_and_raises_nothing(family):
    _mock_places(HOME)
    await engine.process(1, pos(0))
    # 30 km away a minute later, accuracy 1.5 km: a distant mobile mast.
    assert await engine.process(1, pos(60, lat=48.27, accuracy=1500.0)) is False
    assert await _alerts() == []
    state = await engine.get_device_state(1)
    assert state["last_latitude"] == 48.0


@respx.mock
async def test_real_moves_are_kept_even_when_vague_or_fast(family):
    _mock_places(HOME)
    await engine.process(1, pos(0))
    # Precise: believed, even if far (the departure is real).
    assert await engine.process(1, pos(60, lat=48.27, accuracy=20.0)) is True
    # Vague but after a long gap: possible.
    assert await engine.process(1, pos(60 + 3600, lat=48.0, accuracy=1500.0)) is True
    # An SOS is never held back.
    assert await engine.process(1, pos(3700, lat=48.5, accuracy=2000.0, alarm="sos")) is True


def test_a_plane_reporting_its_speed_is_not_a_jump():
    state = {"last_fix_time": engine.iso(T0), "last_latitude": 48.0, "last_longitude": 2.0}
    plane = pos(60, lat=48.2, accuracy=500.0, speed_kmh=800.0)
    assert engine.is_implausible_jump(state, plane) is False


# ---------------------------------------------------------------------------
# D2, D3, A3, D4: drives
# ---------------------------------------------------------------------------

@respx.mock
async def test_rapid_acceleration_is_recorded(family):
    _mock_places()
    await engine.process(1, pos(0, speed_kmh=10.0))
    await engine.process(1, pos(5, speed_kmh=75.0))    # +65 km/h in 5 s: 3.6 m/s²
    await engine.process(1, pos(10, speed_kmh=90.0))   # +15 km/h in 5 s: ordinary
    events = await list_driving_events(1, T0 - timedelta(hours=1))
    assert [e["kind"] for e in events] == ["rapid_accel"]


def _drive_fixes(start: int, minutes: int, kmh: float = 60.0) -> list[dict]:
    """A fix every 30 s heading north at ``kmh``, then 7 minutes parked."""
    step_deg = kmh / 3.6 * 30 / 111_320
    fixes = [pos(start + i * 30, lat=48.0 + i * step_deg, speed_kmh=kmh) for i in range(minutes * 2 + 1)]
    end_lat = fixes[-1]["latitude"]
    fixes += [pos(start + minutes * 60 + j * 60, lat=end_lat, speed_kmh=0.0) for j in range(1, 8)]
    return fixes


@respx.mock
async def test_a_finished_drive_is_announced_with_its_numbers(family):
    _mock_places()
    for fix in _drive_fixes(0, minutes=10):
        await engine.process(1, fix)
    drives = [a for a in await _alerts("drive")]
    assert [a["title"] for a in drives] == ["Alice finished a drive"]
    assert drives[0]["body"] == "10 km in 10 min · top speed 60 km/h · a smooth drive"


@respx.mock
async def test_moving_the_car_is_not_a_drive(family):
    _mock_places()
    for fix in _drive_fixes(0, minutes=2, kmh=30.0):
        await engine.process(1, fix)
    assert await _alerts("drive") == []


@respx.mock
async def test_a_phone_silent_after_parking_still_ends_its_drive(family):
    _mock_places()
    for fix in _drive_fixes(0, minutes=5)[:11]:   # stops sending mid-drive
        await engine.process(1, fix)
    assert await _alerts("drive") == []
    await engine.finish_stale_drives(T0 + timedelta(minutes=20))
    assert [a["title"] for a in await _alerts("drive")] == ["Alice finished a drive"]


def test_drive_and_week_summaries_read_plainly():
    assert engine.drive_summary(2300, 8, 71, 1, 0, 2) == \
        "2.3 km in 8 min · top speed 71 km/h · 1 hard brake, 2 times over the speed limit"
    week = [{"distance_m": 120_000, "max_kmh": 160, "hard_brakes": 0, "rapid_accels": 1, "speeding": 0},
            {"distance_m": 30_000, "max_kmh": 90, "hard_brakes": 0, "rapid_accels": 0, "speeding": 0}]
    assert engine.week_summary(week) == "2 drives · 150 km · top speed 160 km/h · 1 sudden acceleration"


@respx.mock
async def test_the_weekly_summary_goes_out_once_on_sunday_evening(family):
    _mock_places()
    for fix in _drive_fixes(0, minutes=10):
        await engine.process(1, fix)
    # The latest Sunday, 19:00 (today if Sunday): the drive above is within
    # its week, and the alert it sends (stamped now) within the "once" check.
    # The coming Sunday failed on Mondays: six and a half days ahead.
    today = datetime.now(timezone.utc)
    sunday = (today - timedelta(days=(today.weekday() + 1) % 7)).replace(hour=19)
    assert await engine.send_weekly_driving(sunday - timedelta(days=1)) == []    # Saturday
    assert await engine.send_weekly_driving(sunday - timedelta(hours=3)) == []   # 16:00
    assert await engine.send_weekly_driving(sunday) == [1]
    assert await engine.send_weekly_driving(sunday + timedelta(hours=1)) == []   # once


# ---------------------------------------------------------------------------
# A7: morning check-in
# ---------------------------------------------------------------------------

def test_moving_means_walking_or_clearly_elsewhere():
    state = {"last_latitude": 48.0, "last_longitude": 2.0}
    assert engine.has_moved(state, pos(0, activity="walking"))
    assert engine.has_moved(state, pos(0, lat=48.002))                    # ~220 m
    assert not engine.has_moved(state, pos(0, lat=48.0003))               # ~33 m: same home
    assert not engine.has_moved(state, pos(0, lat=48.002, accuracy=900))  # vague


def test_morning_words():
    paris = timezone(timedelta(hours=1))
    now = datetime(2026, 12, 11, 10, 0, tzinfo=paris)
    assert engine.morning_text("Mum", datetime(2026, 12, 11, 8, 12, tzinfo=paris), now) == \
        ("Mum's phone has moved this morning (last at 08:12)", "info")
    assert engine.morning_text("Mum", datetime(2026, 12, 10, 21, 5, tzinfo=paris), now) == \
        ("Mum's phone hasn't moved since yesterday 21:05", "warning")
    assert engine.morning_text("Mum", None, now)[1] == "warning"


@respx.mock
async def test_morning_checkin_only_for_who_asked_and_once_a_day(family):
    _mock_places()
    await engine.process_status(1, {"tracking": "active", "morning_checkin": True})
    await engine.process(1, pos(0, activity="walking"))
    await engine.process(2, pos(0, activity="walking"))   # Bob did not ask
    now = datetime.now().astimezone().replace(hour=10, minute=30)
    assert await engine.send_morning_checkins(now.replace(hour=9)) == []
    assert await engine.send_morning_checkins(now) == [1]
    assert await engine.send_morning_checkins(now.replace(hour=11)) == []
