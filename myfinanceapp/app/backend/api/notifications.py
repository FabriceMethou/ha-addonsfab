"""
In-app notifications: what the bell in the top bar shows.

Reading the list runs the budget check first. The website asks again after
every change it makes, so an alert appears straight after the line that
caused it, typed, edited or imported.
"""
import logging
import os
import sys
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

sys.path.append(os.path.dirname(os.path.dirname(os.path.dirname(__file__))))

import budget_alerts
import savings_goals
import signal_notify
from api.auth import get_current_user, User
from deps import lazy_db

logger = logging.getLogger(__name__)
router = APIRouter()
db = lazy_db   # built on first use; see backend/deps.py


def _username(user: Optional[User]) -> str:
    return getattr(user, 'username', None) or ''


class MarkRead(BaseModel):
    #: Leave out to mark everything read.
    ids: Optional[List[int]] = None


@router.get("/")
def list_notifications(limit: int = 20, current_user: User = Depends(get_current_user)):
    try:
        if budget_alerts.check_budgets(db):
            signal_notify.deliver_in_background(db)
    except Exception as e:
        # A failed check must not hide the alerts already there.
        logger.warning("Budget alert check failed: %s", e)
    try:
        # Savings goals (2.42.0): the monthly put-aside, reminders, reached.
        if any(savings_goals.check(db).values()):
            signal_notify.deliver_in_background(db)
    except Exception as e:
        logger.warning("Savings goal check failed: %s", e)
    username = _username(current_user)
    return {
        "notifications": db.get_notifications(username, max(1, min(limit, 100))),
        "unread": db.count_unread_notifications(username),
    }


@router.post("/read")
def mark_read(body: MarkRead, current_user: User = Depends(get_current_user)):
    db.mark_notifications_read(_username(current_user), body.ids)
    return {"unread": db.count_unread_notifications(_username(current_user))}


# ── Signal ────────────────────────────────────────────────────────────────────

class SignalSettings(BaseModel):
    enabled: bool = False
    #: The signal-cli-rest-api server, e.g. http://truenas.local:8080
    url: str = ''
    #: The Signal account the server is linked to, e.g. +4915112345678
    number: str = ''
    #: Phone numbers (+49...) or Signal groups (group.xxx)
    recipients: List[str] = []


def _admin(user: Optional[User]):
    # The tests run without a user; a phone key is never an admin.
    if user is not None and not user.is_admin:
        raise HTTPException(status_code=403, detail="Only an administrator can change the Signal settings")


def _check(settings: SignalSettings):
    url = settings.url.strip()
    if url and not url.startswith(("http://", "https://")):
        raise HTTPException(status_code=400, detail="The server address starts with http:// or https://")
    if settings.number.strip() and not signal_notify.NUMBER.match(settings.number.strip()):
        raise HTTPException(status_code=400, detail="The Signal number is written with its country code, e.g. +4915112345678")
    bad = [r for r in settings.recipients if not signal_notify.valid_recipient(r.strip())]
    if bad:
        raise HTTPException(status_code=400, detail=f"Not a phone number (+49...) or a Signal group: {', '.join(bad)}")
    if settings.enabled and not (url and settings.number.strip() and settings.recipients):
        raise HTTPException(status_code=400, detail="Fill in the server address, the Signal number and who receives the messages before turning Signal on")


@router.get("/signal")
def get_signal(current_user: User = Depends(get_current_user)):
    return signal_notify.get_settings(db)


@router.put("/signal")
def put_signal(settings: SignalSettings, current_user: User = Depends(get_current_user)):
    _admin(current_user)
    _check(settings)
    return signal_notify.save_settings(db, settings.url, settings.number,
                                       settings.recipients, settings.enabled)


@router.post("/signal/test")
def test_signal(settings: SignalSettings, current_user: User = Depends(get_current_user)):
    """Send a test message with the settings on the page, saved or not."""
    _admin(current_user)
    _check(settings)
    try:
        signal_notify.send({'url': settings.url.strip().rstrip('/'), 'number': settings.number.strip(),
                            'recipients': [r.strip() for r in settings.recipients]},
                           "MyFinance · Test message\nSignal works: budget alerts will arrive here.")
    except signal_notify.SignalError as e:
        raise HTTPException(status_code=400, detail=str(e))
    return {"message": "Test message sent"}
