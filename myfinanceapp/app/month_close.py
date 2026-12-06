"""
Month close (2.48.0): closing last month together, then its review on Signal.

A month is closed when
- every account that gets a bank statement (chosen in Notifications › Month
  close; by default the current and savings accounts) has a check that agreed
  with the bank ("Mark as checked" on Import bank statement: a
  `balance_validations` row with `is_match`) dated on or after the month's
  last day, and
- each person on the list (by default every active sign-in) ticked "I've
  added all my lines" for that month (`month_close_ticks`).

What runs by itself, from the hourly check (budget_alerts.run_forever), and
right after a tick or a stamp:
- from the 3rd of the month, and every 3 days until the month is closed, a
  reminder under the bell (and on Signal) saying what is left;
- once it is closed, the month's review, once: a short text built from
  review.py (the same figures as Reports › Review) and a link to that page.

Always last month: on the 3rd of January it is December, whatever happened to
November. The keys in `notifications` (kind 'month_close') are what stop a
message coming twice, restarts included.
"""
import json
import logging
from datetime import date, timedelta
from typing import Any, Dict, List, Optional

logger = logging.getLogger(__name__)

KIND = 'month_close'
FIRST_REMINDER_DAY = 3
REMIND_EVERY_DAYS = 3

PREF_ENABLED = 'month_close_enabled'
PREF_ACCOUNTS = 'month_close_accounts'   # JSON list of account ids; unset = the default
PREF_PEOPLE = 'month_close_people'       # JSON list of usernames; unset = every active user
PREF_APP_URL = 'app_url'                 # the address the app is opened at, for links in messages

#: Account types with a bank statement, unless the household chose otherwise.
DEFAULT_ACCOUNT_TYPES = ('checking', 'savings')


def month_to_close(today: date) -> str:
    """Last month, as YYYY-MM."""
    return (today.replace(day=1) - timedelta(days=1)).isoformat()[:7]


def month_end(month: str) -> str:
    year, number = int(month[:4]), int(month[5:7])
    first_of_next = date(year + (number == 12), number % 12 + 1, 1)
    return (first_of_next - timedelta(days=1)).isoformat()


def month_label(month: str) -> str:
    return date(int(month[:4]), int(month[5:7]), 1).strftime('%B %Y')


def _json_list(db, key: str) -> Optional[list]:
    raw = db.get_preference(key, '')
    if not raw:
        return None
    try:
        value = json.loads(raw)
    except ValueError:
        return None
    return value if isinstance(value, list) else None


# ── settings ──────────────────────────────────────────────────────────────────

def active_usernames(db) -> List[str]:
    """Everyone who can sign in. The users table belongs to auth.py, in the
    same file; a test database may not have it."""
    with db.db_connection(commit=False) as conn:
        if not conn.execute("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'users'").fetchone():
            return []
        rows = conn.execute("SELECT username FROM users WHERE is_active = 1 ORDER BY username").fetchall()
    return [r['username'] for r in rows]


def get_settings(db) -> Dict[str, Any]:
    accounts = _json_list(db, PREF_ACCOUNTS)
    people = _json_list(db, PREF_PEOPLE)
    return {
        'enabled': db.get_preference(PREF_ENABLED, 'true') == 'true',
        # None: the default (current and savings accounts / every active user).
        'account_ids': [int(a) for a in accounts] if accounts is not None else None,
        'usernames': [str(p) for p in people] if people is not None else None,
        'app_url': db.get_preference(PREF_APP_URL, ''),
    }


def save_settings(db, enabled: bool, account_ids: Optional[List[int]],
                  usernames: Optional[List[str]], app_url: str) -> Dict[str, Any]:
    db.set_preference(PREF_ENABLED, 'true' if enabled else 'false')
    db.set_preference(PREF_ACCOUNTS, '' if account_ids is None else json.dumps(account_ids))
    db.set_preference(PREF_PEOPLE, '' if usernames is None else json.dumps(usernames))
    db.set_preference(PREF_APP_URL, app_url.strip().rstrip('/'))
    return get_settings(db)


def _accounts(db, settings: Dict[str, Any], month: str) -> List[Dict[str, Any]]:
    """The accounts to stamp for this month: never one opened after it."""
    end = month_end(month)
    chosen = settings['account_ids']
    found = []
    for account in db.get_accounts():
        if chosen is None:
            if account.get('account_type') not in DEFAULT_ACCOUNT_TYPES:
                continue
        elif account['id'] not in chosen:
            continue
        if (account.get('opening_date') or '')[:10] > end:
            continue
        found.append(account)
    return found


def _people(db, settings: Dict[str, Any]) -> List[str]:
    active = active_usernames(db)
    if settings['usernames'] is None:
        return active
    # Someone removed since keeps no month open.
    return [u for u in settings['usernames'] if u in active]


# ── state ─────────────────────────────────────────────────────────────────────

def _last_stamp(db, account_id: int) -> Optional[str]:
    with db.db_connection(commit=False) as conn:
        row = conn.execute("""
            SELECT MAX(validation_date) AS day FROM balance_validations
             WHERE account_id = ? AND is_match = 1
        """, (account_id,)).fetchone()
    return (row['day'] or '')[:10] or None


def _ticks(db, month: str) -> Dict[str, str]:
    with db.db_connection(commit=False) as conn:
        rows = conn.execute("SELECT username, ticked_at FROM month_close_ticks WHERE month = ?",
                            (month,)).fetchall()
    return {r['username']: r['ticked_at'] for r in rows}


def set_tick(db, month: str, username: str, done: bool) -> None:
    with db.db_connection(commit=True) as conn:
        if done:
            conn.execute("INSERT OR IGNORE INTO month_close_ticks (month, username) VALUES (?, ?)",
                         (month, username))
        else:
            conn.execute("DELETE FROM month_close_ticks WHERE month = ? AND username = ?",
                         (month, username))


def _sent(db, key: str) -> Optional[str]:
    with db.db_connection(commit=False) as conn:
        row = conn.execute("SELECT created_at FROM notifications WHERE kind = ? AND period_key = ?",
                           (KIND, key)).fetchone()
    return row['created_at'] if row else None


def status(db, today: Optional[date] = None, username: Optional[str] = None) -> Dict[str, Any]:
    """Where last month's close stands: what the dashboard card shows."""
    today = today or date.today()
    settings = get_settings(db)
    month = month_to_close(today)
    end = month_end(month)
    accounts = []
    for account in _accounts(db, settings, month):
        last = _last_stamp(db, account['id'])
        accounts.append({
            'id': account['id'],
            'name': account['name'],
            'bank': account.get('bank_name'),
            'owner': account.get('owner_name'),
            'last_check': last,
            'checked': bool(last and last >= end),
        })
    ticks = _ticks(db, month)
    people = [{'username': u, 'done': u in ticks, 'at': ticks.get(u)} for u in _people(db, settings)]
    has_work = bool(accounts or people)
    done = has_work and all(a['checked'] for a in accounts) and all(p['done'] for p in people)
    return {
        'enabled': settings['enabled'],
        'month': month,
        'label': month_label(month),
        'month_end': end,
        'reminders_from': today.replace(day=FIRST_REMINDER_DAY).isoformat(),
        'accounts': accounts,
        'people': people,
        'me': username,
        'me_on_list': bool(username) and any(p['username'] == username for p in people),
        'has_work': has_work,
        'done': done,
        'review_sent_at': _sent(db, f"review-{month}"),
    }


# ── messages ──────────────────────────────────────────────────────────────────

def _notify_once(db, key: str, title: str, message: str, link: str) -> Optional[int]:
    """An alert under the bell (and on Signal), once per key."""
    with db.db_connection(commit=True) as conn:
        if conn.execute("SELECT 1 FROM notifications WHERE kind = ? AND period_key = ?",
                        (KIND, key)).fetchone():
            return None
        cursor = conn.execute("""
            INSERT INTO notifications (kind, budget_id, period_key, level, title, message, link)
            VALUES (?, NULL, ?, 0, ?, ?, ?)
        """, (KIND, key, title, message, link))
        return cursor.lastrowid


def _join(names: List[str]) -> str:
    return names[0] if len(names) == 1 else f"{', '.join(names[:-1])} and {names[-1]}"


def reminder_text(state: Dict[str, Any]) -> str:
    left = []
    accounts = [a['name'] for a in state['accounts'] if not a['checked']]
    if accounts:
        left.append(f"import the bank statement of {_join(accounts)} and mark it as checked")
    people = [p['username'] for p in state['people'] if not p['done']]
    if people:
        left.append(f"{_join(people)}: add any missing lines, then tick "
                    f"\"I've added all my lines\" on the dashboard")
    return "Still to do: " + "; ".join(left) + "."


def _money(amount: float, currency: str, sign: bool = False) -> str:
    text = f"{abs(amount):,.2f} {currency}"
    if sign:
        return ('+' if amount > 0 else '−' if amount < 0 else '') + text
    return ('−' if amount < 0 else '') + text


def review_text(db, month: str, app_url: str = '', today: Optional[date] = None) -> str:
    """The month's review in a few lines: the figures of Reports › Review."""
    import review
    data = review.review(db, int(month[:4]), int(month[5:7]), None, today=today)
    cur = data['currency']
    totals = data['totals']
    lines = []
    if not totals['lines']:
        lines.append("No income or spending lines this month.")
    else:
        lines.append(f"Money in: {_money(totals['income'], cur)}")
        lines.append(f"Money out: {_money(totals['expenses'], cur)}")
        rate = f" ({totals['savings_rate']:.0f}% of money in)" if totals['savings_rate'] is not None else ''
        lines.append(f"Saved: {_money(totals['savings'], cur)}{rate}")
        previous = data['compared'].get('previous')
        if previous and previous.get('lines'):
            lines.append(f"Money out compared with {previous['label']}: "
                         f"{_money(totals['expenses'] - previous['expenses'], cur, sign=True)}")
    changes = data['changes']['up'][:2] + data['changes']['down'][:2]
    if changes:
        lines.append("Changed most: " + ", ".join(
            f"{c['category']} {_money(c['difference'], cur, sign=True)}" for c in changes))
    unusual = data['unusual']['lines'][:3]
    if unusual:
        lines.append("Unusual: " + ", ".join(
            f"{u['recipient'] or u['category'] or 'a purchase'} {_money(u['amount'], cur)}" for u in unusual))
    worth = data['net_worth']['change']
    lines.append(f"Net worth: {_money(worth, cur, sign=True)}")
    lines.append(f"Full review: {app_url}/reports" if app_url
                 else "Full review: Reports › Review in MyFinance")
    return "\n".join(lines)


def check(db, today: Optional[date] = None) -> Dict[str, int]:
    """The reminder that is due, or the review once the month is closed."""
    today = today or date.today()
    done = {'reminders': 0, 'review': 0}
    settings = get_settings(db)
    if not settings['enabled']:
        return done
    state = status(db, today)
    if not state['has_work']:
        return done
    month, label = state['month'], state['label']
    if state['done']:
        if state['review_sent_at']:
            return done
        if _notify_once(db, f"review-{month}", f"{label}: the monthly review",
                        review_text(db, month, settings['app_url'], today), '/reports'):
            done['review'] += 1
        return done
    if today.day < FIRST_REMINDER_DAY:
        return done
    window = (today.day - FIRST_REMINDER_DAY) // REMIND_EVERY_DAYS
    if _notify_once(db, f"remind-{month}-{window}", f"Time to close {label}",
                    reminder_text(state), '/'):
        done['reminders'] += 1
    return done


def check_and_send(db) -> None:
    """For request handlers: check now, and send what came of it to Signal
    without making the page wait."""
    try:
        if any(check(db).values()):
            import signal_notify
            signal_notify.deliver_in_background(db)
    except Exception as e:
        logger.warning("Month close check failed: %s", e)
