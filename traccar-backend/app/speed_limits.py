"""Road speed limits (study idea D1), from OpenStreetMap through Overpass.

Speeding used to mean "over 130 km/h" everywhere, which misses 80 in a
50 zone. Now the road's own limit counts, and an unlimited Autobahn stretch
never does. What Overpass sees: a point and a radius, from the server,
with no name or device; only while someone drives faster than 30 km/h, at
most once every 30 seconds per car.

The lookup never runs inside position processing (it holds the engine's
lock): each fix starts one in the background, and the speeding check uses
the limit found for the road the car was on moments before. When nothing
is known (no answer, no maxspeed on the road), the flat limit applies.
"""
import asyncio
import logging
import re
import time

import httpx

from app.config import settings
from app.geo import haversine_m

logger = logging.getLogger(__name__)

UNLIMITED = 0  # "none": no limit (German Autobahn)
LOOKUP_MIN_KMH = 30.0
LOOKUP_EVERY_S = 30.0
KNOWN_FOR_S = 90.0     # a limit found this recently ...
KNOWN_WITHIN_M = 1500.0  # ... this close still applies
RADIUS_M = 20

# Country defaults OpenStreetMap uses in maxspeed ("DE:urban"), km/h.
_ZONES = {
    "urban": 50, "rural": 100, "motorway": UNLIMITED, "trunk": 100, "living_street": 7,
    "walk": 7, "zone30": 30, "zone20": 20, "bicycle_road": 30,
}
_COUNTRY_RURAL = {"FR": 80, "DK": 80, "NL": 80, "BE": 90, "AT": 100, "CH": 80, "IT": 90, "ES": 90,
                  "SE": 70, "NO": 80, "PL": 90, "LU": 90, "CZ": 90, "GB": 96}
_COUNTRY_MOTORWAY = {"FR": 130, "DK": 130, "NL": 100, "BE": 120, "AT": 130, "CH": 120, "IT": 130,
                     "ES": 120, "SE": 110, "NO": 110, "PL": 140, "LU": 130, "CZ": 130, "GB": 112}


def parse_maxspeed(value: str | None) -> int | None:
    """km/h from an OpenStreetMap maxspeed tag; UNLIMITED for "none"; None when unknown."""
    if not value:
        return None
    value = value.strip()
    if value == "none":
        return UNLIMITED
    number = re.fullmatch(r"(\d+)\s*(mph|km/h|kmh)?", value)
    if number:
        kmh = int(number.group(1))
        return round(kmh * 1.609) if number.group(2) == "mph" else kmh
    zone = re.fullmatch(r"([A-Z]{2}):([a-z_0-9]+)", value)
    if zone:
        country, kind = zone.groups()
        if kind == "rural" and country in _COUNTRY_RURAL:
            return _COUNTRY_RURAL[country]
        if kind == "motorway" and country in _COUNTRY_MOTORWAY:
            return _COUNTRY_MOTORWAY[country]
        return _ZONES.get(kind)
    return None  # "signals", "variable", "walk" in other forms: not known


def is_speeding(speed_kmh: float, limit_kmh: int) -> bool:
    """Over the limit by more than 10 km/h or 10 %, whichever is more: a GPS
    speed and a car's speedometer differ by that much."""
    if limit_kmh == UNLIMITED:
        return False
    return speed_kmh > limit_kmh + max(10.0, limit_kmh * 0.1)


# device id -> (limit, latitude, longitude, monotonic time found)
_known: dict[int, tuple[int, float, float, float]] = {}
_asked_at: dict[int, float] = {}
_pending: set[asyncio.Task] = set()


def current_limit(device_id: int, lat: float, lon: float, now: float | None = None) -> int | None:
    """The limit found for this car's road moments ago, if still near."""
    found = _known.get(device_id)
    now = time.monotonic() if now is None else now
    if found is None or now - found[3] > KNOWN_FOR_S:
        return None
    if haversine_m(lat, lon, found[1], found[2]) > KNOWN_WITHIN_M:
        return None
    return found[0]


def look_up_soon(device_id: int, lat: float, lon: float, speed_kmh: float) -> None:
    """Starts a background lookup when the car is moving and none is recent."""
    if not settings.overpass_url or speed_kmh < LOOKUP_MIN_KMH:
        return
    now = time.monotonic()
    if now - _asked_at.get(device_id, -LOOKUP_EVERY_S) < LOOKUP_EVERY_S:
        return
    _asked_at[device_id] = now
    task = asyncio.create_task(_look_up(device_id, lat, lon))
    _pending.add(task)
    task.add_done_callback(_pending.discard)


async def _look_up(device_id: int, lat: float, lon: float) -> None:
    limit = await fetch_limit(lat, lon)
    if limit is not None:
        _known[device_id] = (limit, lat, lon, time.monotonic())


async def fetch_limit(lat: float, lon: float) -> int | None:
    query = (f"[out:json][timeout:5];way(around:{RADIUS_M},{lat:.5f},{lon:.5f})"
             f"[highway][maxspeed];out tags 3;")
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            resp = await client.post(settings.overpass_url, data={"data": query},
                                     headers={"User-Agent": "MyLife360 family server"})
        resp.raise_for_status()
        ways = resp.json().get("elements") or []
    except (httpx.HTTPError, ValueError) as exc:
        logger.info("Road speed limit unavailable: %r", exc)
        return None
    # Two roads close by (a slip road beside a motorway): the higher limit,
    # so nobody is told off for the other road's.
    limits = [parse_maxspeed((w.get("tags") or {}).get("maxspeed")) for w in ways]
    limits = [l for l in limits if l is not None]
    if not limits:
        return None
    return UNLIMITED if UNLIMITED in limits else max(limits)


def clear() -> None:
    _known.clear()
    _asked_at.clear()
