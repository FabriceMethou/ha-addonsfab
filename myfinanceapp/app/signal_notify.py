"""
Sends the in-app alerts to Signal too, through a signal-cli-rest-api server
(https://github.com/bbernhard/signal-cli-rest-api) that the user hosts.

The server is linked to a Signal account (a phone number). Messages go out as
that account. Sent to the account's own number they would be a silent sync
to "Note to Self"; `notify_self` makes them a normal message there too, so
the account owner's phone rings like everyone else's.

What is sent is the `notifications` table: each alert once, when Signal is on.
An alert waits if the server cannot be reached and goes at the next try, but
nothing older than a day is sent, and nothing from before Signal was turned on.
"""
import json
import logging
import re
import threading
from datetime import datetime, timedelta, timezone
from typing import Dict, List, Optional

import requests

logger = logging.getLogger(__name__)

PREF_URL = 'signal_url'
PREF_NUMBER = 'signal_number'
PREF_RECIPIENTS = 'signal_recipients'
PREF_ENABLED = 'signal_enabled'
PREF_SINCE = 'signal_since'
PREF_STATUS = 'signal_last_status'

TIMEOUT_SECONDS = 15
MAX_AGE = timedelta(days=1)

NUMBER = re.compile(r'^\+[1-9]\d{5,14}$')
GROUP = re.compile(r'^group\.[A-Za-z0-9+/=_-]+$')

_deliver_lock = threading.Lock()


class SignalError(Exception):
    """A send that failed, said in words the settings page can show."""


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _sqlite_time(moment: datetime) -> str:
    """The format of SQLite's CURRENT_TIMESTAMP (UTC), for comparisons."""
    return moment.astimezone(timezone.utc).strftime('%Y-%m-%d %H:%M:%S')


def valid_recipient(value: str) -> bool:
    return bool(NUMBER.match(value) or GROUP.match(value))


def get_settings(db) -> Dict:
    try:
        recipients = json.loads(db.get_preference(PREF_RECIPIENTS, '[]') or '[]')
    except ValueError:
        recipients = []
    try:
        status = json.loads(db.get_preference(PREF_STATUS, '') or 'null')
    except ValueError:
        status = None
    return {
        'enabled': db.get_preference(PREF_ENABLED, 'false') == 'true',
        'url': db.get_preference(PREF_URL, ''),
        'number': db.get_preference(PREF_NUMBER, ''),
        'recipients': recipients,
        'last_status': status,
    }


def save_settings(db, url: str, number: str, recipients: List[str], enabled: bool) -> Dict:
    was_enabled = get_settings(db)['enabled']
    db.set_preference(PREF_URL, url.strip().rstrip('/'))
    db.set_preference(PREF_NUMBER, number.strip())
    db.set_preference(PREF_RECIPIENTS, json.dumps([r.strip() for r in recipients]))
    db.set_preference(PREF_ENABLED, 'true' if enabled else 'false')
    if enabled and not was_enabled:
        # Alerts from before this moment are not sent: turning Signal on
        # must not flood the phones with old news.
        db.set_preference(PREF_SINCE, _sqlite_time(_now()))
    return get_settings(db)


def _record(db, ok: bool, error: Optional[str] = None):
    db.set_preference(PREF_STATUS, json.dumps({
        'at': _now().isoformat(timespec='seconds'), 'ok': ok, 'error': error}))


def send(settings: Dict, text: str) -> None:
    """Send one message. Raises SignalError with a readable reason."""
    url, number, recipients = settings['url'], settings['number'], settings['recipients']
    if not url or not number or not recipients:
        raise SignalError("Fill in the server address, the Signal number and who receives the messages")
    try:
        response = requests.post(f"{url}/v2/send", timeout=TIMEOUT_SECONDS, json={
            'message': text, 'number': number, 'recipients': recipients,
            'notify_self': True})
    except requests.exceptions.Timeout:
        raise SignalError(f"The Signal server at {url} did not answer in {TIMEOUT_SECONDS} seconds")
    except requests.exceptions.RequestException:
        raise SignalError(f"Cannot reach the Signal server at {url}. Is it running, and is the address right?")
    if response.status_code >= 400:
        try:
            detail = response.json().get('error') or response.text
        except ValueError:
            detail = response.text
        raise SignalError(f"The Signal server refused the message: {str(detail).strip()[:300]}")


def format_alert(note: Dict) -> str:
    return f"MyFinance · {note['title']}\n{note['message']}"


def deliver_pending(db) -> int:
    """Send the alerts not sent yet. Returns how many went out.

    Stops at the first failure, so the order is kept and the rest wait for the
    next try. Two callers at once would send twice: the second one just leaves.
    """
    settings = get_settings(db)
    if not settings['enabled']:
        return 0
    if not _deliver_lock.acquire(blocking=False):
        return 0
    try:
        since = max(db.get_preference(PREF_SINCE, '') or '', _sqlite_time(_now() - MAX_AGE))
        sent = 0
        for note in db.get_unsent_signal_notifications(since):
            try:
                send(settings, format_alert(note))
            except SignalError as e:
                _record(db, False, str(e))
                logger.warning("Signal: %s", e)
                return sent
            db.mark_signal_sent(note['id'])
            sent += 1
        if sent:
            _record(db, True)
        return sent
    finally:
        _deliver_lock.release()


def deliver_in_background(db) -> None:
    """For request handlers: never make the page wait on the Signal server."""
    threading.Thread(target=lambda: _safe_deliver(db), daemon=True, name="signal-send").start()


def _safe_deliver(db):
    try:
        deliver_pending(db)
    except Exception as e:
        logger.warning("Signal delivery failed: %s", e)
