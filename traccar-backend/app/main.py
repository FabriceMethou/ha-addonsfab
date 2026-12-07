import asyncio
import logging
from contextlib import asynccontextmanager
from datetime import timedelta

from fastapi import FastAPI

from app.config import settings
from app import engine, forwarder, weather
from app.database import init_db, prune_alerts, utcnow
from app.versions import require_supported_app
from app.routers import (
    admin, alerts, app_update, bubble, share_links, crash_events, crash_report, devices, driving, family, geocode, groups, places, positions,
    meetups, notes, provision, route, stream, wifi_mappings,
)
from app.routers.stream import ws_reader_loop

logging.basicConfig(
    level=settings.log_level.upper(),
    format="%(asctime)s %(levelname)s %(name)s — %(message)s",
)
# httpx logs every request URL at INFO, and Traccar's session URL carries
# the admin token: those lines put the token in the add-on log.
logging.getLogger("httpx").setLevel(logging.WARNING)
logging.getLogger("httpcore").setLevel(logging.WARNING)

logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI):
    logger.info("Initialising database at %s", settings.db_path)
    await init_db()
    logger.info("Database ready")
    tasks = [
        asyncio.create_task(ws_reader_loop()),
        asyncio.create_task(_housekeeping()),
        asyncio.create_task(forwarder.run()),
        asyncio.create_task(_watch_silent_phones()),
    ]
    logger.info("Admin WebSocket reader started")
    yield
    logger.info("Shutting down")
    for task in tasks:
        task.cancel()
    for task in tasks:
        try:
            await task
        except asyncio.CancelledError:
            pass


ALERT_RETENTION = timedelta(days=30)


async def _watch_silent_phones() -> None:
    while True:
        await asyncio.sleep(300)
        try:
            await engine.check_silent_devices()
        except Exception:  # noqa: BLE001
            logger.exception("Checking for silent phones failed")
        try:
            await engine.finish_stale_drives()
            await engine.send_weekly_driving()
            await engine.send_morning_checkins()
        except Exception:  # noqa: BLE001
            logger.exception("Ending drives or the weekly summary failed")
        try:
            await weather.check()  # A6; every 15 minutes, by its own clock
        except Exception:  # noqa: BLE001
            logger.exception("Checking weather warnings failed")


async def _housekeeping() -> None:
    """Alerts and driving events are working data; Traccar keeps the history."""
    while True:
        try:
            await prune_alerts(utcnow() - ALERT_RETENTION)
        except Exception:  # noqa: BLE001 — never let housekeeping kill the app
            logger.exception("Pruning old alerts failed")
        await asyncio.sleep(6 * 3600)


app = FastAPI(title="MyLife360 Backend", lifespan=lifespan)
app.middleware("http")(require_supported_app)

for module in (
    provision, family, places, route, stream, groups, wifi_mappings, crash_report, crash_events, geocode,
    positions, alerts, driving, devices, app_update, admin, notes, meetups, bubble, share_links,
):
    app.include_router(module.router)


@app.get("/health")
async def health() -> dict:
    """For monitoring: "degraded" when Traccar is not taking positions."""
    return await forwarder.health()
