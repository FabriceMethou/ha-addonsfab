"""Weather warnings where family members are (A6), from a real MeteoAlarm warning."""
import json
from datetime import datetime, timedelta, timezone

import httpx
import pytest
import respx

from app import weather
from app.config import settings
from app.database import iso, list_alerts, save_device_state
from app.engine import _default_state
from app.tests.conftest import seed_session

pytestmark = pytest.mark.asyncio

FX = json.load(open("app/tests/fixtures/meteoalarm_warning.json", encoding="utf-8"))
GATE = "http://gate.test/locations"
DURING = datetime(2026, 12, 7, 10, 0, tzinfo=timezone.utc)  # 11:00 local, warning until 12:00


async def _member(device_id: int, lat: float, lon: float, seen: datetime = DURING) -> None:
    await seed_session(device_unique_id=f"ml360-{device_id}", traccar_device_id=device_id, display_name="Alice")
    state = _default_state(device_id)
    state.update({"last_latitude": lat, "last_longitude": lon, "last_fix_time": iso(seen)})
    await save_device_state(state)


def _mock_gate(api_key_seen: list | None = None):
    def page(request):
        if api_key_seen is not None:
            api_key_seen.append(request.headers.get("apikey"))
        level = request.url.params.get("awareness_level")
        return httpx.Response(200, json=FX["page"]) if level.startswith("3") else httpx.Response(204)
    respx.get(url__startswith=GATE).mock(side_effect=page)
    respx.get("https://store.test/shape.json").mock(return_value=httpx.Response(200, json=FX["shape"]))
    respx.get("https://store.test/warning.json").mock(return_value=httpx.Response(200, json=FX["warning"]))


@pytest.fixture(autouse=True)
def _gate():
    settings.meteogate_url = GATE


def test_the_english_text_and_level_are_read():
    text = weather.warning_text(FX["warning"])
    assert (text["level"], text["hazard"]) == ("Orange", "snow and ice")
    title, body = weather.alert_title("Alice", text)
    assert title == "Orange warning for snow and ice where Alice is"
    assert body == "Official WARNING of SIGNIFICANT ICY SURFACES. Until 12:00. Source: MeteoAlarm."


def test_countries_from_a_point_generous_at_borders():
    assert weather.countries_at(50.11, 8.68) == ["DE"]                   # Frankfurt
    assert set(weather.countries_at(56.49, 8.59)) == {"DK"}              # Struer
    assert {"DE", "FR"} <= set(weather.countries_at(48.58, 7.75))        # Strasbourg
    assert "FR" in weather.countries_at(41.92, 8.74)                     # Ajaccio
    assert weather.countries_at(40.7, -74.0) == []                       # New York


@respx.mock
async def test_someone_inside_the_area_is_told_once():
    await _member(1, *FX["inside"])
    _mock_gate()
    assert [d for d, _ in await weather.check(DURING)] == [1]
    [alert] = await list_alerts({1}, set(), 0, 10)
    assert (alert["kind"], alert["title"]) == ("weather", "Orange warning for snow and ice where Alice is")
    weather._last_run = None
    assert await weather.check(DURING + timedelta(minutes=20)) == []     # already told


@respx.mock
async def test_inside_the_box_but_outside_the_area_is_not_told():
    await _member(1, *FX["box_only"])
    _mock_gate()
    assert await weather.check(DURING) == []


@respx.mock
async def test_an_old_position_or_an_ended_warning_is_not_told():
    await _member(1, *FX["inside"], seen=DURING - timedelta(hours=7))
    _mock_gate()
    assert await weather.check(DURING) == []
    await _member(2, *FX["inside"])
    weather._last_run = None
    assert await weather.check(DURING + timedelta(hours=3)) == []        # warning ended at 12:00


@respx.mock
async def test_every_15_minutes_at_most_and_the_key_only_to_meteogate():
    await _member(1, *FX["box_only"])
    seen = []
    _mock_gate(seen)
    settings.meteogate_api_key = "k"
    try:
        await weather.check(DURING)
        calls = len(seen)
        await weather.check(DURING + timedelta(minutes=5))
        assert len(seen) == calls and set(seen) == {"k"}
        store = [c.request for c in respx.calls if c.request.url.host == "store.test"]
        assert all("apikey" not in r.headers for r in store)
    finally:
        settings.meteogate_api_key = ""


@respx.mock
async def test_a_failing_source_raises_nothing():
    await _member(1, *FX["inside"])
    respx.get(url__startswith=GATE).mock(return_value=httpx.Response(503))
    assert await weather.check(DURING) == []


def _versions(*versions: dict) -> tuple[dict, dict]:
    """The real warning, sent once per version: (list page, texts by address)."""
    features, texts = [], {}
    for n, v in enumerate(versions):
        warning = json.loads(json.dumps(FX["warning"]))
        alert = warning.get("alert", warning)
        alert.update({"identifier": f"v{n}", "msgType": v.get("type", "Update"),
                      "references": f"x@y,v{n - 1},2026-12-07T01:00:00+01:00" if n else ""})
        for info in alert["info"]:
            info.update({"onset": v["onset"], "expires": v["expires"]})
        feature = json.loads(json.dumps(FX["page"]["features"][0]))
        feature["properties"].update({"OBJECTID": f"o{n}", "alertId": f"a{n}"})
        for link in feature["links"]:
            if link["type"] == "application/json":
                link["href"] = f"https://store.test/v{n}.json"
        features.append(feature)
        texts[f"https://store.test/v{n}.json"] = warning
    return {**FX["page"], "features": features}, texts


def _mock_versions(pages: list[dict | int], texts: dict) -> None:
    """[pages]: what the source lists at each round; a number is an error."""
    rounds = iter(pages)

    def page(request):
        if not request.url.path.endswith("/DE") or not request.url.params["awareness_level"].startswith("3"):
            return httpx.Response(204)
        answer = next(rounds)
        return httpx.Response(answer) if isinstance(answer, int) else httpx.Response(200, json=answer)
    respx.get(url__startswith=GATE).mock(side_effect=page)
    respx.get("https://store.test/shape.json").mock(return_value=httpx.Response(200, json=FX["shape"]))
    for url, text in texts.items():
        respx.get(url).mock(return_value=httpx.Response(200, json=text))


async def _rounds(*times: datetime) -> list[int]:
    out = []
    for now in times:
        weather._last_run = None
        out.append(len(await weather.check(now)))
    return out


NOON, EVENING = "2026-12-07T12:00:00+01:00", "2026-12-07T20:00:00+01:00"
EMPTY = {"features": []}


@respx.mock
async def test_a_warning_sent_hours_ahead_is_told_before_it_starts():
    await _member(1, *FX["inside"], seen=DURING)
    page, texts = _versions({"onset": NOON, "expires": EVENING})
    # Listed at 07:00 only; the source cannot be reached at 11:05, when it must be told.
    _mock_versions([page, EMPTY, 503, EMPTY], texts)
    seven = DURING - timedelta(hours=4)
    assert await _rounds(seven, seven + timedelta(hours=2), DURING + timedelta(minutes=5),
                         DURING + timedelta(minutes=20)) == [0, 0, 1, 0]


@respx.mock
async def test_the_same_warning_sent_again_is_told_once():
    await _member(1, *FX["inside"])
    page, texts = _versions(*[{"onset": NOON, "expires": EVENING}] * 3)
    first = {**page, "features": page["features"][:2]}
    _mock_versions([first, page], texts)
    assert await _rounds(DURING + timedelta(minutes=5), DURING + timedelta(minutes=20)) == [1, 0]


@respx.mock
async def test_a_cancelled_warning_is_not_told():
    await _member(1, *FX["inside"])
    page, texts = _versions({"onset": NOON, "expires": EVENING}, {"onset": NOON, "expires": EVENING, "type": "Cancel"})
    _mock_versions([page], texts)
    assert await _rounds(DURING + timedelta(minutes=5)) == [0]


@respx.mock
async def test_the_next_days_warning_is_told_again():
    await _member(1, *FX["inside"])
    page, texts = _versions({"onset": NOON, "expires": EVENING},
                            {"onset": "2026-12-08T06:00:00+01:00", "expires": "2026-12-08T20:00:00+01:00"})
    _mock_versions([{**page, "features": page["features"][:1]}, page], texts)
    assert await _rounds(DURING + timedelta(minutes=5)) == [1]
    await _member(1, *FX["inside"], seen=DURING + timedelta(hours=20))
    assert await _rounds(DURING + timedelta(hours=20)) == [1]
