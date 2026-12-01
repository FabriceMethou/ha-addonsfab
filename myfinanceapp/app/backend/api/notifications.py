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

from fastapi import APIRouter, Depends
from pydantic import BaseModel

sys.path.append(os.path.dirname(os.path.dirname(os.path.dirname(__file__))))

import budget_alerts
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
        budget_alerts.check_budgets(db)
    except Exception as e:
        # A failed check must not hide the alerts already there.
        logger.warning("Budget alert check failed: %s", e)
    username = _username(current_user)
    return {
        "notifications": db.get_notifications(username, max(1, min(limit, 100))),
        "unread": db.count_unread_notifications(username),
    }


@router.post("/read")
def mark_read(body: MarkRead, current_user: User = Depends(get_current_user)):
    db.mark_notifications_read(_username(current_user), body.ids)
    return {"unread": db.count_unread_notifications(_username(current_user))}
