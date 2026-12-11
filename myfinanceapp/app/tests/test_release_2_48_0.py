"""
2.48.0: closing last month together, then its review.

- A month is closed when each account that gets a bank statement (current and
  savings accounts by default; cash and investment accounts left out) has a
  check that agreed with the bank dated on or after the month's last day, and
  each person on the list ticked "I've added all my lines".
- From the 3rd, and once every 3 days, a reminder says what is left; never
  before the 3rd, never twice in the same 3 days, never once it is closed.
- Once closed, the month's review goes once, with the figures of Reports ›
  Review and the link to it; the last tick (or stamp) sends it straight away.
- A tick lands only on last month, only for someone on the list, and cannot
  be taken back once the review went.

Run:
  cd app && JWT_SECRET_KEY=test PYTHONPATH=$PWD \
    $VENV/bin/python -m pytest tests/test_release_2_48_0.py -v
"""
from datetime import date

import pytest

import month_close
from api.auth import User, get_current_user
from tests.test_release_2_11_1 import add_account

TODAY = date.today()
MONTH = month_close.month_to_close(TODAY)
END = month_close.month_end(MONTH)


def add_users(db, *names):
    """The users table belongs to auth.py; the tests only need who is active."""
    with db.db_connection(commit=True) as conn:
        conn.execute("CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, "
                     "username TEXT UNIQUE, is_active BOOLEAN DEFAULT 1)")
        for name in names:
            conn.execute("INSERT INTO users (username) VALUES (?)", (name,))


def stamp(db, account, day, matches=True):
    db.add_balance_validation({'account_id': account, 'validation_date': day,
                               'system_balance': 100.0,
                               'actual_balance': 100.0 if matches else 90.0, 'notes': 'test'})


def sign_in(api, username, admin=False):
    api.app.dependency_overrides[get_current_user] = lambda: User(username=username, is_admin=admin)


def notes(db, prefix=''):
    with db.db_connection(commit=False) as conn:
        return [dict(r) for r in conn.execute(
            "SELECT * FROM notifications WHERE kind = 'month_close' AND period_key LIKE ? ORDER BY id",
            (prefix + '%',)).fetchall()]


@pytest.fixture
def household(api):
    add_users(api.db, 'fab', 'anna')
    current = add_account(api.db, name="Compte courant")
    savings = add_account(api.db, name="Livret A", account_type="savings")
    add_account(api.db, name="Wallet", account_type="cash")
    return {'current': current, 'savings': savings}


# ── the months ───────────────────────────────────────────────────────────────

def test_the_month_to_close_is_last_month():
    assert month_close.month_to_close(date(2026, 12, 6)) == '2026-11'
    assert month_close.month_to_close(date(2027, 1, 1)) == '2026-12'
    assert month_close.month_end('2026-02') == '2026-02-28'
    assert month_close.month_end('2028-02') == '2028-02-29'
    assert month_close.month_end('2026-12') == '2026-12-31'


# ── what the card shows ──────────────────────────────────────────────────────

def test_current_and_savings_accounts_and_every_person_by_default(api, household):
    state = api.get("/api/month-close/").json()
    assert state['month'] == MONTH
    assert [a['name'] for a in state['accounts']] == ["Compte courant", "Livret A"]
    assert [p['username'] for p in state['people']] == ['anna', 'fab']
    assert state['done'] is False and state['review_sent_at'] is None


def test_an_account_counts_once_stamped_up_to_the_last_day(api, household):
    stamp(api.db, household['current'], f"{MONTH}-15")
    stamp(api.db, household['savings'], END, matches=False)
    checked = {a['name']: a['checked'] for a in api.get("/api/month-close/").json()['accounts']}
    assert checked == {"Compte courant": False, "Livret A": False}
    stamp(api.db, household['current'], END)
    checked = {a['name']: a['checked'] for a in api.get("/api/month-close/").json()['accounts']}
    assert checked == {"Compte courant": True, "Livret A": False}


def test_an_account_opened_after_the_month_is_left_out(api, household):
    add_account(api.db, name="New", opening_date=TODAY.replace(day=1).isoformat())
    names = [a['name'] for a in api.get("/api/month-close/").json()['accounts']]
    assert "New" not in names


def test_settings_choose_the_accounts_and_people(api, household):
    sign_in(api, 'fab', admin=True)
    response = api.put("/api/month-close/settings", json={
        'account_ids': [household['savings']], 'usernames': ['fab'],
        'app_url': 'https://finance.example.org/'})
    assert response.status_code == 200, response.text
    assert response.json()['app_url'] == 'https://finance.example.org'
    state = api.get("/api/month-close/").json()
    assert [a['name'] for a in state['accounts']] == ["Livret A"]
    assert [p['username'] for p in state['people']] == ['fab']


def test_settings_are_for_administrators_and_checked(api, household):
    sign_in(api, 'anna')
    assert api.put("/api/month-close/settings", json={}).status_code == 403
    sign_in(api, 'fab', admin=True)
    assert api.put("/api/month-close/settings", json={'usernames': ['bob']}).status_code == 400
    assert api.put("/api/month-close/settings", json={'account_ids': [999]}).status_code == 400
    assert api.put("/api/month-close/settings", json={'app_url': 'finance.local'}).status_code == 400


# ── ticks ────────────────────────────────────────────────────────────────────

def test_each_person_ticks_their_own_lines(api, household):
    sign_in(api, 'anna')
    state = api.post("/api/month-close/tick", json={'month': MONTH}).json()
    assert {p['username']: p['done'] for p in state['people']} == {'anna': True, 'fab': False}
    state = api.post("/api/month-close/tick", json={'month': MONTH, 'done': False}).json()
    assert not any(p['done'] for p in state['people'])


def test_a_tick_lands_only_on_last_month_and_for_someone_on_the_list(api, household):
    sign_in(api, 'anna')
    response = api.post("/api/month-close/tick", json={'month': '2020-01'})
    assert response.status_code == 400 and "Reload" in response.json()['detail']
    sign_in(api, 'fab', admin=True)
    api.put("/api/month-close/settings", json={'usernames': ['fab']})
    sign_in(api, 'anna')
    assert api.post("/api/month-close/tick", json={'month': MONTH}).status_code == 400


def test_the_last_tick_sends_the_review_once(api, household):
    stamp(api.db, household['current'], END)
    stamp(api.db, household['savings'], END)
    sign_in(api, 'fab')
    api.post("/api/month-close/tick", json={'month': MONTH})
    assert notes(api.db, 'review') == []
    sign_in(api, 'anna')
    state = api.post("/api/month-close/tick", json={'month': MONTH}).json()
    assert state['done'] is True and state['review_sent_at']
    [review] = notes(api.db, 'review')
    assert review['title'] == f"{month_close.month_label(MONTH)}: the monthly review"
    assert "Net worth" in review['message'] and review['link'] == '/reports'
    # Closed: no reminder, no second review, and the tick stays.
    assert month_close.check(api.db) == {'reminders': 0, 'review': 0}
    assert api.post("/api/month-close/tick", json={'month': MONTH, 'done': False}).status_code == 400


def test_the_last_stamp_sends_the_review(api, household):
    sign_in(api, 'fab', admin=True)
    api.put("/api/month-close/settings", json={'account_ids': [household['current']], 'usernames': ['fab']})
    api.post("/api/month-close/tick", json={'month': MONTH})
    assert notes(api.db, 'review') == []
    response = api.post("/api/reconciliation/complete", json={
        'account_id': household['current'], 'validation_date': END,
        'actual_balance': api.db.ledger_balance_on(household['current'], END)})
    assert response.status_code == 200 and response.json()['is_match']
    assert len(notes(api.db, 'review')) == 1


# ── reminders ────────────────────────────────────────────────────────────────

def test_reminders_from_the_3rd_every_3_days(api, household):
    db = api.db
    assert month_close.check(db, date(2026, 12, 2))['reminders'] == 0
    assert month_close.check(db, date(2026, 12, 3))['reminders'] == 1
    assert month_close.check(db, date(2026, 12, 5))['reminders'] == 0
    assert month_close.check(db, date(2026, 12, 6))['reminders'] == 1
    [first, second] = notes(db, 'remind-2026-11')
    assert first['title'] == "Time to close November 2026"
    assert "Compte courant and Livret A" in first['message']
    assert "anna and fab" in first['message'] and first['link'] == '/'


def test_a_reminder_says_only_what_is_left(api, household):
    stamp(api.db, household['current'], '2026-11-30')
    with api.db.db_connection(commit=True) as conn:
        conn.execute("INSERT INTO month_close_ticks (month, username) VALUES ('2026-11', 'anna')")
    month_close.check(api.db, date(2026, 12, 3))
    [note] = notes(api.db, 'remind-2026-11')
    assert "Compte courant" not in note['message'] and "Livret A" in note['message']
    assert "anna" not in note['message'] and "fab:" in note['message']


def test_switched_off_nothing_is_sent(api, household):
    sign_in(api, 'fab', admin=True)
    api.put("/api/month-close/settings", json={'enabled': False})
    assert month_close.check(api.db, date(2026, 12, 3)) == {'reminders': 0, 'review': 0}


def test_nothing_to_close_nothing_is_sent(api):
    # A fresh install: no account to stamp, nobody signed up yet.
    assert month_close.check(api.db, date(2026, 12, 3)) == {'reminders': 0, 'review': 0}


# ── the review ───────────────────────────────────────────────────────────────

def test_the_review_text_has_the_figures_of_reports_review(api, household):
    import review
    from tests.test_release_2_11_1 import add_expense
    db = api.db
    add_expense(db, household['current'], amount=-80.0, date='2026-11-10')
    text = month_close.review_text(db, '2026-11', 'https://finance.example.org', date(2026, 12, 6))
    totals = review.review(db, 2026, 11, today=date(2026, 12, 6))['totals']
    assert f"Money out: {totals['expenses']:,.2f} EUR" in text
    assert text.endswith("Full review: https://finance.example.org/reports")
    assert month_close.review_text(db, '2026-11', '', date(2026, 12, 6)).endswith(
        "Reports › Review in MyFinance")


def test_the_ticks_are_in_the_data_export():
    import data_export
    assert 'month_close_ticks' in data_export.INCLUDED


# ── accounts checked by hand (a credit card paid early the next month) ───────

def test_an_account_checked_by_hand_needs_no_statement(api, household):
    sign_in(api, 'fab', admin=True)
    api.put("/api/month-close/settings", json={
        'account_ids': [household['current'], household['savings']],
        'manual_account_ids': [household['savings']]})
    state = api.get("/api/month-close/").json()
    card = next(a for a in state['accounts'] if a['id'] == household['savings'])
    assert card['manual'] is True and card['checked'] is False
    # A statement stamp does not do it: the tick does.
    stamp(api.db, household['savings'], END)
    assert not next(a for a in api.get("/api/month-close/").json()['accounts']
                    if a['id'] == household['savings'])['checked']
    sign_in(api, 'anna')
    state = api.post("/api/month-close/account-check",
                     json={'month': MONTH, 'account_id': household['savings']}).json()
    card = next(a for a in state['accounts'] if a['id'] == household['savings'])
    assert card['checked'] is True and card['checked_by'] == 'anna'
    state = api.post("/api/month-close/account-check",
                     json={'month': MONTH, 'account_id': household['savings'], 'done': False}).json()
    assert not next(a for a in state['accounts'] if a['id'] == household['savings'])['checked']


def test_an_account_off_the_list_cannot_be_ticked(api, household):
    # 2.68.0: a statement account may be ticked by hand too (see
    # test_release_2_68_0.py); one that is not on the month's list may not.
    wallet = next(a['id'] for a in api.db.get_accounts() if a['name'] == 'Wallet')
    sign_in(api, 'anna')
    response = api.post("/api/month-close/account-check",
                        json={'month': MONTH, 'account_id': wallet})
    assert response.status_code == 400 and "not on the month's list" in response.json()['detail']


def test_the_reminder_asks_to_check_a_hand_account_by_hand(api, household):
    month_close.save_settings(api.db, manual_account_ids=[household['savings']])
    month_close.check(api.db, date(2026, 12, 3))
    [note] = notes(api.db, 'remind-2026-11')
    assert "bank statement of Compte courant and mark" in note['message']
    assert "check Livret A by hand" in note['message']


# ── the reminders: start, repeat, pause, stop ────────────────────────────────

def test_the_reminders_start_and_repeat_as_chosen(api, household):
    # Saved directly: through the API, saving runs a check for the real today.
    month_close.save_settings(api.db, start_day=10, every_days=7)
    db = api.db
    assert month_close.check(db, date(2026, 12, 9))['reminders'] == 0
    assert month_close.check(db, date(2026, 12, 10))['reminders'] == 1
    assert month_close.check(db, date(2026, 12, 16))['reminders'] == 0
    assert month_close.check(db, date(2026, 12, 17))['reminders'] == 1
    assert [n['period_key'] for n in notes(db, 'remind-2026-11')] == ['remind-2026-11-10', 'remind-2026-11-17']


def test_paused_reminders_wait_until_the_day_after(api, household):
    month_close.save_settings(api.db, paused_until='2026-12-08')
    assert month_close.check(api.db, date(2026, 12, 3))['reminders'] == 0
    assert month_close.check(api.db, date(2026, 12, 8))['reminders'] == 0
    assert month_close.check(api.db, date(2026, 12, 9))['reminders'] == 1


def test_stopped_reminders_leave_the_card_and_the_review(api, household):
    sign_in(api, 'fab', admin=True)
    api.put("/api/month-close/settings", json={'reminders': False, 'account_ids': [], 'usernames': ['fab']})
    assert month_close.check(api.db, date(2026, 12, 3))['reminders'] == 0
    state = api.get("/api/month-close/").json()
    assert state['reminders'] == 'off' and state['has_work']
    state = api.post("/api/month-close/tick", json={'month': MONTH}).json()
    assert state['review_sent_at']


def test_reminder_settings_are_checked(api, household):
    sign_in(api, 'fab', admin=True)
    for bad in ({'start_day': 0}, {'start_day': 29}, {'every_days': 15},
                {'paused_until': 'next week'}, {'manual_account_ids': [999]}):
        assert api.put("/api/month-close/settings", json=bad).status_code == 400, bad
