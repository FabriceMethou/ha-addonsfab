"""
2.42.0: savings goals that can be trusted and that follow themselves.

- The saved amount is the sum of the goal's entries, always (database
  triggers); an amount a goal held beyond its entries becomes a "Starting
  amount" entry when the database is opened, so nothing is lost.
- Entries can be corrected and deleted. A transaction linked to a goal can be
  deleted (it used to fail on the foreign key): its goal entry goes with it.
- An entry's account holds the goal's currency. A goal has an owner (or both).
- Each goal carries its plan: what to put aside this month and whether it is
  done, from its own monthly amount or from its deadline.
- On its day, a goal puts its monthly amount aside by itself (once a month,
  never beyond the target), or reminds under the bell when it was not done.
  "Goal reached" comes once.

Run:
  cd app && JWT_SECRET_KEY=test PYTHONPATH=$PWD \
    $VENV/bin/python -m pytest tests/test_release_2_42_0.py -v
"""
from datetime import date

import pytest

import savings_goals
from database import FinanceDatabase
from tests.test_release_2_11_1 import add_account, add_expense


def create(api, **fields):
    response = api.post("/api/envelopes/", json={"name": "Holidays", "target_amount": 3000.0,
                                                 **fields})
    assert response.status_code == 200, response.text
    return response.json()["envelope_id"]


def put(api, goal, amount, day="2026-03-05", **extra):
    response = api.post("/api/envelopes/transactions", json={
        "envelope_id": goal, "amount": amount, "date": day, **extra})
    assert response.status_code == 200, response.text
    return response.json()["transaction_id"]


def goal_of(api, goal):
    return next(g for g in api.get("/api/envelopes/").json()["envelopes"] if g["id"] == goal)


def entries(api, goal):
    return api.get(f"/api/envelopes/{goal}/transactions").json()["transactions"]


# ── the saved amount is the entries ─────────────────────────────────────────

def test_a_starting_amount_is_a_first_entry(api):
    goal = create(api, current_amount=500.0)
    assert goal_of(api, goal)["current_amount"] == 500
    assert [(e["description"], e["kind"], e["amount"]) for e in entries(api, goal)] == \
        [("Starting amount", "start", 500)]


def test_entries_can_be_corrected_and_deleted(api):
    goal = create(api)
    first = put(api, goal, 200.0)
    put(api, goal, 100.0)
    assert api.put(f"/api/envelopes/transactions/{first}", json={"amount": 250.0}).status_code == 200
    assert goal_of(api, goal)["current_amount"] == 350
    assert api.delete(f"/api/envelopes/transactions/{first}").status_code == 200
    assert goal_of(api, goal)["current_amount"] == 100
    assert api.delete(f"/api/envelopes/transactions/{first}").status_code == 404


def test_an_edit_cannot_set_the_saved_amount(api):
    goal = create(api)
    put(api, goal, 100.0)
    api.put(f"/api/envelopes/{goal}", json={"name": "Summer", "current_amount": 9999})
    assert (goal_of(api, goal)["name"], goal_of(api, goal)["current_amount"]) == ("Summer", 100)


def test_an_old_goal_keeps_what_it_held(tmp_path):
    """A goal whose counter was set by hand, apart from its entries."""
    path = str(tmp_path / "old.db")
    db = FinanceDatabase(db_path=path)
    with db.db_connection(commit=True) as conn:
        goal = conn.execute("INSERT INTO envelopes (name, target_amount, current_amount) "
                            "VALUES ('Car', 5000, 0)").lastrowid
    account = add_account(db)
    db.add_envelope_transaction({"envelope_id": goal, "amount": 300, "account_id": account})
    with db.db_connection(commit=True) as conn:
        # What an older version could do: the counter on its own.
        conn.execute("DROP TRIGGER goal_saved_after_update")
        conn.execute("UPDATE envelopes SET current_amount = 1200 WHERE id = ?", (goal,))
    reopened = FinanceDatabase(db_path=path)
    rows = reopened.get_envelope_transactions(goal)
    assert sorted((r["kind"], r["amount"]) for r in rows) == [("manual", 300), ("start", 900)]
    assert reopened.get_envelope(goal)["current_amount"] == 1200
    # Opening it again changes nothing.
    assert len(FinanceDatabase(db_path=path).get_envelope_transactions(goal)) == 2


# ── links to transactions and accounts ──────────────────────────────────────

def test_a_line_paid_from_a_goal_can_be_deleted(api):
    account = add_account(api.db)
    goal = create(api)
    put(api, goal, 1000.0, account_id=account)
    hotel = add_expense(api.db, account, amount=-400.0, date="2026-07-01")
    put(api, goal, -400.0, account_id=account, transaction_id=hotel, kind="spent")
    assert goal_of(api, goal)["current_amount"] == 600
    response = api.delete(f"/api/transactions/{hotel}")
    assert response.status_code == 200, response.text
    assert goal_of(api, goal)["current_amount"] == 1000
    assert [e["kind"] for e in entries(api, goal)] == ["manual"]


def test_an_account_with_goal_entries_can_be_deleted(api):
    account = add_account(api.db, name="Old savings", balance=0.0)
    goal = create(api)
    put(api, goal, 100.0, account_id=account)
    assert api.delete(f"/api/accounts/{account}").status_code == 200
    assert entries(api, goal)[0]["account_id"] is None
    assert goal_of(api, goal)["current_amount"] == 100


def test_an_entry_is_on_an_account_of_the_goals_currency(api):
    sek = add_account(api.db, name="Swedish", currency="SEK")
    goal = create(api)       # in the display currency, EUR
    response = api.post("/api/envelopes/transactions", json={
        "envelope_id": goal, "amount": 100, "account_id": sek})
    assert response.status_code == 400
    assert "SEK" in response.json()["detail"]
    in_sek = create(api, name="Stockholm trip", currency="SEK")
    put(api, in_sek, 100.0, account_id=sek)


def test_a_goal_has_an_owner(api):
    partner = api.db.add_owner("Anna")
    goal = create(api, owner_id=partner)
    assert goal_of(api, goal)["owner_id"] == partner
    me = next(o["id"] for o in api.db.get_owners() if o["id"] != partner)
    mine = api.get("/api/reports/review", params={"year": 2026, "month": 3, "owner_id": me})
    assert mine.json()["savings_goals"] == []
    hers = api.get("/api/reports/review", params={"year": 2026, "month": 3, "owner_id": partner})
    assert [g["name"] for g in hers.json()["savings_goals"]] == ["Holidays"]


# ── the plan ────────────────────────────────────────────────────────────────

def plan(goal, rows, today=date(2026, 3, 10)):
    return savings_goals.plan(goal, rows, today)


def entry(amount, day, kind="manual"):
    return {"amount": amount, "transaction_date": day, "kind": kind}


def test_the_deadline_says_what_each_month_needs():
    goal = {"target_amount": 3000, "deadline": "2026-12-31"}
    # 2,000 left over March to December (10 months), nothing in yet this month.
    state = plan(goal, [entry(1000, "2026-01-05", "start")])
    assert (state["monthly"], state["status"], state["this_month_left"]) == (200, "to_do", 200)
    # This month's 200 in: done, and the plan stays 200.
    state = plan(goal, [entry(1000, "2026-01-05", "start"), entry(200, "2026-03-02")])
    assert (state["monthly"], state["status"]) == (200, "done")


def test_a_monthly_amount_is_the_plan():
    goal = {"target_amount": 3000, "monthly_amount": 150}
    assert plan(goal, [entry(100, "2026-03-01")])["status"] == "to_do"
    assert plan(goal, [entry(150, "2026-03-01")])["status"] == "done"


def test_reached_late_and_no_plan():
    assert plan({"target_amount": 500}, [entry(500, "2026-01-01")])["status"] == "reached"
    assert plan({"target_amount": 500, "deadline": "2026-02-28"}, [])["status"] == "late"
    assert plan({"target_amount": 500}, [])["status"] == "no_plan"


def test_spending_from_a_goal_is_not_a_month_put_aside():
    goal = {"target_amount": 3000, "monthly_amount": 150}
    state = plan(goal, [entry(1000, "2026-01-01"), entry(-400, "2026-03-03", "spent")])
    assert (state["saved"], state["this_month"], state["status"]) == (600, 0, "to_do")


def test_the_api_gives_each_goal_its_plan(api):
    goal = create(api, monthly_amount=150.0)
    assert goal_of(api, goal)["plan"]["monthly"] == 150


# ── what runs by itself ─────────────────────────────────────────────────────

def notes(db):
    with db.db_connection(commit=False) as conn:
        return [r["title"] for r in conn.execute(
            "SELECT title FROM notifications WHERE kind = 'goal' ORDER BY id")]


def test_the_monthly_put_aside_happens_once_on_its_day(api):
    db = api.db
    account = add_account(db, name="Savings")
    goal = create(api, monthly_amount=150.0, auto_put_aside=True, day=5, account_id=account)
    assert savings_goals.check(db, date(2026, 3, 4))["put_aside"] == 0
    assert savings_goals.check(db, date(2026, 3, 5))["put_aside"] == 1
    assert savings_goals.check(db, date(2026, 3, 20))["put_aside"] == 0
    assert savings_goals.check(db, date(2026, 4, 5))["put_aside"] == 1
    rows = entries(api, goal)
    assert [(r["kind"], r["amount"], r["account_id"]) for r in rows] == \
        [("auto", 150, account), ("auto", 150, account)]
    assert notes(db) == ["Holidays: money put aside"] * 2


def test_the_put_aside_never_goes_beyond_the_target(api):
    account = add_account(api.db, name="Savings")
    goal = create(api, target_amount=1000.0, current_amount=900.0, account_id=account,
                  monthly_amount=150.0, auto_put_aside=True, day=1)
    savings_goals.check(api.db, date(2026, 3, 1))
    assert goal_of(api, goal)["current_amount"] == 1000


def test_an_automatic_put_aside_needs_an_account(api):
    response = api.post("/api/envelopes/", json={"name": "X", "target_amount": 100,
                                                 "auto_put_aside": True})
    assert response.status_code == 400


def test_a_reminder_comes_once_a_month_when_not_done(api):
    db = api.db
    goal = create(api, monthly_amount=150.0, reminder=True, day=20)
    assert savings_goals.check(db, date(2026, 3, 19))["reminders"] == 0
    assert savings_goals.check(db, date(2026, 3, 20))["reminders"] == 1
    assert savings_goals.check(db, date(2026, 3, 25))["reminders"] == 0
    put(api, goal, 150.0, day="2026-04-02")
    assert savings_goals.check(db, date(2026, 4, 20))["reminders"] == 0
    assert notes(db) == ["Holidays: 150.00 EUR to put aside"]


def test_goal_reached_is_said_once(api):
    goal = create(api, target_amount=500.0)
    put(api, goal, 500.0)
    assert savings_goals.check(api.db, date(2026, 3, 6))["reached"] == 1
    assert savings_goals.check(api.db, date(2026, 4, 6))["reached"] == 0
    assert notes(api.db) == ["Holidays: goal reached"]


def test_the_bell_runs_the_check(api):
    account = add_account(api.db, name="Savings")
    goal = create(api, monthly_amount=150.0, auto_put_aside=True, day=1, account_id=account)
    api.get("/api/notifications/")
    assert goal_of(api, goal)["current_amount"] == 150


def test_changing_an_expense_paid_from_a_goal_changes_the_goal(api):
    account = add_account(api.db)
    goal = create(api)
    put(api, goal, 1000.0, account_id=account)
    hotel = add_expense(api.db, account, amount=-400.0, date="2026-07-01")
    put(api, goal, -400.0, account_id=account, transaction_id=hotel, kind="spent")
    row = api.get(f"/api/transactions/{hotel}").json()
    response = api.put(f"/api/transactions/{hotel}", json={**row, "amount": -450.0})
    assert response.status_code == 200, response.text
    assert goal_of(api, goal)["current_amount"] == 550
