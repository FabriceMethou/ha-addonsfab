"""
2.45.0: goals that keep going, monthly investments, and 20 years ahead.

- A savings goal may have no amount to reach (target 0): it then needs a
  monthly amount, keeps going, is never "reached", and its automatic
  put-aside adds the whole monthly amount.
- A monthly investment (kind 'invest') follows the buys on one investment
  account: this month's buys (fees included) against its monthly amount, or,
  for an account without holdings (gold), the transfers into it. It has no
  entries of its own: nothing can be put aside, taken out or moved by hand,
  and it is not offered as somewhere money is "set aside".
- The projection: each goal that keeps going grows at its expected yearly
  growth, compounded monthly, its monthly amount added each month; the total
  is in the display currency. Goals with an amount to reach are left out.
- Review lists a monthly investment with what was invested in the period.

Run:
  cd app && JWT_SECRET_KEY=test PYTHONPATH=$PWD \
    $VENV/bin/python -m pytest tests/test_release_2_45_0.py -v
"""
from datetime import date

import pytest

import savings_goals
from tests.test_release_2_11_1 import add_account, add_broker
from tests.test_release_2_15_0 import buy_shares, trade

TODAY = date.today().isoformat()


def create(api, expect=200, **fields):
    response = api.post("/api/envelopes/", json={"name": "Goal", **fields})
    assert response.status_code == expect, response.text
    return response.json().get("envelope_id")


def goal_of(api, goal):
    return next(g for g in api.get("/api/envelopes/").json()["envelopes"] if g["id"] == goal)


@pytest.fixture
def broker(api):
    return add_broker(api.db, add_account(api.db, balance=100000.0))


# ── goals with no target ────────────────────────────────────────────────────

def test_a_goal_without_target_needs_a_monthly_amount(api):
    response = api.post("/api/envelopes/", json={"name": "Cushion"})
    assert response.status_code == 400
    assert "each month" in response.json()["detail"]
    goal = create(api, name="Cushion", monthly_amount=200.0)
    assert goal_of(api, goal)["target_amount"] == 0


def test_a_goal_without_target_keeps_going(api):
    account = add_account(api.db)
    goal = create(api, name="Cushion", monthly_amount=200.0, account_id=account,
                  current_amount=5000.0)
    plan = goal_of(api, goal)["plan"]
    assert (plan["percent"], plan["status"], plan["this_month_left"]) == (None, "to_do", 200)


def test_its_automatic_put_aside_takes_the_whole_month(api):
    account = add_account(api.db)
    goal = create(api, name="Cushion", monthly_amount=200.0, account_id=account,
                  auto_put_aside=True, day=1)
    savings_goals.check(api.db, date(2026, 3, 2))
    assert api.db.get_envelope(goal)["current_amount"] == 200
    assert goal_of(api, goal)["plan"]["status"] != "reached"


def test_a_date_without_target_or_monthly_amount_is_refused(api):
    create(api, expect=400, deadline="2027-01-01")


def test_a_goal_with_a_target_works_as_before(api):
    goal = create(api, target_amount=1000.0, deadline="2030-12-01")
    assert goal_of(api, goal)["plan"]["status"] == "to_do"
    create(api, expect=400, target_amount=-5.0, monthly_amount=10.0)


# ── monthly investments ─────────────────────────────────────────────────────

def test_a_monthly_investment_needs_an_investment_account(api, broker):
    cash = add_account(api.db, name="Daily")
    create(api, expect=400, kind="invest", monthly_amount=300.0)
    create(api, expect=400, kind="invest", monthly_amount=300.0, account_id=cash)
    create(api, expect=400, kind="invest", account_id=broker)
    create(api, expect=400, kind="invest", monthly_amount=300.0, account_id=broker,
           target_amount=10000.0)
    create(api, expect=400, kind="invest", monthly_amount=300.0, account_id=broker,
           auto_put_aside=True)
    create(api, kind="invest", monthly_amount=300.0, account_id=broker)


def test_it_counts_this_months_buys_fees_included(api, broker):
    holding = buy_shares(api, broker, quantity=0, price=0)
    goal = create(api, name="ETF plan", kind="invest", monthly_amount=300.0, account_id=broker)
    assert goal_of(api, goal)["plan"]["status"] == "to_do"

    trade(api, holding, "buy", 2, 100, TODAY, fees=1.0)
    plan = goal_of(api, goal)["plan"]
    assert (plan["this_month"], plan["this_month_left"], plan["status"]) == (201, 99, "to_do")

    trade(api, holding, "buy", 1, 100, TODAY)
    assert goal_of(api, goal)["plan"]["status"] == "done"


def test_buys_of_another_month_or_account_do_not_count(api, broker):
    other = add_broker(api.db, add_account(api.db, name="Other cash"))
    holding = buy_shares(api, broker, "AAA", quantity=0, price=0)
    elsewhere = buy_shares(api, other, "BBB", quantity=0, price=0)
    goal = create(api, kind="invest", monthly_amount=300.0, account_id=broker)
    trade(api, holding, "buy", 1, 100, "2026-01-10")
    trade(api, elsewhere, "buy", 1, 100, TODAY)
    goal = goal_of(api, goal)
    assert savings_goals.invested_on(api.db, broker, "2026-01-01", "2026-02-01") == 100
    if not TODAY.startswith("2026-01"):
        assert goal["plan"]["this_month"] == 0


def test_transfers_into_gold_count(api):
    from tests.test_dashboard_flows import add, ids_of
    db = api.db
    cash = add_account(db, name="Daily")
    gold = db.add_account({"name": "Gold", "owner_id": db.get_owners()[0]["id"], "balance": 0.0,
                           "currency": "EUR", "account_type": "investment"})
    add(db, cash, -250.0, ids_of(db, "Transfer", "Between Accounts"), "Gold",
        is_transfer=True, transfer_account_id=gold, date=TODAY)
    goal = create(api, kind="invest", monthly_amount=250.0, account_id=gold)
    assert goal_of(api, goal)["plan"]["status"] == "done"


def test_it_shows_what_the_account_is_worth(api, broker):
    buy_shares(api, broker, quantity=10, price=100, date_="2026-01-10")
    goal = create(api, kind="invest", monthly_amount=300.0, account_id=broker)
    assert goal_of(api, goal)["plan"]["value"] == api.db.get_account(broker)["balance"] == 1000


def test_nothing_is_put_aside_or_moved_by_hand(api, broker):
    goal = create(api, kind="invest", monthly_amount=300.0, account_id=broker)
    response = api.post("/api/envelopes/transactions",
                        json={"envelope_id": goal, "amount": 100.0})
    assert response.status_code == 400
    assert "purchase" in response.json()["detail"]
    assert goal_of(api, goal)["by_account"] == []
    allocations = api.get("/api/envelopes/allocations/by-account").json()["accounts"]
    assert not any(a["allocated"] for a in allocations)


def test_a_goal_cannot_change_kind(api, broker):
    goal = create(api, monthly_amount=100.0)
    response = api.put(f"/api/envelopes/{goal}", json={"kind": "invest", "account_id": broker})
    assert response.status_code == 400


def test_its_currency_is_its_accounts(api):
    db = api.db
    sek = db.add_account({"name": "ISK", "owner_id": db.get_owners()[0]["id"], "balance": 0.0,
                          "currency": "SEK", "account_type": "investment"})
    goal = create(api, kind="invest", monthly_amount=1000.0, account_id=sek, currency="EUR")
    assert goal_of(api, goal)["currency"] == "SEK"


def test_a_reminder_when_this_months_buy_is_missing(api, broker):
    buy_shares(api, broker, quantity=0, price=0)
    create(api, name="ETF plan", kind="invest", monthly_amount=300.0, account_id=broker,
           reminder=True, day=5)
    assert savings_goals.check(api.db, date(2026, 3, 4))["reminders"] == 0
    assert savings_goals.check(api.db, date(2026, 3, 5))["reminders"] == 1
    assert savings_goals.check(api.db, date(2026, 3, 6))["reminders"] == 0   # once a month
    with api.db.db_connection(commit=False) as conn:
        title = conn.execute("SELECT title FROM notifications WHERE kind = 'goal'").fetchone()[0]
    assert title == "ETF plan: 300.00 EUR to invest"


# ── the projection ──────────────────────────────────────────────────────────

def test_without_growth_it_is_what_goes_in(api):
    create(api, name="Cushion", monthly_amount=100.0, current_amount=1000.0)
    data = api.get("/api/envelopes/projection").json()
    goal = data["goals"][0]
    assert data["years"] == 20 and len(goal["points"]) == 21
    assert goal["points"][0] == {"year": 0, "value": 1000, "put_in": 1000}
    assert goal["points"][20] == {"year": 20, "value": 25000, "put_in": 25000}


def test_growth_compounds_monthly(api, broker):
    buy_shares(api, broker, quantity=10, price=100, date_="2026-01-10")
    create(api, kind="invest", monthly_amount=100.0, account_id=broker, expected_return=6.0)
    point = api.get("/api/envelopes/projection?years=1").json()["goals"][0]["points"][1]
    rate = 1.06 ** (1 / 12) - 1
    expected = 1000 * 1.06 + 100 * ((1 + rate) ** 12 - 1) / rate
    assert point["value"] == pytest.approx(expected, abs=0.01)
    assert point["put_in"] == 2200


def test_goals_with_an_amount_to_reach_are_left_out(api):
    create(api, name="Car", target_amount=5000.0, monthly_amount=100.0)
    data = api.get("/api/envelopes/projection").json()
    assert data["goals"] == [] and data["left_out"] == ["Car"]


def test_the_total_is_in_the_display_currency(api):
    db = api.db
    with db.db_connection(commit=True) as conn:
        conn.execute("UPDATE currencies SET exchange_rate_to_eur = 0.1 WHERE code = 'SEK'")
    create(api, name="Euros", monthly_amount=100.0)
    create(api, name="Kronor", monthly_amount=1000.0, currency="SEK")
    total = api.get("/api/envelopes/projection?years=1").json()["total"][1]
    assert total["put_in"] == pytest.approx(1200 + 1200)


def test_years_are_bounded(api):
    assert api.get("/api/envelopes/projection?years=0").status_code == 400
    assert api.get("/api/envelopes/projection?years=41").status_code == 400


# ── Review ──────────────────────────────────────────────────────────────────

def test_review_shows_what_was_invested(api, broker):
    holding = buy_shares(api, broker, quantity=0, price=0)
    create(api, name="ETF plan", kind="invest", monthly_amount=300.0, account_id=broker)
    trade(api, holding, "buy", 3, 100, "2026-02-10")
    goals = api.get("/api/reports/review", params={"year": 2026, "month": 2}).json()["savings_goals"]
    assert [(g["kind"], g["name"], g["put_in"], g["target"]) for g in goals] == \
        [("invest", "ETF plan", 300, 0)]
