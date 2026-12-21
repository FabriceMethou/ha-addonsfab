"""
Notifications from payment apps, collected by the phone app.

Step 1 of reading payments from the phone: the phone sends the text of what
Google Wallet, Samsung Wallet and Trade Republic show, and the server keeps it
as it came. Nothing is turned into a line yet: the real wording is collected
first, then read (step 2).

This is the one place a phone access key may write (see get_current_user):
it can add notifications here and nothing else.
"""
from datetime import datetime, timezone
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

import os
import sys
sys.path.append(os.path.dirname(os.path.dirname(os.path.dirname(__file__))))

import phone_reader
from api.auth import get_current_user, User
from deps import lazy_db

router = APIRouter()
db = lazy_db   # built on first use; see backend/deps.py

#: The apps whose notifications are collected, and how the page names them.
#: The phone asks for this list, so adding an app needs no new phone app.
PAYMENT_APPS = {
    'com.google.android.apps.walletnfcrel': 'Google Wallet',
    'com.samsung.android.spay': 'Samsung Wallet',
    'com.samsung.android.samsungpay.gear': 'Samsung Pay (watch)',
    'de.traderepublic.app': 'Trade Republic',
}



class CapturedItem(BaseModel):
    package: str = Field(max_length=200)
    title: Optional[str] = Field(None, max_length=2000)
    text: Optional[str] = Field(None, max_length=4000)
    big_text: Optional[str] = Field(None, max_length=4000)
    sub_text: Optional[str] = Field(None, max_length=2000)
    #: When the phone showed it, in milliseconds since 1970 (Android's postTime)
    posted_at: int
    #: The phone's own identifier for it, so a resend is not stored twice
    key: str = Field(max_length=500)


class CapturedBatch(BaseModel):
    items: List[CapturedItem] = Field(max_length=200)


def _admin(user: Optional[User]):
    if user is not None and not user.is_admin:
        raise HTTPException(status_code=403, detail="Only an administrator can see the collected notifications")


@router.get("/apps")
def payment_apps(current_user: User = Depends(get_current_user)):
    return {"apps": PAYMENT_APPS}


@router.post("/notifications")
def collect(batch: CapturedBatch, current_user: User = Depends(get_current_user)):
    stored = ignored = 0
    for item in batch.items:
        if item.package not in PAYMENT_APPS:
            # Only payment apps, whatever a phone sends.
            ignored += 1
            continue
        if phone_reader.is_noise(item.package, item.title, item.big_text or item.text):
            ignored += 1   # an advert or a card notice (2.75.2)
            continue
        posted = datetime.fromtimestamp(item.posted_at / 1000, tz=timezone.utc)
        if db.add_captured_notification({
            'username': getattr(current_user, 'username', '') or '',
            'device_key_id': getattr(current_user, 'device_key_id', None),
            'package': item.package,
            'title': item.title, 'text': item.text,
            'big_text': item.big_text, 'sub_text': item.sub_text,
            'posted_at': posted.strftime('%Y-%m-%d %H:%M:%S'),
            'phone_key': f"{item.key}|{item.posted_at}",
        }):
            stored += 1
    if stored:
        # Read at once (2.44.0): the proposals are ready for review.
        try:
            import phone_payments
            phone_payments.process_new(db)
        except Exception as e:   # never lose what the phone sent
            import logging
            logging.getLogger(__name__).warning("Reading phone notifications failed: %s", e)
    return {"stored": stored, "ignored": ignored}


@router.get("/notifications")
def list_collected(limit: int = 200, current_user: User = Depends(get_current_user)):
    _admin(current_user)
    items = db.get_captured_notifications(max(1, min(limit, 1000)))
    for item in items:
        item['app'] = PAYMENT_APPS.get(item['package'], item['package'])
    return {"notifications": items}


@router.delete("/notifications")
def delete_all(current_user: User = Depends(get_current_user)):
    _admin(current_user)
    return {"deleted": db.delete_captured_notifications()}


@router.delete("/notifications/{notification_id}")
def delete_one(notification_id: int, current_user: User = Depends(get_current_user)):
    _admin(current_user)
    return {"deleted": db.delete_captured_notifications(notification_id)}
