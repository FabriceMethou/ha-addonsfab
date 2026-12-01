"""
2.21.0: a savings contract is worth what its provider says, plus payments since.

A fonds euros (a holding entered as "1 bond = the amount paid") and a gold
savings plan (an investment account without holdings, fed by a transfer
every month) have no market price. Their provider (the advisor, Geiger) shows
what they are worth. That value is typed with its date; until the next one,
the payments made after it are added, so a monthly payment counts the day it
is made. Before the first statement nothing changes: what was paid in.

Every valuation follows it: the holdings list, the account balance, net worth
today and on a past date, the summary and the Investments report. The data
check leaves such an account alone, and a full rebuild keeps its value.

Run:
  cd app && JWT_SECRET_KEY=test PYTHONPATH=$PWD \
    $VENV/bin/python -m pytest tests/test_release_2_21_0.py -v
"""
from datetime import date, timedelta

import pytest

from tests.test_holdingless_investment_account import move
from tests.test_release_2_11_1 import add_account, add_broker
from tests.test_release_2_15_0 import trade

TODAY = date.today().isoformat()


def days_ago(n):
    return (date.today() - timedelta(days=n)).isoformat()


@pytest.fixture
def cash(api):
    return add_account(api.db, balance=100000.0)


# ── fonds euros: a holding ───────────────────────────────────────────────────

@pytest.fixture
def broker(api, cash):
    return add_broker(api.db, cash)


@pytest.fixture
def fonds_euros(api, broker):
    """Payments of 5 000 and 2 000, then a statement, then 150 more."""
    security = api.post("/api/investments/securities", json={
        "symbol": "FONDS-EUROS", "name": "Fonds euros", "investment_type": "bond",
        "currency": "EUR"}).json()["security_id"]
    holding = api.post("/api/investments/holdings", json={
        "security_id": security, "account_id": broker, "quantity": 1,
        "purchase_price": 5000, "purchase_date": days_ago(90)}).json()["holding_id"]
    trade(api, holding, "buy", 1, 2000, days_ago(60))
    return holding


def state(api, value, on, holding):
    response = api.put(f"/api/investments/holdings/{holding}/statement",
                       json={"value": value, "date": on})
    assert response.status_code == 200, response.text


def the_holding(api, holding):
    return next(h for h in api.get("/api/investments/holdings").json()["holdings"]
                if h["id"] == holding)


def test_before_a_statement_it_is_what_was_paid(api, broker, fonds_euros):
    assert the_holding(api, fonds_euros)["current_value"] == pytest.approx(7000)


def test_the_statement_and_the_payments_since_count_everywhere(api, broker, fonds_euros):
    state(api, 7100.0, days_ago(30), fonds_euros)
    trade(api, fonds_euros, "buy", 1, 150, days_ago(10))
    db = api.db
    h = the_holding(api, fonds_euros)
    report = api.get("/api/reports/investments",
                     params={"start_date": days_ago(120), "end_date": TODAY}).json()

    assert h["price_source"] == "statement"
    assert h["current_value"] == pytest.approx(7250)          # 7 100 + 150 since
    assert h["gain_loss"] == pytest.approx(100)               # 7 250 - 7 150 paid
    assert db.get_account(broker)["balance"] == pytest.approx(7250)
    assert db.get_net_worth_at(TODAY)["investments"] == pytest.approx(7250)
    assert api.get("/api/investments/summary").json()["total_value"] == pytest.approx(7250)
    assert sum(row["end_value"] for row in report["holdings"]) == pytest.approx(7250)


def test_a_date_before_the_statement_keeps_what_was_paid(api, broker, fonds_euros):
    state(api, 7100.0, days_ago(30), fonds_euros)
    assert api.db.get_net_worth_at(days_ago(45))["investments"] == pytest.approx(7000)


def test_clearing_it_goes_back_to_what_was_paid(api, broker, fonds_euros):
    state(api, 7100.0, days_ago(30), fonds_euros)
    state(api, None, None, fonds_euros)
    assert api.db.get_account(broker)["balance"] == pytest.approx(7000)


def test_a_future_or_negative_statement_is_refused(api, fonds_euros):
    tomorrow = (date.today() + timedelta(days=1)).isoformat()
    for body in ({"value": 100, "date": tomorrow}, {"value": -1, "date": TODAY},
                 {"value": 100, "date": "soon"}):
        assert api.put(f"/api/investments/holdings/{fonds_euros}/statement",
                       json=body).status_code == 400


# ── gold savings plan: an account without holdings ─────────────────────────

@pytest.fixture
def gold(api, cash):
    db = api.db
    gold = db.add_account({"name": "Geiger Gold", "owner_id": db.get_owners()[0]["id"],
                           "balance": 0.0, "currency": "EUR", "account_type": "investment"})
    for n in (90, 60, 30):
        move(db, cash, gold, 150.0, date=days_ago(n))
    return gold


def state_gold(api, gold, value, on):
    response = api.put(f"/api/accounts/{gold}/statement", json={"value": value, "date": on})
    assert response.status_code == 200, response.text
    return response.json()


def test_the_gold_plan_takes_the_buyback_value_and_the_payments_since(api, cash, gold):
    db = api.db
    assert db.get_account(gold)["balance"] == pytest.approx(450)
    assert state_gold(api, gold, 430.0, days_ago(20))["balance"] == pytest.approx(430)

    move(db, cash, gold, 150.0, date=days_ago(5))
    report = api.get("/api/reports/investments",
                     params={"start_date": days_ago(120), "end_date": TODAY}).json()

    assert db.get_account(gold)["balance"] == pytest.approx(580)
    assert db.get_net_worth_at(TODAY)["investments"] == pytest.approx(580)
    assert db.get_net_worth_at(days_ago(40))["investments"] == pytest.approx(300)
    assert sum(row["end_value"] for row in report["holdings"]) == pytest.approx(580)


def test_the_data_check_and_a_rebuild_leave_it_alone(api, cash, gold):
    db = api.db
    state_gold(api, gold, 430.0, days_ago(20))

    assert not [d for d in db.verify_balances() if d["account_id"] == gold]
    db.recalculate_all_balances()
    assert db.get_account(gold)["balance"] == pytest.approx(430)


def test_only_an_investment_account_without_holdings_takes_one(api, cash, broker, fonds_euros):
    assert api.put(f"/api/accounts/{cash}/statement",
                   json={"value": 1, "date": TODAY}).status_code == 400
    assert api.put(f"/api/accounts/{broker}/statement",
                   json={"value": 1, "date": TODAY}).status_code == 400
