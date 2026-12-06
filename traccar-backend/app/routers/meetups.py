"""Meet-ups (study idea P5): "Lunch at Grandma's, 12:30" sent to chosen people.

The person who sets one up chooses the point, the time, an optional note and
who is invited, among the people in their circles. Only they and the
invited people see it. Each phone hears "meetups_changed" on its live
connection and fetches the list again; the server marks who has arrived
(engine.check_meetups). A meet-up disappears three hours after its time, or
when the person who set it up ends it.
"""
from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from app import engine
from app.alerts import display_name
from app.auth import require_session
from app.authz import visible_device_ids
from app.broadcast import bus
from app.database import create_meetup, end_meetup, get_meetup, iso, list_open_meetups, utcnow

router = APIRouter()

SHOWN_AFTER_TIME = engine.MEETUP_SHOWN_AFTER
EARLIEST = timedelta(hours=1)  # a time a little in the past: "we're meeting now"
LATEST = timedelta(days=14)
MAX_PEOPLE = 20


class MeetupIn(BaseModel):
    name: str = Field(..., min_length=1, max_length=60)
    latitude: float = Field(..., ge=-90, le=90)
    longitude: float = Field(..., ge=-180, le=180)
    meet_at: str
    note: str | None = Field(None, max_length=200)
    device_ids: list[int] = Field(..., min_length=1, max_length=MAX_PEOPLE)


def participants(meetup: dict) -> set[int]:
    return {meetup["creator_id"], *meetup["device_ids"]}


async def open_meetups_for(device_id: int) -> list[dict]:
    return [m for m in await list_open_meetups(utcnow() - SHOWN_AFTER_TIME)
            if device_id in participants(m)]


async def _public(meetup: dict) -> dict:
    return {
        "id": meetup["id"],
        "creator_id": meetup["creator_id"],
        "creator_name": await display_name(meetup["creator_id"]),
        "name": meetup["name"],
        "latitude": meetup["latitude"],
        "longitude": meetup["longitude"],
        "meet_at": meetup["meet_at"],
        "note": meetup["note"],
        "device_ids": meetup["device_ids"],
        "arrived_ids": meetup["arrived_ids"],
    }


async def announce(meetup: dict) -> None:
    await bus.publish_to({"type": "meetups_changed", "id": meetup["id"]}, participants(meetup))


@router.get("/meetups")
async def get_meetups(session: dict = Depends(require_session)) -> list[dict]:
    return [await _public(m) for m in await open_meetups_for(session["traccar_device_id"])]


@router.post("/meetups", status_code=201)
async def post_meetup(body: MeetupIn, session: dict = Depends(require_session)) -> dict:
    creator = session["traccar_device_id"]
    invited = set(body.device_ids) - {creator}
    if not invited or not invited <= await visible_device_ids(session):
        raise HTTPException(status_code=404, detail="Not in your circles")
    meet_at = engine.parse_time(body.meet_at)
    now = utcnow()
    if meet_at is None or not now - EARLIEST <= meet_at <= now + LATEST:
        raise HTTPException(status_code=422, detail="Choose a time in the next two weeks")
    meetup = await create_meetup({
        "creator_id": creator, "name": body.name.strip(),
        "latitude": body.latitude, "longitude": body.longitude,
        "meet_at": iso(meet_at), "note": (body.note or "").strip() or None,
        "device_ids": sorted(invited),
    })
    await announce(meetup)
    return await _public(meetup)


@router.delete("/meetups/{meetup_id}", status_code=204)
async def delete_meetup(meetup_id: int, session: dict = Depends(require_session)) -> None:
    meetup = await get_meetup(meetup_id)
    if meetup is None or meetup["ended"] or meetup["creator_id"] != session["traccar_device_id"]:
        raise HTTPException(status_code=404, detail="No such meet-up")
    await end_meetup(meetup_id)
    await announce(meetup)
