import os
from urllib.parse import urlsplit


def _env_int(name: str, default: int) -> int:
    raw = os.environ.get(name, "").strip()
    if not raw or raw == "null":
        return default
    try:
        return int(raw)
    except ValueError:
        return default


def _osmand_lan_url(traccar_url: str) -> str:
    """Traccar's OsmAnd listener on the same host as its API, port 5055.

    The backend forwards every position there over the LAN, so the public
    OsmAnd address can be closed. Overridable when Traccar listens elsewhere.
    """
    explicit = os.environ.get("TRACCAR_OSMAND_LAN_URL", "").strip()
    if explicit and explicit != "null":
        return explicit.rstrip("/")
    host = urlsplit(traccar_url).hostname or "localhost"
    return f"http://{host}:5055"


class Settings:
    traccar_url: str = os.environ.get("TRACCAR_URL", "http://localhost:8082").rstrip("/")
    traccar_osmand_lan_url: str = _osmand_lan_url(traccar_url)
    traccar_admin_token: str = os.environ.get("TRACCAR_ADMIN_TOKEN", "")
    db_path: str = os.environ.get("DB_PATH", "/data/mylife360.db")
    # Shared secret a device must present to enrol. Empty means "not configured",
    # and enrolment is refused outright rather than left open.
    enrolment_code: str = os.environ.get("ENROLMENT_CODE", "")
    log_level: str = os.environ.get("LOG_LEVEL", "INFO").lower()
    speeding_limit_kmh: int = _env_int("SPEEDING_LIMIT_KMH", 130)
    # D1: the road's own limit, from OpenStreetMap through Overpass. Empty
    # turns it off (the flat limit above is then used everywhere).
    overpass_url: str = os.environ.get("OVERPASS_URL", "https://overpass-api.de/api/interpreter")
    # A6: official weather warnings (MeteoAlarm, through MeteoGate). Empty turns them off.
    meteogate_url: str = os.environ.get(
        "METEOGATE_URL", "https://api.meteogate.eu/warnings/collections/warnings/locations")
    meteogate_api_key: str = os.environ.get("METEOGATE_API_KEY", "")
    low_battery_percent: int = _env_int("LOW_BATTERY_PERCENT", 15)
    # Where the add-on reads app updates from (the HA "share" folder).
    apk_dir: str = os.environ.get("APK_DIR", "/share/mylife360")
    # The app release shipped inside the add-on (app/apk in the repository),
    # so updating the add-on also delivers the new app.
    bundled_apk_dir: str = os.environ.get(
        "BUNDLED_APK_DIR", os.path.join(os.path.dirname(__file__), "apk"),
    )


settings = Settings()
