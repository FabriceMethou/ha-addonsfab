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


class CloseSettings(BaseModel):
    enabled: bool = True
    #: None: the current and savings accounts.
    account_ids: Optional[List[int]] = None
    #: None: everyone who can sign in.
    usernames: Optional[List[str]] = None
    #: The address MyFinance is opened at, for the link in the review.
    app_url: str = ''


@router.get("/")
def get_status(current_user: User = Depends(get_current_user)):
    return month_close.status(db, username=_username(current_user))


@router.post("/tick")
def tick(body: Tick, current_user: User = Depends(get_current_user)):
    username = _username(current_user)
    if not username:
        raise HTTPException(status_code=400, detail="Sign in to tick your lines")
    month = month_close.month_to_close(date.today())
    if body.month != month:
        raise HTTPException(status_code=400,
                            detail=f"Only {month_close.month_label(month)} can be closed now. Reload the page.")
    state = month_close.status(db, username=username)
    if not state['me_on_list']:
        raise HTTPException(status_code=400,
                            detail="You are not on the month close list (Notifications › Month close)")
    if not body.done and state['review_sent_at']:
        raise HTTPException(status_code=400,
                            detail=f"{state['label']} is closed and its review was sent")
    month_close.set_tick(db, month, username, body.done)
    # The last tick sends the review straight away.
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
    if body.account_ids is not None:
        known = {a['id'] for a in db.get_accounts()}
        unknown = [i for i in body.account_ids if i not in known]
        if unknown:
            raise HTTPException(status_code=400, detail=f"Unknown accounts: {unknown}")
    if body.usernames is not None:
        active = set(month_close.active_usernames(db))
        unknown = [u for u in body.usernames if u not in active]
        if unknown:
            raise HTTPException(status_code=400, detail=f"Nobody signs in as {', '.join(unknown)}")
    saved = month_close.save_settings(db, body.enabled, body.account_ids, body.usernames, url)
    month_close.check_and_send(db)
    return saved
