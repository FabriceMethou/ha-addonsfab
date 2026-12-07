"""Bubbles (study ideas P1, S3): for a while, the family sees only a rough area.

Someone in a bubble still shares: their circle sees a point on a grid of
about 2 km, with no speed, heading, address or activity, and none of their
place arrivals, meet-up arrivals or trips from the bubble's start. Their own
phone keeps seeing the exact position. An SOS or a crash bursts the bubble
at once (S3): help needs the exact place.

Every place where a position leaves the server goes through this module:
the live stream (engine.process), the family list, the route and trips,
and alerts.
"""
import math
from datetime import datetime, timedelta

import aiosqlite

from app.database import _connect, iso, utcnow

GRID_DEG = 0.02  # about 2.2 km north-south
BLURRED_ACCURACY_M = 2000.0
MAX_HOURS = 24

def blur(lat: float, lon: float) -> tuple[float, float]:
    """The middle of the grid cell holding the point: the same for every
    point in the cell, so the dot does not wander and give the way away."""
    cell_lat = (math.floor(lat / GRID_DEG) + 0.5) * GRID_DEG
    step = GRID_DEG / max(math.cos(math.radians(cell_lat)), 0.1)
    cell_lon = (math.floor(lon / step) + 0.5) * step
    return round(cell_lat, 5), round(cell_lon, 5)


async def start(device_id: int, hours: int, now: datetime | None = None) -> dict:
    now = now or utcnow()
    bubble = {"device_id": device_id, "started_at": iso(now),
              "until": iso(now + timedelta(hours=hours))}
    current = await get(device_id, now)
    if current:  # extending keeps the start: earlier trips stay hidden
        bubble["started_at"] = current["started_at"]
    async with _connect() as db:
        await db.execute(
            "INSERT OR REPLACE INTO bubbles (device_id, started_at, until) VALUES (?, ?, ?)",
            (device_id, bubble["started_at"], bubble["until"]),
        )
        await db.commit()
    return bubble


async def end(device_id: int) -> bool:
    async with _connect() as db:
        cur = await db.execute("DELETE FROM bubbles WHERE device_id = ?", (device_id,))
        await db.commit()
        return cur.rowcount > 0


async def get(device_id: int, now: datetime | None = None) -> dict | None:
    """The bubble [device_id] is in now, or None."""
    return (await active((device_id,), now)).get(device_id)


async def active(device_ids, now: datetime | None = None) -> dict[int, dict]:
    ids = list(device_ids)
    if not ids:
        return {}
    async with _connect() as db:
        db.row_factory = aiosqlite.Row
        async with db.execute(
            f"SELECT * FROM bubbles WHERE until > ? AND device_id IN ({','.join('?' * len(ids))})",
            (iso(now or utcnow()), *ids),
        ) as cur:
            return {row["device_id"]: dict(row) async for row in cur}


def blur_entry(entry: dict) -> dict:
    """A position as the family sees it during a bubble (live message or
    family list entry: the same field names)."""
    out = dict(entry)
    if out.get("latitude") is not None and out.get("longitude") is not None:
        out["latitude"], out["longitude"] = blur(out["latitude"], out["longitude"])
    out.update({"speed_kmh": 0.0, "course": None, "altitude": None, "address": None,
                "activity": None, "accuracy": BLURRED_ACCURACY_M})
    if "place_since" in out:
        out["place_since"] = {}
    return out
