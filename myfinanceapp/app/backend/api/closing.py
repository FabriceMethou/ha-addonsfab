"""
Month close (2.48.0): the dashboard card, each person's "I've added all my
lines" tick, and its settings (Notifications page). The rules are in
app/month_close.py.
"""
import logging
import os
import re
import sys
from datetime import date
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

sys.path.append(os.path.dirname(os.path.dirname(os.path.dirname(__file__))))

import month_close
from api.auth import get_current_user, User
from deps import lazy_db

logger = logging.getLogger(__name__)
router = APIRouter()
db = lazy_db   # built on first use; see backend/deps.py


def _username(user: Optional[User]) -> Optional[str]:
    return getattr(user, 'username', None) or None


class Tick(BaseModel):
    #: The month the card showed (YYYY-MM): a tick never lands on another one.
    month: str
    done: bool = True


class AccountCheck(BaseModel):
    month: str
    account_id: int
    done: bool = True


class CloseSettings(BaseModel):
    enabled: bool = True
    #: None: the current and savings accounts.
    account_ids: Optional[List[int]] = None
    #: Of those, the ones checked by hand ("I've checked it"), not with a statement.
    manual_account_ids: List[int] = []
    #: None: everyone who can sign in.
    usernames: Optional[List[str]] = None
    #: The address MyFinance is opened at, for the link in the review.
    app_url: str = ''
    #: The reminders: on or stopped, their first day, how often, paused until.
    reminders: bool = True
    start_day: int = month_close.FIRST_REMINDER_DAY
    every_days: int = month_close.REMIND_EVERY_DAYS
    paused_until: Optional[str] = None


@router.get("/")
def get_status(current_user: User = Depends(get_current_user)):
    return month_close.status(db, username=_username(current_user))


def _open_month(body_month: str, username: Optional[str], done: bool):
    """The month a tick may change, and where it stands; refuses the others."""
    if not username:
        raise HTTPException(status_code=400, detail="Sign in to tick")
    month = month_close.month_to_close(date.today())
    if body_month != month:
        raise HTTPException(status_code=400,
                            detail=f"Only {month_close.month_label(month)} can be closed now. Reload the page.")
    state = month_close.status(db, username=username)
    if not done and state['review_sent_at']:
        raise HTTPException(status_code=400,
                            detail=f"{state['label']} is closed and its review was sent")
    return month, state


@router.post("/tick")
def tick(body: Tick, current_user: User = Depends(get_current_user)):
    username = _username(current_user)
    month, state = _open_month(body.month, username, body.done)
    if not state['me_on_list']:
        raise HTTPException(status_code=400,
                            detail="You are not on the month close list (Notifications › Month close)")
    month_close.set_tick(db, month, username, body.done)
    # The last tick sends the review straight away.
    month_close.check_and_send(db)
    return month_close.status(db, username=username)


@router.post("/account-check")
def account_check(body: AccountCheck, current_user: User = Depends(get_current_user)):
    """ "I've checked it" on an account checked by hand. Anyone may say it."""
    username = _username(current_user)
    month, state = _open_month(body.month, username, body.done)
    account = next((a for a in state['accounts'] if a['id'] == body.account_id), None)
    if not account or not account['manual']:
        raise HTTPException(status_code=400,
                            detail="This account is checked with its bank statement, on Import bank statement")
    month_close.set_account_check(db, month, body.account_id, username, body.done)
    month_close.check_and_send(db)
    return month_close.status(db, username=username)


@router.get("/settings")
def get_settings(current_user: User = Depends(get_current_user)):
    return {
        **month_close.get_settings(db),
        # What the choices are made from.
        'accounts': [{'id': a['id'], 'name': a['name'], 'type': a.get('account_type'),
                      'owner': a.get('owner_name'), 'bank': a.get('bank_name'),
                      'default': a.get('account_type') in month_close.DEFAULT_ACCOUNT_TYPES}
                     for a in db.get_accounts()],
        'people': month_close.active_usernames(db),
    }


@router.put("/settings")
def put_settings(body: CloseSettings, current_user: User = Depends(get_current_user)):
    # The tests run without a user; a phone key is never an admin.
    if current_user is not None and not current_user.is_admin:
        raise HTTPException(status_code=403, detail="Only an administrator can change the month close")
    url = body.app_url.strip()
    if url and not re.match(r'^https?://[^\s/]+', url):
        raise HTTPException(status_code=400, detail="The address starts with http:// or https://")
    known = {a['id'] for a in db.get_accounts()}
    if body.account_ids is not None or body.manual_account_ids:
        unknown = [i for i in (body.account_ids or []) + body.manual_account_ids if i not in known]
        if unknown:
            raise HTTPException(status_code=400, detail=f"Unknown accounts: {unknown}")
    if body.usernames is not None:
        active = set(month_close.active_usernames(db))
        unknown = [u for u in body.usernames if u not in active]
        if unknown:
            raise HTTPException(status_code=400, detail=f"Nobody signs in as {', '.join(unknown)}")
    if not 1 <= body.start_day <= month_close.LAST_START_DAY:
        raise HTTPException(status_code=400,
                            detail=f"The reminders start on a day from 1 to {month_close.LAST_START_DAY}")
    if not 1 <= body.every_days <= month_close.MAX_EVERY_DAYS:
        raise HTTPException(status_code=400,
                            detail=f"Remind every 1 to {month_close.MAX_EVERY_DAYS} days")
    paused = (body.paused_until or '').strip() or None
    if paused:
        try:
            date.fromisoformat(paused)
        except ValueError:
            raise HTTPException(status_code=400, detail="Pause until a date (YYYY-MM-DD)")
    chosen = body.account_ids
    manual = [i for i in body.manual_account_ids
              if chosen is None or i in chosen]
    saved = month_close.save_settings(
        db, enabled=body.enabled, account_ids=chosen, usernames=body.usernames, app_url=url,
        manual_account_ids=manual, reminders=body.reminders, start_day=body.start_day,
        every_days=body.every_days, paused_until=paused)
    month_close.check_and_send(db)
    return saved
