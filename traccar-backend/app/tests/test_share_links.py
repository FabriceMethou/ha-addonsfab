"""Temporary web links (P6)."""
from datetime import timedelta

import pytest

from app import bubbles
from app.database import iso, save_device_state, utcnow
from app.engine import _default_state
from app.routers import share_links
from app.tests.conftest import auth, seed_session

pytestmark = pytest.mark.asyncio


@pytest.fixture(autouse=True)
def _no_visit_limit():
    share_links.page_limiter._hits.clear()


@pytest.fixture
async def alice():
    token = await seed_session(device_unique_id="ml360-alice", traccar_device_id=1, display_name="Alice Martin")
    state = _default_state(1)
    state.update({"last_latitude": 48.0012, "last_longitude": 2.0034, "last_fix_time": iso(utcnow())})
    await save_device_state(state)
    return token


async def _make(client, token, hours=2):
    resp = await client.post("/share-links", headers=auth(token), json={"hours": hours, "label": "Pick-up"})
    assert resp.status_code == 201
    return resp.json()


async def test_a_link_shows_the_first_name_and_the_place_and_nothing_cached(client, alice):
    link = await _make(client, alice)
    assert link["path"].startswith("/s/") and len(link["path"]) > 30
    page = await client.get(link["path"])
    assert page.status_code == 200
    assert "Where Alice is" in page.text and "Martin" not in page.text
    assert "marker=48.00120,2.00340" in page.text
    assert page.headers["cache-control"] == "no-store, private"
    assert "noindex" in page.headers["x-robots-tag"]


async def test_the_token_is_not_kept_and_a_wrong_one_finds_nothing(client, alice):
    link = await _make(client, alice)
    token = link["path"].removeprefix("/s/")
    listed = (await client.get("/share-links", headers=auth(alice))).json()
    assert token not in str(listed) and listed[0]["label"] == "Pick-up"
    assert (await client.get("/s/" + token[:-1] + "x")).status_code == 404


async def test_stopping_ends_the_link(client, alice):
    link = await _make(client, alice)
    assert (await client.delete(f"/share-links/{link['id']}", headers=auth(alice))).status_code == 204
    page = await client.get(link["path"])
    assert page.status_code == 404 and "This link has ended" in page.text
    assert "48.0" not in page.text


async def test_only_the_owner_stops_a_link(client, alice):
    bob = await seed_session(device_unique_id="ml360-bob", traccar_device_id=2, display_name="Bob")
    link = await _make(client, alice)
    assert (await client.delete(f"/share-links/{link['id']}", headers=auth(bob))).status_code == 404
    assert (await client.get("/share-links", headers=auth(bob))).json() == []


async def test_at_most_a_day_and_a_few_links(client, alice):
    assert (await client.post("/share-links", headers=auth(alice), json={"hours": 25})).status_code == 422
    for _ in range(share_links.MAX_OPEN_LINKS):
        await _make(client, alice, hours=1)
    assert (await client.post("/share-links", headers=auth(alice), json={"hours": 1})).status_code == 409


async def test_a_bubble_applies_to_the_link(client, alice):
    link = await _make(client, alice)
    await bubbles.start(1, hours=1)
    page = await client.get(link["path"])
    lat, lon = bubbles.blur(48.0012, 2.0034)
    assert f"marker={lat:.5f},{lon:.5f}" in page.text and "Only the area is shown" in page.text


async def test_names_are_escaped(client):
    token = await seed_session(device_unique_id="ml360-x", traccar_device_id=5, display_name="<b>Eve</b>")
    link = await _make(client, token)
    page = await client.get(link["path"])
    assert "<b>Eve" not in page.text and "&lt;b&gt;Eve" in page.text
