"""Quick notes (study idea P3): one tap sends a short message to one person.

Only the chosen person receives it, over the live connection. A phone that
is offline gets it when its connection comes back, within half an hour;
notes are not kept after that, nor shown to anyone else.
"""
from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from app.alerts import display_name
from app.auth import require_session
from app.authz import visible_device_ids
from app.broadcast import bus
from app.database import iso, utcnow

router = APIRouter()

KEEP_FOR = timedelta(minutes=30)
_waiting: dict[int, list[dict]] = {}


class NoteIn(BaseModel):
    device_id: int
    text: str = Field(..., min_length=1, max_length=120)


@router.post("/notes", status_code=204)
async def send_note(body: NoteIn, session: dict = Depends(require_session)) -> None:
    sender = session["traccar_device_id"]
    if body.device_id == sender or body.device_id not in await visible_device_ids(session):
        raise HTTPException(status_code=404, detail="Not in your circles")
    note = {"type": "note", "device_id": sender, "from_name": await display_name(sender),
            "text": body.text.strip(), "created_at": iso(utcnow())}
    delivered = await bus.publish_to(note, {body.device_id})
    if not delivered:
        _waiting.setdefault(body.device_id, []).append(note)


def take_waiting(device_id: int) -> list[dict]:
    """Notes sent while [device_id] was offline, still recent enough to matter."""
    cutoff = iso(utcnow() - KEEP_FOR)
    return [n for n in _waiting.pop(device_id, []) if n["created_at"] >= cutoff]


def clear() -> None:
    _waiting.clear()
