"""Official weather warnings where family members are (study idea A6).

The source is MeteoAlarm, the national weather services of Europe together,
read through MeteoGate (its public gateway, no key needed; data CC BY 4.0,
credit "MeteoAlarm / EUMETNET"). What leaves the server: a country code.
Nobody's position is sent anywhere.

Every 15 minutes, for each country a member is in (a rough box per country,
generous at borders), the orange and red warnings are read. Each warning
area comes with its bounding box; for a box holding someone, its exact
outline and the warning's text are fetched once and kept. The family hears
once per person and warning: "Orange warning for ice where Alice is".
Yellow warnings ("be aware") are not told: too many, too often.
"""
import logging
from datetime import datetime, timedelta, timezone
from urllib.parse import quote

import httpx

from app import alerts as alerts_mod
from app.alerts import SEVERITY_WARNING, display_name
from app.config import settings
from app.database import _connect, iso, list_device_states, utcnow
from app.geo import _point_in_ring

logger = logging.getLogger(__name__)

CHECK_EVERY = timedelta(minutes=15)
FRESH_POSITION = timedelta(hours=6)
MAX_PAGES = 10
LEVELS = {"3; orange; Severe": "Orange", "4; red; Extreme": "Red"}
HEADERS = {"User-Agent": "MyLife360 family server"}

# (south, west, north, east), generous: a point near a border checks both.
COUNTRY_BOXES = {
    "AT": (46.3, 9.4, 49.1, 17.2), "BE": (49.4, 2.5, 51.6, 6.5), "CH": (45.8, 5.9, 47.9, 10.6),
    "CZ": (48.5, 12.0, 51.1, 18.9), "DE": (47.2, 5.8, 55.1, 15.1), "DK": (54.5, 8.0, 57.8, 15.3),
    "ES": (35.9, -9.4, 43.9, 4.4), "FR": (41.3, -5.2, 51.1, 8.3), "GB": (49.8, -8.7, 60.9, 1.8),
    "IE": (51.4, -10.7, 55.4, -5.9), "IT": (35.4, 6.6, 47.1, 18.6), "LU": (49.4, 5.7, 50.2, 6.6),
    "NL": (50.7, 3.3, 53.6, 7.3), "NO": (57.9, 4.5, 71.3, 31.2), "PL": (49.0, 14.1, 54.9, 24.2),
    "PT": (36.9, -9.6, 42.2, -6.1), "SE": (55.3, 10.9, 69.1, 24.2),
}

_shapes: dict[str, list] = {}   # feature id -> rings [(lat, lon), ...]
_texts: dict[str, dict] = {}    # alert id -> {"event", "headline", "expires", "onset"}
_last_run: datetime | None = None


# Parts a country's main box would miss without taking in a neighbour.
EXTRA_BOXES = {"FR": [(41.3, 8.5, 43.1, 9.6)]}  # Corsica


def countries_at(lat: float, lon: float) -> list[str]:
    return [code for code, box in COUNTRY_BOXES.items()
            if any(s <= lat <= n and w <= lon <= e for s, w, n, e in [box, *EXTRA_BOXES.get(code, [])])]


def rings_of(geometry: dict | None) -> list[list[tuple[float, float]]]:
    """GeoJSON Polygon or MultiPolygon outer rings, as (lat, lon)."""
    if not geometry:
        return []
    polygons = {"Polygon": [geometry.get("coordinates") or []],
                "MultiPolygon": geometry.get("coordinates") or []}.get(geometry.get("type"), [])
    return [[(pt[1], pt[0]) for pt in polygon[0]] for polygon in polygons if polygon and polygon[0]]


def inside(lat: float, lon: float, rings: list) -> bool:
    return any(_point_in_ring(lat, lon, tuple(ring)) for ring in rings)


def warning_text(cap: dict) -> dict | None:
    """The English part of a CAP warning (or the first, if none is English)."""
    alert = cap.get("alert", cap)
    infos = alert.get("info") or []
    if isinstance(infos, dict):
        infos = [infos]
    if not infos:
        return None
    info = next((i for i in infos if str(i.get("language", "")).lower().startswith("en")), infos[0])
    params = {p.get("valueName"): p.get("value") for p in info.get("parameter") or []}
    level = LEVELS.get(params.get("awareness_level", ""))
    if level is None:
        return None
    hazard = (params.get("awareness_type") or "").split(";")[-1].strip().replace("-", " and ").lower()
    return {"level": level, "hazard": hazard or (info.get("event") or "weather").lower(),
            "headline": info.get("headline") or info.get("event") or "",
            "onset": info.get("onset"), "expires": info.get("expires")}


def _parse(value: str | None) -> datetime | None:
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00")) if value else None
    except ValueError:
        return None


def alert_title(name: str, text: dict) -> tuple[str, str]:
    expires = _parse(text.get("expires"))
    until = f" Until {expires:%H:%M}." if expires else ""  # the warning's own local time
    return (f"{text['level']} warning for {text['hazard']} where {name} is",
            f"{text['headline'].rstrip('.')}.{until} Source: MeteoAlarm.")


async def _get_json(client: httpx.AsyncClient, url: str):
    headers = dict(HEADERS)
    # Optional (works without, with lower limits); only ever sent to MeteoGate,
    # never to the file store the warning texts and outlines come from.
    if settings.meteogate_api_key and url.startswith(settings.meteogate_url):
        headers["apikey"] = settings.meteogate_api_key
    resp = await client.get(url, headers=headers)
    if resp.status_code == 204:
        return None
    resp.raise_for_status()
    return resp.json()


async def country_warnings(client: httpx.AsyncClient, country: str, now: datetime) -> list[dict]:
    window = f"{(now - timedelta(hours=1)):%Y-%m-%dT%H:%M:%SZ}/{now:%Y-%m-%dT%H:%M:%SZ}"
    features = []
    for level in LEVELS:
        for page in range(1, MAX_PAGES + 1):
            data = await _get_json(client, f"{settings.meteogate_url}/{country}?datetime={window}"
                                           f"&awareness_level={quote(level)}&page={page}")
            if not data:
                break
            features += data.get("features") or []
            if page >= (data.get("metadata") or {}).get("total_pages", 1):
                break
    return features


def _link(feature: dict, kind: str) -> str | None:
    return next((l["href"] for l in feature.get("links") or [] if l.get("type") == kind), None)


async def _shape(client, feature: dict) -> list:
    key = (feature.get("properties") or {}).get("OBJECTID") or ""
    if key not in _shapes:
        url = _link(feature, "application/geo+json")
        shape = await _get_json(client, url) if url else None
        _shapes[key] = rings_of((shape or {}).get("geometry")) or rings_of(feature.get("geometry"))
    return _shapes[key]


async def _text(client, feature: dict) -> dict | None:
    key = (feature.get("properties") or {}).get("alertId") or ""
    if key not in _texts:
        url = _link(feature, "application/json")
        _texts[key] = warning_text(await _get_json(client, url) or {}) if url else None
    return _texts[key]


async def _told(device_id: int, alert_id: str) -> bool:
    async with _connect() as db:
        async with db.execute("SELECT 1 FROM weather_told WHERE device_id = ? AND alert_id = ?",
                              (device_id, alert_id)) as cur:
            return await cur.fetchone() is not None


async def _mark_told(device_id: int, alert_id: str, expires: str, now: datetime) -> None:
    async with _connect() as db:
        await db.execute("INSERT OR IGNORE INTO weather_told VALUES (?, ?, ?)", (device_id, alert_id, expires))
        await db.execute("DELETE FROM weather_told WHERE expires < ?", (iso(now - timedelta(days=2)),))
        await db.commit()


async def check(now: datetime | None = None, client: httpx.AsyncClient | None = None) -> list[tuple[int, str]]:
    """One round; returns the (device, warning) pairs told. Never raises."""
    global _last_run
    now = now or utcnow()
    if not settings.meteogate_url or (_last_run and now - _last_run < CHECK_EVERY):
        return []
    _last_run = now
    members = []
    for device_id, state in (await list_device_states()).items():
        seen = _parse(state.get("last_fix_time"))
        if state.get("last_latitude") is None or seen is None or now - seen > FRESH_POSITION:
            continue
        members.append((device_id, state["last_latitude"], state["last_longitude"]))
    countries = sorted({c for _, lat, lon in members for c in countries_at(lat, lon)})
    if not countries:
        return []
    told = []
    own_client = client is None
    client = client or httpx.AsyncClient(timeout=30.0)
    try:
        for country in countries:
            try:
                features = await country_warnings(client, country, now)
            except (httpx.HTTPError, ValueError) as exc:
                logger.info("Weather warnings for %s unavailable: %r", country, exc)
                continue
            for device_id, lat, lon in members:
                if country not in countries_at(lat, lon):
                    continue
                for feature in features:
                    if not inside(lat, lon, rings_of(feature.get("geometry"))):
                        continue  # not even in its box
                    alert_id = (feature.get("properties") or {}).get("alertId")
                    if not alert_id or await _told(device_id, alert_id):
                        continue
                    try:
                        if not inside(lat, lon, await _shape(client, feature)):
                            continue
                        text = await _text(client, feature)
                    except (httpx.HTTPError, ValueError) as exc:
                        logger.info("Weather warning %s unreadable: %r", alert_id, exc)
                        continue
                    expires, onset = _parse((text or {}).get("expires")), _parse((text or {}).get("onset"))
                    if text is None or (expires and expires <= now) or (onset and onset > now + timedelta(hours=1)):
                        continue
                    title, body = alert_title(await display_name(device_id), text)
                    await alerts_mod.raise_alert("weather", SEVERITY_WARNING, device_id, title, body,
                                                 latitude=lat, longitude=lon)
                    await _mark_told(device_id, alert_id, iso(expires or now + timedelta(days=1)), now)
                    told.append((device_id, alert_id))
    finally:
        if own_client:
            await client.aclose()
    return told


def clear() -> None:
    global _last_run
    _shapes.clear()
    _texts.clear()
    _last_run = None
