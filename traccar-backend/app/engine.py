"""Server-side detection: the backend decides, whether or not an app is open.

Every new position passes through ``process`` once, whichever road it took:
posted by the app to /positions, or (for older apps) seen on Traccar's
WebSocket. The fix time is the de-duplication key.
"""
import asyncio
import logging
from datetime import datetime, timedelta, timezone

from app import airports, bubbles, speed_limits
from app import alerts as alerts_mod
from app.alerts import SEVERITY_CRITICAL, SEVERITY_INFO, SEVERITY_WARNING, display_name
from app.broadcast import bus
from app.config import settings
from app.database import (
    list_open_meetups,
    set_meetup_arrived,
    dump_status,
    get_device_state,
    get_presence,
    get_session_by_device_id,
    insert_drive,
    insert_driving_event,
    list_device_states,
    list_drives,
    list_driving_events,
    iso,
    last_driving_event,
    load_status,
    save_device_state,
    set_presence,
    utcnow,
)
from app.geo import haversine_m
from app.places import places_for_device

logger = logging.getLogger(__name__)

# A position older than this updates state silently: an arrival an hour
# late, replayed from an offline buffer, is history rather than news.
LATE_AFTER = timedelta(minutes=30)
# Inside only on a fix precise enough to believe; outside only once clearly
# beyond the edge, so a place's boundary does not flap.
ENTER_MAX_ACCURACY_M = 250.0
EXIT_MARGIN_M = 50.0
PLACE_DEDUPE_MINUTES = 10
SOS_DEDUPE_MINUTES = 2
# Above any car (the autobahn has no limit in places; cars top out near 250)
# and any high-speed train (320), below any cruising aircraft.
TAKEOFF_KMH = 350.0
LANDED_KMH = 50.0
FLIGHT_CONFIRMATIONS = 2
HARD_BRAKE_MIN_KMH = 30.0
HARD_BRAKE_MPS2 = 3.5
HARD_BRAKE_MAX_GAP_S = 10.0
# D2: about 12 km/h faster within a second, or the same pace over a few.
RAPID_ACCEL_MPS2 = 3.3
RAPID_ACCEL_MIN_KMH = 20.0

# D3: a drive starts at 24 km/h and ends after 6 minutes below 16 km/h (or
# without news). Shorter than 3 minutes or 300 m, it was moving the car.
DRIVE_START_KMH = 24.0
DRIVE_SLOW_KMH = 16.0
DRIVE_END_AFTER = timedelta(minutes=6)
DRIVE_MIN_TIME = timedelta(minutes=3)
DRIVE_MIN_M = 300.0
# Points further apart than this are not added up: the line between them
# is a guess (a tunnel, a phone without data).
DRIVE_MAX_GAP = timedelta(minutes=5)
SPEEDING_MAX_GAP_S = 60.0
SPEEDING_REPEAT = timedelta(minutes=5)

ALARM_KINDS = {"sos": "sos", "panic": "sos", "crash": "crash", "accident": "crash"}

_lock = asyncio.Lock()


def parse_time(value) -> datetime | None:
    if value is None:
        return None
    if isinstance(value, datetime):
        return value if value.tzinfo else value.replace(tzinfo=timezone.utc)
    try:
        dt = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def live_message(device_id: int, pos: dict) -> dict:
    return {
        "type": "position",
        "device_id": device_id,
        "latitude": pos["latitude"],
        "longitude": pos["longitude"],
        "speed_kmh": round(pos.get("speed_kmh") or 0.0, 2),
        "course": pos.get("course"),
        "altitude": pos.get("altitude"),
        "accuracy": pos.get("accuracy"),
        "address": pos.get("address"),
        "battery_level": pos.get("battery"),
        "is_charging": bool(pos.get("charging")),
        "alarm": pos.get("alarm"),
        "activity": pos.get("activity"),
        "fix_time": iso(pos["fix_time"]),
    }


# A vague fix far from the last one, sooner than anyone could travel there, is
# the phone guessing from a distant mobile mast (R7). It stays in the history,
# but moves nobody on the map and raises no arrival or departure. A plane
# reports its own speed, and after a long gap any distance is possible.
JUMP_MAX_KMH = 300.0
JUMP_MIN_ACCURACY_M = 100.0
JUMP_WITHIN = timedelta(minutes=10)


def is_implausible_jump(state: dict, pos: dict) -> bool:
    if pos.get("alarm"):
        return False  # An SOS is never held back.
    if (pos.get("accuracy") or 0.0) <= JUMP_MIN_ACCURACY_M:
        return False
    if (pos.get("speed_kmh") or 0.0) >= JUMP_MAX_KMH:
        return False
    last = parse_time(state.get("last_fix_time"))
    if last is None or state.get("last_latitude") is None:
        return False
    gap_s = (pos["fix_time"] - last).total_seconds()
    if gap_s <= 0 or gap_s > JUMP_WITHIN.total_seconds():
        return False
    km = haversine_m(state["last_latitude"], state["last_longitude"],
                     pos["latitude"], pos["longitude"]) / 1000
    return km / (gap_s / 3600) > JUMP_MAX_KMH


def _default_state(device_id: int) -> dict:
    return {
        "device_id": device_id,
        "last_fix_time": None,
        "last_latitude": None,
        "last_longitude": None,
        "last_speed_kmh": None,
        "last_battery": None,
        "last_charging": None,
        "low_battery_armed": 1,
        "flight_state": "ground",
        "flight_count": 0,
        "sharing": "active",
        "status_json": None,
        "status_at": None,
        "last_mock": 0,
        "last_seen_at": None,
        "silence_alerted": 0,
        "drive_started_at": None,
        "drive_distance_m": None,
        "drive_max_kmh": None,
        "drive_last_fast_at": None,
        "moved_at": None,
    }


async def process(device_id: int, pos: dict, *, skip_alarm: bool = False,
                  publish: bool = True) -> bool:
    """Run one position through detection. False if it was already seen.

    ``pos`` holds fix_time (datetime), latitude, longitude, speed_kmh and
    optionally course, altitude, accuracy, battery, charging, alarm, address.

    Only a position newer than the last one counts as live: an older one is
    history uploaded late (a trip saved while offline) and must not move
    anyone on the map. ``publish=False`` also keeps a newer one off the map,
    for all but the last of a batch.
    """
    async with _lock:
        state = await get_device_state(device_id) or _default_state(device_id)
        fix_time = pos["fix_time"]
        last = parse_time(state["last_fix_time"])
        if last is not None and fix_time <= last:
            return False
        if is_implausible_jump(state, pos):
            logger.info("Device %s: ignoring a vague fix far from the last one", device_id)
            return False

        bubble = await bubbles.get(device_id)
        if publish:
            live = live_message(device_id, pos)
            if bubble:
                await bus.publish_update(bubbles.blur_entry(live), device_id, own=live)
            else:
                await bus.publish_update(live, device_id)

        late = utcnow() - fix_time > LATE_AFTER
        name = await display_name(device_id)

        alarm = ALARM_KINDS.get(str(pos.get("alarm") or "").lower())
        if alarm and not skip_alarm:
            await raise_emergency(device_id, alarm, pos, name)

        # In a bubble (P1), arriving somewhere is recorded but not told.
        await _places(device_id, pos, name, late or bubble is not None)
        if not late and not bubble:
            await check_meetups(device_id, pos)
            await _battery(device_id, pos, state, name)
            await _flight(pos, state, name, device_id)
        await _driving(device_id, pos, state)
        await _drive(device_id, pos, state)
        if has_moved(state, pos):
            state["moved_at"] = iso(fix_time)

        back_from_silence = state["sharing"] == "no_signal"
        state.update({
            "last_fix_time": iso(fix_time),
            "last_latitude": pos["latitude"],
            "last_longitude": pos["longitude"],
            "last_speed_kmh": pos.get("speed_kmh") or 0.0,
            "last_battery": pos.get("battery"),
            "last_charging": int(bool(pos.get("charging"))),
            "last_mock": int(bool(pos.get("mock"))),
            "last_seen_at": iso(utcnow()),
        })
        family_was_told = bool(state.get("silence_alerted"))
        if back_from_silence:
            state.update(sharing="active", silence_alerted=0)
        await save_device_state(state)
    if back_from_silence:
        await _announce_sharing(device_id, "active", state, previous="no_signal", alert=family_was_told)
    return True


async def raise_emergency(device_id: int, kind: str, pos: dict, name: str | None = None,
                          dedupe: bool = True, *, silent: bool = False,
                          request_id: str | None = None) -> dict | None:
    name = name or await display_name(device_id)
    # S3: help needs the exact place; the bubble bursts.
    if await bubbles.end(device_id):
        await announce_bubble(device_id, None)
    severity = SEVERITY_CRITICAL
    if kind == "crash":
        title, body = f"Possible crash — {name}", f"{name} did not answer the crash check."
    elif kind == "crash_help":
        kind = "crash"
        title, body = f"Crash — {name}", f"{name} has been in a crash and asked for help."
    elif kind == "crash_ok":
        # S5: told, not alarmed.
        severity = SEVERITY_WARNING
        title, body = f"{name} had a crash but is OK", f"{name} said they are OK. You may want to call."
    else:
        title, body = f"SOS — {name}", f"{name} needs help."
    if silent:
        # S7: whoever is with them must not hear a phone ring back.
        body += " They may not be able to talk: send a message rather than calling."
    return await alerts_mod.raise_alert(
        kind, severity, device_id, title, body,
        latitude=pos.get("latitude"), longitude=pos.get("longitude"),
        dedupe_minutes=SOS_DEDUPE_MINUTES if dedupe else None,
        request_id=request_id,
    )


async def _places(device_id: int, pos: dict, name: str, late: bool) -> None:
    session = await get_session_by_device_id(device_id)
    if session is None:
        return
    presence = await get_presence(device_id)
    accuracy = pos.get("accuracy") or 0.0
    for place in await places_for_device(session["device_unique_id"]):
        if place.area is None:
            continue
        outside_by = place.area.distance_outside_m(pos["latitude"], pos["longitude"])
        if outside_by <= 0 and accuracy <= ENTER_MAX_ACCURACY_M:
            inside = True
        elif outside_by > max(EXIT_MARGIN_M, accuracy):
            inside = False
        else:
            continue  # ambiguous: keep whatever we believed before

        previous = presence.get(place.id)
        if previous is not None and bool(previous["inside"]) == inside:
            continue
        await set_presence(device_id, place.id, inside, iso(pos["fix_time"]))
        if previous is None or late:
            continue  # first sighting, or history: record without alerting

        kind = "arrival" if inside else "departure"
        title = f"{name} arrived at {place.name}" if inside else f"{name} left {place.name}"
        await alerts_mod.raise_alert(
            kind, SEVERITY_INFO, device_id, title,
            "Arrived" if inside else "Left",
            latitude=pos["latitude"], longitude=pos["longitude"],
            place_id=place.id, place_name=place.name, group_id=place.group_id,
            dedupe_minutes=PLACE_DEDUPE_MINUTES,
        )


# P5: within this of the meeting point counts as arrived, from this long
# before the time (passing by in the morning is not arriving for dinner).
MEETUP_ARRIVED_M = 150.0
MEETUP_COUNTS_BEFORE = timedelta(hours=2)
MEETUP_SHOWN_AFTER = timedelta(hours=3)


async def check_meetups(device_id: int, pos: dict, now: datetime | None = None) -> list[int]:
    """Marks [device_id] arrived at its meet-ups it has reached; their ids."""
    if (pos.get("accuracy") or 0.0) > ENTER_MAX_ACCURACY_M:
        return []
    now = now or utcnow()
    reached = []
    for meetup in await list_open_meetups(now - MEETUP_SHOWN_AFTER):
        if device_id not in meetup["device_ids"] and device_id != meetup["creator_id"]:
            continue
        if device_id in meetup["arrived_ids"]:
            continue
        if now < parse_time(meetup["meet_at"]) - MEETUP_COUNTS_BEFORE:
            continue
        if haversine_m(pos["latitude"], pos["longitude"],
                       meetup["latitude"], meetup["longitude"]) > MEETUP_ARRIVED_M:
            continue
        await set_meetup_arrived(meetup["id"], [*meetup["arrived_ids"], device_id])
        await bus.publish_to({"type": "meetups_changed", "id": meetup["id"]},
                             {meetup["creator_id"], *meetup["device_ids"]})
        reached.append(meetup["id"])
    return reached


async def current_place_name(device_id: int) -> str | None:
    """Name of a place the device is inside, if any."""
    session = await get_session_by_device_id(device_id)
    if session is None:
        return None
    presence = await get_presence(device_id)
    for place in await places_for_device(session["device_unique_id"]):
        row = presence.get(place.id)
        if row and row["inside"]:
            return place.name
    return None


async def _battery(device_id: int, pos: dict, state: dict, name: str) -> None:
    level = pos.get("battery")
    if level is None:
        return
    limit = settings.low_battery_percent
    charging = bool(pos.get("charging"))
    if charging or level >= limit + 10:
        state["low_battery_armed"] = 1
    elif level <= limit and state["low_battery_armed"]:
        state["low_battery_armed"] = 0
        await alerts_mod.raise_alert(
            "low_battery", SEVERITY_WARNING, device_id,
            f"{name}'s battery is low", f"{round(level)}% left",
            latitude=pos["latitude"], longitude=pos["longitude"],
        )


def shares_flights(state: dict) -> bool:
    """P8: each person decides whether the family hears about their flights."""
    return load_status(state.get("status_json")).get("share_flights") is not False


async def _flight(pos: dict, state: dict, name: str, device_id: int) -> None:
    speed = pos.get("speed_kmh") or 0.0
    if state["flight_state"] == "ground":
        state["flight_count"] = state["flight_count"] + 1 if speed >= TAKEOFF_KMH else 0
        if state["flight_count"] >= FLIGHT_CONFIRMATIONS:
            state.update(flight_state="air", flight_count=0)
            if not shares_flights(state):
                return
            # The fix before this one is nearer the runway than this one.
            lat = state["last_latitude"] if state.get("last_latitude") is not None else pos["latitude"]
            lon = state["last_longitude"] if state.get("last_longitude") is not None else pos["longitude"]
            airport = airports.nearest(lat, lon, airports.TAKEOFF_WITHIN_KM)
            await alerts_mod.raise_alert(
                "flight", SEVERITY_INFO, device_id,
                f"{name} took off from {airport.label}" if airport else f"{name} took off",
                "Flight detected",
                latitude=pos["latitude"], longitude=pos["longitude"],
            )
    else:
        state["flight_count"] = state["flight_count"] + 1 if speed < LANDED_KMH else 0
        if state["flight_count"] >= FLIGHT_CONFIRMATIONS:
            state.update(flight_state="ground", flight_count=0)
            if not shares_flights(state):
                return
            airport = airports.nearest(pos["latitude"], pos["longitude"], airports.LANDING_WITHIN_KM)
            await alerts_mod.raise_alert(
                "flight", SEVERITY_INFO, device_id,
                f"{name} landed at {airport.label}" if airport else f"{name} landed",
                f"In {airport.city}" if airport and airport.city else "Back on the ground",
                latitude=pos["latitude"], longitude=pos["longitude"],
            )


async def _driving(device_id: int, pos: dict, state: dict) -> None:
    # D1: the road's limit, known for the next fixes (in the background).
    road = speed_limits.current_limit(device_id, pos["latitude"], pos["longitude"])
    speed_limits.look_up_soon(device_id, pos["latitude"], pos["longitude"], pos.get("speed_kmh") or 0.0)
    prev_speed = state["last_speed_kmh"]
    prev_time = parse_time(state["last_fix_time"])
    if prev_speed is None or prev_time is None:
        return
    gap = (pos["fix_time"] - prev_time).total_seconds()
    if gap <= 0:
        return
    speed = pos.get("speed_kmh") or 0.0
    common = {
        "device_id": device_id,
        "event_time": iso(pos["fix_time"]),
        "speed_kmh": speed,
        "latitude": pos["latitude"],
        "longitude": pos["longitude"],
    }

    # D1: the road's own limit when known, else the flat one.
    if road is not None:
        over = speed_limits.is_speeding(speed, road) and speed_limits.is_speeding(prev_speed, road)
    else:
        limit = settings.speeding_limit_kmh
        over = speed > limit and prev_speed > limit
    if over and gap <= SPEEDING_MAX_GAP_S:
        last = await last_driving_event(device_id, "speeding")
        last_time = parse_time(last["event_time"]) if last else None
        if last_time is None or pos["fix_time"] - last_time > SPEEDING_REPEAT:
            await insert_driving_event({**common, "kind": "speeding", "value": max(speed, prev_speed)})

    if prev_speed >= HARD_BRAKE_MIN_KMH and gap <= HARD_BRAKE_MAX_GAP_S:
        decel = (prev_speed - speed) / 3.6 / gap
        if decel >= HARD_BRAKE_MPS2:
            await insert_driving_event({**common, "kind": "hard_brake", "value": round(decel, 2)})

    if speed >= RAPID_ACCEL_MIN_KMH and gap <= HARD_BRAKE_MAX_GAP_S:
        accel = (speed - prev_speed) / 3.6 / gap
        if accel >= RAPID_ACCEL_MPS2:
            await insert_driving_event({**common, "kind": "rapid_accel", "value": round(accel, 2)})


async def _drive(device_id: int, pos: dict, state: dict) -> None:
    """Follows one drive from start to end (D3); called before ``state`` moves on."""
    fix_time = pos["fix_time"]
    speed = pos.get("speed_kmh") or 0.0
    if state.get("drive_started_at"):
        last_fast = parse_time(state["drive_last_fast_at"])
        if fix_time - last_fast >= DRIVE_END_AFTER:
            await _finish_drive(device_id, state)
        else:
            prev_time = parse_time(state["last_fix_time"])
            if prev_time and fix_time - prev_time <= DRIVE_MAX_GAP and state.get("last_latitude") is not None:
                state["drive_distance_m"] = (state["drive_distance_m"] or 0.0) + haversine_m(
                    state["last_latitude"], state["last_longitude"], pos["latitude"], pos["longitude"])
            state["drive_max_kmh"] = max(state["drive_max_kmh"] or 0.0, speed)
            if speed >= DRIVE_SLOW_KMH:
                state["drive_last_fast_at"] = iso(fix_time)
            return
    if speed >= DRIVE_START_KMH:
        state.update({"drive_started_at": iso(fix_time), "drive_distance_m": 0.0,
                      "drive_max_kmh": speed, "drive_last_fast_at": iso(fix_time)})


async def _finish_drive(device_id: int, state: dict, now: datetime | None = None) -> dict | None:
    """Ends the drive in ``state``; keeps it, and tells the circle, if it was one."""
    started = parse_time(state["drive_started_at"])
    ended = parse_time(state["drive_last_fast_at"])
    distance = state.get("drive_distance_m") or 0.0
    top = state.get("drive_max_kmh") or 0.0
    state.update({"drive_started_at": None, "drive_distance_m": None,
                  "drive_max_kmh": None, "drive_last_fast_at": None})
    if not started or not ended or ended - started < DRIVE_MIN_TIME or distance < DRIVE_MIN_M:
        return None
    events = [e for e in await list_driving_events(device_id, started)
              if parse_time(e["event_time"]) <= ended]
    drive = {
        "device_id": device_id, "started_at": iso(started), "ended_at": iso(ended),
        "distance_m": round(distance), "max_kmh": round(top),
        "hard_brakes": sum(1 for e in events if e["kind"] == "hard_brake"),
        "rapid_accels": sum(1 for e in events if e["kind"] == "rapid_accel"),
        "speeding": sum(1 for e in events if e["kind"] == "speeding"),
    }
    await insert_drive(drive)
    if (now or utcnow()) - ended <= LATE_AFTER:  # An old drive is history, not news.
        name = await display_name(device_id)
        minutes = round((ended - started).total_seconds() / 60)
        await alerts_mod.raise_alert(
            "drive", SEVERITY_INFO, device_id, f"{name} finished a drive",
            drive_summary(drive["distance_m"], minutes, drive["max_kmh"],
                          drive["hard_brakes"], drive["rapid_accels"], drive["speeding"]),
            latitude=state.get("last_latitude"), longitude=state.get("last_longitude"),
        )
    return drive


def _km(metres: float) -> str:
    km = round(metres / 1000, 1)
    return f"{km:.1f} km" if km < 10 else f"{round(km)} km"


def _count(n: int, one: str, many: str) -> str:
    return f"1 {one}" if n == 1 else f"{n} {many}"


def drive_summary(distance_m: float, minutes: int, max_kmh: float,
                  hard_brakes: int, rapid_accels: int, speeding: int) -> str:
    """"23 km in 25 min · top speed 128 km/h · 1 hard brake", in plain words (A3)."""
    parts = [f"{_km(distance_m)} in {minutes} min", f"top speed {round(max_kmh)} km/h"]
    events = [text for n, text in (
        (hard_brakes, _count(hard_brakes, "hard brake", "hard brakes")),
        (rapid_accels, _count(rapid_accels, "sudden acceleration", "sudden accelerations")),
        (speeding, _count(speeding, "time over the speed limit", "times over the speed limit")),
    ) if n]
    parts.append(", ".join(events) if events else "a smooth drive")
    return " · ".join(parts)


async def finish_stale_drives(now: datetime | None = None) -> None:
    """A phone parked and silent still ends its drive, 6 minutes on (D3)."""
    now = now or utcnow()
    for device_id, state in (await list_device_states()).items():
        last_fast = parse_time(state.get("drive_last_fast_at"))
        if not state.get("drive_started_at") or last_fast is None or now - last_fast < DRIVE_END_AFTER:
            continue
        async with _lock:
            fresh = await get_device_state(device_id)
            if not fresh or fresh.get("drive_started_at") != state["drive_started_at"]:
                continue  # A position ended it meanwhile.
            await _finish_drive(device_id, fresh, now)
            await save_device_state(fresh)


# A7: someone who asked for it (often an older relative living alone) lets
# the family know each morning whether their phone has moved since waking.
MOVED_M = 75.0
MOVING_ACTIVITIES = {"walking", "running", "on_bicycle", "in_vehicle"}
MORNING_CHECK_HOUR = 10
MORNING_FROM_HOUR = 5


def has_moved(state: dict, pos: dict) -> bool:
    """Walking about, or a precise fix clearly away from the last one."""
    if pos.get("activity") in MOVING_ACTIVITIES:
        return True
    if (pos.get("speed_kmh") or 0.0) >= 5:
        return True
    if state.get("last_latitude") is None or (pos.get("accuracy") or 0.0) > 100:
        return False
    return haversine_m(state["last_latitude"], state["last_longitude"],
                       pos["latitude"], pos["longitude"]) > MOVED_M


def morning_text(name: str, moved_at: datetime | None, now_local: datetime) -> tuple[str, str]:
    """(title, severity) for the morning check-in."""
    morning = now_local.replace(hour=MORNING_FROM_HOUR, minute=0, second=0, microsecond=0)
    if moved_at is not None:
        local = moved_at.astimezone(now_local.tzinfo)
        if local >= morning:
            return f"{name}'s phone has moved this morning (last at {local:%H:%M})", SEVERITY_INFO
        day = "yesterday " if local.date() == (now_local - timedelta(days=1)).date() else f"{local:%a %d %b} "
        return f"{name}'s phone hasn't moved since {day}{local:%H:%M}", SEVERITY_WARNING
    return f"{name}'s phone hasn't moved yet today", SEVERITY_WARNING


async def send_morning_checkins(now_local: datetime | None = None) -> list[int]:
    now_local = now_local or datetime.now().astimezone()
    if now_local.hour < MORNING_CHECK_HOUR:
        return []
    today = now_local.replace(hour=0, minute=0, second=0, microsecond=0).astimezone(timezone.utc)
    sent = []
    for device_id, state in (await list_device_states()).items():
        if load_status(state.get("status_json")).get("morning_checkin") is not True:
            continue
        if await alerts_mod.recent_alert_exists(device_id, "morning", None, today):
            continue
        if await get_session_by_device_id(device_id) is None:
            continue
        name = await display_name(device_id)
        title, severity = morning_text(name, parse_time(state.get("moved_at")), now_local)
        await alerts_mod.raise_alert(
            "morning", severity, device_id, title,
            "" if severity == SEVERITY_INFO else "You may want to call to check all is well.",
            latitude=state.get("last_latitude"), longitude=state.get("last_longitude"),
        )
        sent.append(device_id)
    return sent


# D4: on Sunday evening, each driver's week, to those who follow drives.
WEEKLY_SUMMARY_HOUR = 18


async def send_weekly_driving(now_local: datetime | None = None) -> list[int]:
    """The week's driving per person, once a week; returns who got one."""
    now_local = now_local or datetime.now().astimezone()
    if now_local.weekday() != 6 or now_local.hour < WEEKLY_SUMMARY_HOUR:
        return []
    now = now_local.astimezone(timezone.utc)
    by_device: dict[int, list[dict]] = {}
    for drive in await list_drives(now - timedelta(days=7)):
        by_device.setdefault(drive["device_id"], []).append(drive)
    sent = []
    for device_id, drives in by_device.items():
        if await alerts_mod.recent_alert_exists(device_id, "drive_week", None, now - timedelta(days=6)):
            continue
        name = await display_name(device_id)
        await alerts_mod.raise_alert(
            "drive_week", SEVERITY_INFO, device_id, f"{name}'s driving this week",
            week_summary(drives),
        )
        sent.append(device_id)
    return sent


def week_summary(drives: list[dict]) -> str:
    parts = [
        _count(len(drives), "drive", "drives"),
        _km(sum(d["distance_m"] for d in drives)),
        f"top speed {round(max(d['max_kmh'] for d in drives))} km/h",
    ]
    brakes = sum(d["hard_brakes"] for d in drives)
    accels = sum(d["rapid_accels"] for d in drives)
    speeding = sum(d["speeding"] for d in drives)
    events = [text for n, text in (
        (brakes, _count(brakes, "hard brake", "hard brakes")),
        (accels, _count(accels, "sudden acceleration", "sudden accelerations")),
        (speeding, _count(speeding, "time over the speed limit", "times over the speed limit")),
    ) if n]
    parts.append(", ".join(events) if events else "no hard braking or speeding")
    return " · ".join(parts)


def sharing_from_status(status: dict) -> str:
    if str(status.get("tracking", "active")) == "paused":
        return "paused"
    if status.get("location_permission") == "denied":
        return "no_permission"
    if status.get("location_enabled") is False:
        return "location_off"
    return "active"


# Settings that keep a phone sharing but make its dot late or vague, most
# harmful first: the app shows the first one and how to fix it. Phones before
# app 1.2.5 do not send the first three; a missing key is no problem.
ISSUE_ORDER = (
    ("power_save", lambda s: s.get("power_save") is True),
    ("background_restricted", lambda s: s.get("background_restricted") is True),
    ("approximate_location", lambda s: s.get("precise_location") is False),
    ("while_app_open", lambda s: s.get("location_permission") == "while_in_use"),
    ("battery_optimized", lambda s: s.get("battery_optimized") is True),
)


def device_issues(status: dict) -> list[str]:
    """What is wrong with a sharing phone's settings, most harmful first."""
    return [name for name, applies in ISSUE_ORDER if applies(status)]


_SHARING_ALERTS = {
    "paused": ("paused location sharing", SEVERITY_WARNING),
    "location_off": ("turned location off", SEVERITY_WARNING),
    "no_permission": ("stopped sharing location (permission removed)", SEVERITY_WARNING),
    "active": ("is sharing location again", SEVERITY_INFO),
}


async def process_status(device_id: int, status: dict) -> str:
    """Record what a phone says about itself; alert when sharing changes."""
    async with _lock:
        state = await get_device_state(device_id) or _default_state(device_id)
        before = state["sharing"]
        after = sharing_from_status(status)
        state["status_json"] = dump_status({**load_status(state["status_json"]), **status})
        state["status_at"] = iso(utcnow())
        state["last_seen_at"] = state["status_at"]
        # Back after a silence nobody was told about: nothing to announce.
        quiet = before == "no_signal" and after == "active" and not state.get("silence_alerted")
        state.update(sharing=after, silence_alerted=0)
        await save_device_state(state)
    if after != before:
        await _announce_sharing(device_id, after, state, status.get("app_version"), previous=before,
                                alert=not quiet)
    else:
        await bus.publish_update(_member_status(device_id, after, state, status.get("app_version"),
                                                await _bubble_until(device_id)), device_id)
    return after


async def announce_bubble(device_id: int, until: str | None) -> None:
    """Tells the circle (and the phone itself) that a bubble started or ended."""
    state = await get_device_state(device_id) or _default_state(device_id)
    await bus.publish_update(_member_status(device_id, state["sharing"], state, bubble_until=until), device_id)


def _member_status(device_id: int, sharing: str, state: dict, app_version: str | None = None,
                   bubble_until: str | None = None) -> dict:
    saved = load_status(state.get("status_json"))
    return {"type": "member_status", "device_id": device_id, "sharing": sharing,
            "app_version": app_version or saved.get("app_version"),
            "issues": device_issues(saved), "bubble_until": bubble_until}


async def _bubble_until(device_id: int) -> str | None:
    bubble = await bubbles.get(device_id)
    return bubble["until"] if bubble else None


async def _announce_sharing(device_id: int, sharing: str, state: dict,
                            app_version: str | None = None, previous: str | None = None,
                            alert: bool = True) -> None:
    await bus.publish_update(_member_status(device_id, sharing, state, app_version,
                                            await _bubble_until(device_id)), device_id)
    if not alert:
        return
    name = await display_name(device_id)
    text, severity = _SHARING_ALERTS[sharing]
    if sharing == "active" and previous == "no_signal":
        text = "is back online"
    await alerts_mod.raise_alert(
        f"sharing_{sharing}", severity, device_id, f"{name} {text}", "",
        latitude=state.get("last_latitude"), longitude=state.get("last_longitude"),
    )


# A phone that stops reporting while supposedly sharing: switched off,
# out of battery, killed, or out of coverage (finding L-05). Phones report
# at least every few minutes and send their status every half hour, but an
# idle phone can sleep for over an hour. So the person's page says it after
# an hour, and the family is alerted only after two.
NO_SIGNAL_AFTER = timedelta(minutes=60)
SILENCE_ALERT_AFTER = timedelta(hours=2)
# Last seen at an airport or in the air, the phone is most likely in flight
# mode. Of 33 such alerts in Nov-Dec 2026, 18 were flights, all last seen
# within 5 km of an airport; the longest silence was under four hours.
FLIGHT_SILENCE_ALERT_AFTER = timedelta(hours=12)
AT_AIRPORT_KM = 5.0


async def _silence_alert_after(device_id: int, state: dict) -> timedelta:
    """How long this phone may be silent before the family is alerted."""
    if state["flight_state"] == "air":
        return FLIGHT_SILENCE_ALERT_AFTER
    lat, lon = state.get("last_latitude"), state.get("last_longitude")
    if lat is None or lon is None or airports.nearest(lat, lon, AT_AIRPORT_KM) is None:
        return SILENCE_ALERT_AFTER
    # Someone who lives or works beside an airport is at a place, not flying.
    if any(row["inside"] for row in (await get_presence(device_id)).values()):
        return SILENCE_ALERT_AFTER
    return FLIGHT_SILENCE_ALERT_AFTER


async def check_silent_devices(now: datetime | None = None) -> list[int]:
    """Mark phones not heard from for an hour, alert the family later on.

    Returns the ids of the devices newly marked.
    """
    now = now or utcnow()
    flagged: list[int] = []
    for device_id in await list_device_states():
        if await get_session_by_device_id(device_id) is None:
            continue
        async with _lock:
            state = await get_device_state(device_id)
            if state is None or state["sharing"] not in ("active", "no_signal"):
                continue
            seen = parse_time(state.get("last_seen_at") or state.get("status_at") or state.get("last_fix_time"))
            if seen is None or now - seen < NO_SIGNAL_AFTER:
                continue
            newly = state["sharing"] == "active"
            limit = await _silence_alert_after(device_id, state)
            alert = not state["silence_alerted"] and now - seen >= limit
            if not newly and not alert:
                continue
            state["sharing"] = "no_signal"
            if alert:
                state["silence_alerted"] = 1
            await save_device_state(state)
        if newly:
            flagged.append(device_id)
            await _announce_sharing(device_id, "no_signal", state, alert=False)
        if alert:
            hours = int(limit.total_seconds() // 3600)
            await alerts_mod.raise_alert(
                "sharing_no_signal", SEVERITY_WARNING, device_id,
                f"{await display_name(device_id)} has not been heard from for {hours} hours", "",
                latitude=state.get("last_latitude"), longitude=state.get("last_longitude"),
            )
    return flagged


# A flight is found in positions sent after landing, when the phone gets data
# back. Recent enough to be news, it becomes one alert (finding L-06).
FLIGHT_SUMMARY_WITHIN = timedelta(hours=12)


async def summarise_backlog(device_id: int, backlog: list[dict]) -> None:
    fast = [p for p in backlog if (p.get("speed_kmh") or 0.0) >= TAKEOFF_KMH]
    if len(fast) < FLIGHT_CONFIRMATIONS:
        return
    if utcnow() - max(p["fix_time"] for p in fast) > FLIGHT_SUMMARY_WITHIN:
        return
    name = await display_name(device_id)
    place = await current_place_name(device_id)
    state = await get_device_state(device_id) or {}
    if not shares_flights(state):
        return
    # Where the phone is now (sent first, ahead of the backlog), else the last saved fix.
    lat = state.get("last_latitude", backlog[-1]["latitude"])
    lon = state.get("last_longitude", backlog[-1]["longitude"])
    airport = airports.nearest(lat, lon, airports.LANDING_WITHIN_KM) if lat is not None else None
    await alerts_mod.raise_alert(
        "flight", SEVERITY_INFO, device_id,
        f"{name} landed at {airport.label}" if airport else f"{name} landed",
        f"Now at {place}" if place else "Flight found once the phone was back online",
        latitude=state.get("last_latitude"), longitude=state.get("last_longitude"),
        dedupe_minutes=int(FLIGHT_SUMMARY_WITHIN.total_seconds() // 60),
    )
