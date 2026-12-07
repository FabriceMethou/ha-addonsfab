"""Start, extend or end this phone's bubble (P1); see app/bubbles.py."""
from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from app import bubbles, engine
from app.auth import require_session

router = APIRouter()


class BubbleIn(BaseModel):
    hours: int = Field(..., ge=1, le=bubbles.MAX_HOURS)


@router.put("/bubble")
async def start_bubble(body: BubbleIn, session: dict = Depends(require_session)) -> dict:
    device_id = session["traccar_device_id"]
    bubble = await bubbles.start(device_id, body.hours)
    await engine.announce_bubble(device_id, bubble["until"])
    return {"bubble_until": bubble["until"]}


@router.delete("/bubble", status_code=204)
async def end_bubble(session: dict = Depends(require_session)) -> None:
    device_id = session["traccar_device_id"]
    if await bubbles.end(device_id):
        await engine.announce_bubble(device_id, None)
