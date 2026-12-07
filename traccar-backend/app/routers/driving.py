"""Driving reports: Traccar's trips, annotated with our driving events."""
import asyncio
import logging
from datetime import timedelta

import httpx
from fastapi import APIRouter, Depends, Query

from app import bubbles
from app.auth import require_session
from app.authz import require_visible_device
from app.config import settings
from app.database import iso, list_driving_events, utcnow
from app.engine import parse_time
from app.traccar import TraccarError, traccar

logger = logging.getLogger(__name__)
router = APIRouter()

_KMH_PER_KNOT = 1.852
# Anything shorter is a car being moved, not a drive worth reporting.
MIN_TRIP_METRES = 500


async def _fill_top_speeds(client, device_id: int, raw_trips: list[dict]) -> None:
    """Traccar's week-long trip report has no top speeds (it shows 0); ask
    for each drive's own, shorter, window. A drive whose top speed cannot be
    read keeps 0 rather than failing the report."""
    gate = asyncio.Semaphore(3)

    async def fill(trip: dict) -> None:
        start, end = parse_time(trip.get("startTime")), parse_time(trip.get("endTime"))
        if not start or not end:
            return
        async with gate:
            try:
                top = await traccar.get_max_speed(client, device_id, start, end)
            except (TraccarError, httpx.HTTPError) as exc:
                logger.info("Top speed for a trip of device %s unavailable: %r", device_id, exc)
                return
        if top:
            trip["maxSpeed"] = top

    await asyncio.gather(*(
        fill(t) for t in raw_trips
        if not t.get("maxSpeed") and (t.get("distance") or 0) >= MIN_TRIP_METRES
    ))


@router.get("/driving")
async def get_driving(
    device_id: int = Query(...),
    days: int = Query(7, ge=1, le=31),
    session: dict = Depends(require_session),
) -> dict:
    await require_visible_device(session, device_id)
    now = utcnow()
    since = now - timedelta(days=days)
    # Without Traccar's trips the week's speeding and braking counts are
    # still worth showing, so a failure degrades the report instead of
    # failing it.
    trips_error = None
    try:
        client = await traccar.admin_session()
        try:
            raw_trips = await traccar.get_trips(client, device_id, iso(since), iso(now))
            await _fill_top_speeds(client, device_id, raw_trips)
        finally:
            await client.aclose()
    except (TraccarError, httpx.HTTPError) as exc:
        logger.warning("Trip report for device %s unavailable: %r", device_id, exc)
        raw_trips = []
        trips_error = ("Traccar took too long to compute the trips"
                       if isinstance(exc, httpx.TimeoutException)
                       else "Traccar could not compute the trips right now")

    events = await list_driving_events(device_id, since)
    # P1: while someone is in a bubble, the family sees no trip or event
    # from its start (a trip's ends and events carry exact places).
    bubble = None if device_id == session["traccar_device_id"] else await bubbles.get(device_id)
    if bubble:
        start = parse_time(bubble["started_at"])
        raw_trips = [t for t in raw_trips if (parse_time(t.get("endTime")) or start) < start]
        events = [e for e in events if (parse_time(e["event_time"]) or start) < start]
    trips = []
    for t in raw_trips:
        if (t.get("distance") or 0) < MIN_TRIP_METRES:
            continue
        start, end = parse_time(t.get("startTime")), parse_time(t.get("endTime"))
        inside = [e for e in events
                  if start and end and start <= parse_time(e["event_time"]) <= end]
        trips.append({
            "start_time": t.get("startTime"),
            "end_time": t.get("endTime"),
            "distance_km": round((t.get("distance") or 0) / 1000, 2),
            "duration_min": round((t.get("duration") or 0) / 60000),
            "max_speed_kmh": round((t.get("maxSpeed") or 0) * _KMH_PER_KNOT),
            "average_speed_kmh": round((t.get("averageSpeed") or 0) * _KMH_PER_KNOT),
            "start_address": t.get("startAddress"),
            "end_address": t.get("endAddress"),
            "start_latitude": t.get("startLat"),
            "start_longitude": t.get("startLon"),
            "end_latitude": t.get("endLat"),
            "end_longitude": t.get("endLon"),
            "speeding": sum(1 for e in inside if e["kind"] == "speeding"),
            "hard_brakes": sum(1 for e in inside if e["kind"] == "hard_brake"),
            "rapid_accels": sum(1 for e in inside if e["kind"] == "rapid_accel"),
        })
    trips.sort(key=lambda t: t["start_time"] or "", reverse=True)

    return {
        "days": days,
        "speeding_limit_kmh": settings.speeding_limit_kmh,
        "trips_error": trips_error,
        # Every speeding and hard-braking event, so the app can mark them on
        # its own trip timeline.
        "events": [
            {"kind": e["kind"], "time": e["event_time"], "speed_kmh": e["speed_kmh"],
             "value": e["value"]}
            for e in events
        ],
        "totals": {
            "trips": len(trips),
            "distance_km": round(sum(t["distance_km"] for t in trips), 1),
            "duration_min": sum(t["duration_min"] for t in trips),
            "max_speed_kmh": max((t["max_speed_kmh"] for t in trips), default=0),
            "speeding": sum(1 for e in events if e["kind"] == "speeding"),
            "hard_brakes": sum(1 for e in events if e["kind"] == "hard_brake"),
            "rapid_accels": sum(1 for e in events if e["kind"] == "rapid_accel"),
        },
        "trips": trips,
    }
