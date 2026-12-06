import asyncio
import json
import logging
from datetime import datetime, timezone
from typing import AsyncIterator

import websockets
import websockets.exceptions
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sse_starlette.sse import EventSourceResponse

from app import engine, status_requests
from app.routers import notes
from app.auth import require_session
from app.authz import visible_device_ids
from app.broadcast import bus
from app.database import get_session_by_device_id
from app.routers.positions import MAX_CLOCK_SKEW
from app.traccar import TraccarError, traccar

logger = logging.getLogger(__name__)
router = APIRouter()

_KEEPALIVE_INTERVAL = 30  # seconds
_KMH_PER_KNOT = 1.852


async def ws_reader_loop() -> None:
    """Single background task: follows Traccar's admin WebSocket.

    Positions posted to /positions have already been processed and are
    skipped here by fix time. This path matters for devices that still send
    to Traccar directly. Traccar's own events are not forwarded: arrivals,
    SOS and the rest are decided by the backend's engine.
    """
    backoff = 1
    while True:
        ws = None
        try:
            ws = await traccar.connect_admin_websocket()
            backoff = 1
            logger.info("Admin WebSocket connected")
            async for raw in ws:
                await handle_traccar_frame(raw)
        except (TraccarError, websockets.exceptions.WebSocketException, OSError) as exc:
            logger.warning("Admin WS error: %s — reconnecting in %ds", exc, backoff)
            await bus.publish_to({"type": "reconnecting"})
            await asyncio.sleep(backoff)
            backoff = min(backoff * 2, 30)
        finally:
            if ws is not None:
                try:
                    await ws.close()
                except Exception:
                    pass


async def handle_traccar_frame(raw: str) -> None:
    try:
        msg = json.loads(raw)
    except (json.JSONDecodeError, TypeError):
        return
    if not isinstance(msg, dict):
        return

    for dev in msg.get("devices") or []:
        if isinstance(dev, dict) and isinstance(dev.get("id"), int):
            await bus.publish_update(
                {"type": "device", "device_id": dev["id"], "status": dev.get("status"),
                 "last_update": dev.get("lastUpdate")},
                dev["id"],
            )

    for pos in msg.get("positions") or []:
        normalised = normalise_traccar_position(pos)
        if normalised is None:
            continue
        # Devices that never enrolled (a car tracker, a test device) belong
        # to no circle; their alerts would reach nobody (finding L-09).
        if await get_session_by_device_id(pos["deviceId"]) is None:
            continue
        await engine.process(pos["deviceId"], normalised)


def normalise_traccar_position(pos: dict) -> dict | None:
    if not isinstance(pos, dict) or not isinstance(pos.get("deviceId"), int):
        return None
    fix_time = engine.parse_time(pos.get("fixTime"))
    if fix_time is None or pos.get("latitude") is None or pos.get("longitude") is None:
        return None
    now = datetime.now(timezone.utc)
    if fix_time > now + MAX_CLOCK_SKEW:  # see routers/positions.py (S-01)
        fix_time = now.replace(microsecond=0)
    attrs = pos.get("attributes") or {}
    battery = attrs.get("batteryLevel", attrs.get("battery"))
    return {
        "fix_time": fix_time,
        "latitude": pos["latitude"],
        "longitude": pos["longitude"],
        "speed_kmh": (pos.get("speed") or 0.0) * _KMH_PER_KNOT,
        "course": pos.get("course"),
        "altitude": pos.get("altitude"),
        "accuracy": pos.get("accuracy"),
        "address": pos.get("address"),
        "battery": battery if isinstance(battery, (int, float)) else None,
        "charging": bool(attrs.get("charge")),
        "alarm": attrs.get("alarm"),
        "activity": attrs.get("activity"),
    }


# M4: someone watching a member's page keeps that phone reporting often,
# a minute at a time (the viewer asks again while the page stays open).
MAX_LIVE_SECONDS = 60


@router.post("/request-status", status_code=204)
async def request_status(
    device_id: int | None = Query(None),
    live_seconds: int = Query(0, ge=0, le=MAX_LIVE_SECONDS),
    session: dict = Depends(require_session),
) -> None:
    """Ask the phones in the caller's circles, or one of them (M5: "Locate
    now"), to report their position now; with ``live_seconds``, to keep
    reporting often for that long (M4).

    Phones listen from their tracking service, so this reaches them even
    when the app is closed.
    """
    recipients = await visible_device_ids(session)
    recipients.discard(session["traccar_device_id"])
    if device_id is not None:
        if device_id not in recipients:
            raise HTTPException(status_code=404, detail="Not in your circles")
        recipients = {device_id}
    status_requests.requested(recipients)
    message: dict = {"type": "status_request"}
    if live_seconds:
        message["live_seconds"] = live_seconds
    await bus.publish_to(message, recipients)


MAX_STREAMS_PER_PHONE = 3
_open_streams: dict[int, int] = {}


@router.get("/stream")
async def stream(
    request: Request,
    session: dict = Depends(require_session),
) -> EventSourceResponse:
    device_id = session["traccar_device_id"]
    if _open_streams.get(device_id, 0) >= MAX_STREAMS_PER_PHONE:
        raise HTTPException(status_code=429, detail="Too many live connections from this phone")
    sub = await bus.subscribe(
        device_id=session["traccar_device_id"],
        unique_id=session["device_unique_id"],
        visible=await visible_device_ids(session),
    )
    if status_requests.take(device_id):
        # Asked while this phone's connection was down: ask again now.
        await bus.publish_to({"type": "status_request"}, {device_id})
    for note in notes.take_waiting(device_id):  # P3: sent while it was offline
        await bus.publish_to(note, {device_id})
    return EventSourceResponse(
        _client_generator(request, sub),
        headers={"X-Accel-Buffering": "no"},
    )


async def _client_generator(request: Request, sub) -> AsyncIterator[dict]:
    _open_streams[sub.device_id] = _open_streams.get(sub.device_id, 0) + 1
    try:
        while True:
            if await request.is_disconnected():
                return
            try:
                data = await asyncio.wait_for(sub.queue.get(), timeout=_KEEPALIVE_INTERVAL)
                yield {"data": data}
            except asyncio.TimeoutError:
                yield {"comment": "keepalive"}
    finally:
        _open_streams[sub.device_id] = max(0, _open_streams.get(sub.device_id, 1) - 1)
        await bus.unsubscribe(sub)
