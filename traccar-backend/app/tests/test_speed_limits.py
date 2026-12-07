"""Road speed limits (D1)."""
import asyncio

import httpx
import pytest
import respx

from app import engine, speed_limits
from app.config import settings
from app.database import list_driving_events
from app.tests.test_engine import T0, _mock_places, family, pos  # noqa: F401
from datetime import timedelta

pytestmark = pytest.mark.asyncio
OVERPASS = "http://overpass.test/api/interpreter"


@pytest.mark.parametrize("tag,kmh", [
    ("50", 50), ("30 mph", 48), ("none", speed_limits.UNLIMITED), ("DE:urban", 50), ("DE:rural", 100),
    ("DE:motorway", speed_limits.UNLIMITED), ("FR:rural", 80), ("DK:motorway", 130), ("signals", None),
    (None, None), ("DE:zone30", 30),
])
def test_osm_limits_read_as_kmh(tag, kmh):
    assert speed_limits.parse_maxspeed(tag) == kmh


def test_speeding_allows_a_margin_and_never_on_an_unlimited_road():
    assert not speed_limits.is_speeding(59.0, 50) and speed_limits.is_speeding(61.0, 50)
    assert not speed_limits.is_speeding(143.0, 130) and speed_limits.is_speeding(144.0, 130)
    assert not speed_limits.is_speeding(230.0, speed_limits.UNLIMITED)


@respx.mock
async def test_the_higher_of_two_close_roads_counts():
    settings.overpass_url = OVERPASS
    respx.post(OVERPASS).mock(return_value=httpx.Response(200, json={"elements": [
        {"tags": {"maxspeed": "50"}}, {"tags": {"maxspeed": "DE:motorway"}}]}))
    assert await speed_limits.fetch_limit(48.0, 2.0) == speed_limits.UNLIMITED


@respx.mock
async def test_no_answer_means_not_known():
    settings.overpass_url = OVERPASS
    respx.post(OVERPASS).mock(return_value=httpx.Response(504))
    assert await speed_limits.fetch_limit(48.0, 2.0) is None


def test_a_limit_applies_near_and_soon_after_it_was_found():
    speed_limits._known[1] = (50, 48.0, 2.0, 1000.0)
    assert speed_limits.current_limit(1, 48.001, 2.0, now=1030.0) == 50
    assert speed_limits.current_limit(1, 48.05, 2.0, now=1030.0) is None  # 5 km on
    assert speed_limits.current_limit(1, 48.001, 2.0, now=1200.0) is None  # too old


@respx.mock
async def test_70_in_a_town_is_speeding_and_200_on_the_autobahn_is_not(family):
    _mock_places()
    speed_limits._known[1] = (50, 48.0, 2.0, __import__("time").monotonic())
    await engine.process(1, pos(0, speed_kmh=70.0))
    await engine.process(1, pos(20, lat=48.004, speed_kmh=72.0))
    events = await list_driving_events(1, T0 - timedelta(hours=1))
    assert [e["kind"] for e in events if e["kind"] == "speeding"] == ["speeding"]

    speed_limits._known[2] = (speed_limits.UNLIMITED, 48.0, 2.0, __import__("time").monotonic())
    await engine.process(2, pos(0, speed_kmh=200.0))
    await engine.process(2, pos(20, lat=48.004, speed_kmh=205.0))
    assert [e for e in await list_driving_events(2, T0 - timedelta(hours=1)) if e["kind"] == "speeding"] == []


@respx.mock
async def test_driving_starts_a_lookup_that_the_next_fixes_use(family):
    _mock_places()
    settings.overpass_url = OVERPASS
    route = respx.post(OVERPASS).mock(return_value=httpx.Response(200, json={"elements": [{"tags": {"maxspeed": "80"}}]}))
    await engine.process(1, pos(0, speed_kmh=60.0))
    await asyncio.gather(*speed_limits._pending)
    assert route.call_count == 1
    assert speed_limits.current_limit(1, 48.0, 2.0) == 80
    await engine.process(1, pos(10, lat=48.001, speed_kmh=60.0))
    assert route.call_count == 1  # not again within 30 s
