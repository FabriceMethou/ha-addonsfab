"""Meet-ups (P5): set up, seen only by those invited, arrivals noticed."""
import json
from datetime import timedelta

import pytest

from app import engine
from app.broadcast import bus
from app.database import add_device_to_group, create_group, iso, utcnow
from app.tests.conftest import auth, seed_session

pytestmark = pytest.mark.asyncio

FIXTURE = json.load(open("app/tests/fixtures/stream_messages.json"))
CAFE = (48.8566, 2.3522)


@pytest.fixture
async def tokens():
    alice = await seed_session(device_unique_id="ml360-alice", traccar_device_id=1, display_name="Alice")
    bob = await seed_session(device_unique_id="ml360-bob", traccar_device_id=2, display_name="Bob")
    carol = await seed_session(device_unique_id="ml360-carol", traccar_device_id=3, display_name="Carol")
    dan = await seed_session(device_unique_id="ml360-dan", traccar_device_id=4, display_name="Dan")
    fam = await create_group("Family", "#4CAF50", owner_unique_id="ml360-alice")
    await add_device_to_group("ml360-bob", fam["id"])
    await add_device_to_group("ml360-carol", fam["id"])
    return {"alice": alice, "bob": bob, "carol": carol, "dan": dan}


def _drain(sub) -> list[dict]:
    out = []
    while not sub.queue.empty():
        out.append(json.loads(sub.queue.get_nowait()))
    return out


def _body(**extra) -> dict:
    return {"name": "Lunch", "latitude": CAFE[0], "longitude": CAFE[1],
            "meet_at": iso(utcnow() + timedelta(hours=1)), "note": "Table by the window",
            "device_ids": [2], **extra}


def _pos(lat: float, lon: float, accuracy: float = 10.0) -> dict:
    return {"latitude": lat, "longitude": lon, "accuracy": accuracy}


def test_the_change_message_is_in_the_contract():
    assert FIXTURE["meetups_changed"] == {"type": "meetups_changed", "id": 4}


async def test_only_the_invited_see_a_meetup_and_hear_about_it(client, tokens):
    bob = await bus.subscribe(device_id=2, visible={1, 2, 3})
    carol = await bus.subscribe(device_id=3, visible={1, 2, 3})
    resp = await client.post("/meetups", headers=auth(tokens["alice"]), json=_body())
    assert resp.status_code == 201
    meetup = resp.json()
    assert (meetup["name"], meetup["creator_name"], meetup["device_ids"], meetup["arrived_ids"]) == \
        ("Lunch", "Alice", [2], [])
    assert _drain(bob) == [{"type": "meetups_changed", "id": meetup["id"]}]
    assert _drain(carol) == []
    for who, count in (("alice", 1), ("bob", 1), ("carol", 0)):
        listed = (await client.get("/meetups", headers=auth(tokens[who]))).json()
        assert len(listed) == count, who


async def test_only_people_in_your_circles_and_sensible_times(client, tokens):
    post = lambda **kw: client.post("/meetups", headers=auth(tokens["alice"]), json=_body(**kw))
    assert (await post(device_ids=[4])).status_code == 404  # Dan is in no shared circle
    assert (await post(device_ids=[1])).status_code == 404  # only oneself
    assert (await post(meet_at=iso(utcnow() - timedelta(hours=2)))).status_code == 422
    assert (await post(meet_at=iso(utcnow() + timedelta(days=30)))).status_code == 422
    assert (await post(meet_at="tomorrow")).status_code == 422


async def test_only_the_person_who_set_it_up_ends_it(client, tokens):
    meetup = (await client.post("/meetups", headers=auth(tokens["alice"]), json=_body())).json()
    url = f"/meetups/{meetup['id']}"
    assert (await client.delete(url, headers=auth(tokens["bob"]))).status_code == 404
    bob = await bus.subscribe(device_id=2, visible={1, 2})
    assert (await client.delete(url, headers=auth(tokens["alice"]))).status_code == 204
    assert _drain(bob) == [{"type": "meetups_changed", "id": meetup["id"]}]
    assert (await client.get("/meetups", headers=auth(tokens["bob"]))).json() == []
    assert (await client.delete(url, headers=auth(tokens["alice"]))).status_code == 404


async def test_arriving_near_the_point_is_noticed_once(client, tokens):
    meetup = (await client.post("/meetups", headers=auth(tokens["alice"]), json=_body())).json()
    alice = await bus.subscribe(device_id=1, visible={1, 2})
    assert await engine.check_meetups(2, _pos(48.87, 2.36)) == []  # about 1.5 km away
    assert await engine.check_meetups(2, _pos(*CAFE, accuracy=900.0)) == []  # too vague
    assert await engine.check_meetups(3, _pos(*CAFE)) == []  # Carol is not invited
    assert await engine.check_meetups(2, _pos(48.8570, 2.3525)) == [meetup["id"]]
    assert _drain(alice) == [{"type": "meetups_changed", "id": meetup["id"]}]
    assert await engine.check_meetups(2, _pos(*CAFE)) == []
    listed = (await client.get("/meetups", headers=auth(tokens["alice"]))).json()
    assert listed[0]["arrived_ids"] == [2]


async def test_passing_by_long_before_the_time_is_not_arriving(client, tokens):
    later = iso(utcnow() + timedelta(hours=6))
    await client.post("/meetups", headers=auth(tokens["alice"]), json=_body(meet_at=later))
    assert await engine.check_meetups(2, _pos(*CAFE)) == []
    assert len(await engine.check_meetups(2, _pos(*CAFE), now=utcnow() + timedelta(hours=5))) == 1


async def test_a_meetup_disappears_three_hours_after_its_time(client, tokens):
    await client.post("/meetups", headers=auth(tokens["alice"]),
                      json=_body(meet_at=iso(utcnow() - timedelta(minutes=30))))
    assert len((await client.get("/meetups", headers=auth(tokens["bob"]))).json()) == 1
    assert await engine.check_meetups(2, _pos(*CAFE), now=utcnow() + timedelta(hours=3)) == []
