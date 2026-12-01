"""
2.20.1: a bond without a price is worth what was paid for it.

A fonds euros (or similar) is entered as "1 bond, price = the amount paid" for
each payment. 2.20.0 valued it at the latest payment times the number of
payments: 5 000 then 2 000 then 3 000 became 3 x 3 000 = 9 000, and a small
last payment made most of it vanish. A bond without a quote is now worth what
was paid for what is held, fees included, everywhere. Shares, ETFs and funds
keep their latest purchase price.

Run:
  cd app && JWT_SECRET_KEY=test PYTHONPATH=$PWD \
    $VENV/bin/python -m pytest tests/test_release_2_20_1.py -v
"""
from datetime import date

import pytest

from tests.test_release_2_11_1 import add_account, add_broker
from tests.test_release_2_15_0 import trade

TODAY = date.today().isoformat()


@pytest.fixture
def broker(api):
    return add_broker(api.db, add_account(api.db, balance=100000.0))


@pytest.fixture
def fonds_euros(api, broker):
    """Three payments, each entered as one bond at the amount paid."""
    security = api.post("/api/investments/securities", json={
        "symbol": "FONDS-EUROS", "name": "Fonds euros", "investment_type": "bond",
        "currency": "EUR"}).json()["security_id"]
    holding = api.post("/api/investments/holdings", json={
        "security_id": security, "account_id": broker, "quantity": 1,
        "purchase_price": 5000, "purchase_date": "2026-02-10"}).json()["holding_id"]
    trade(api, holding, "buy", 1, 2000, "2026-03-10")
    trade(api, holding, "buy", 1, 3000, "2026-04-10", fees=10.0)
    return holding


def the_holding(api, holding):
    return next(h for h in api.get("/api/investments/holdings").json()["holdings"]
                if h["id"] == holding)


def test_it_is_worth_what_was_paid_everywhere(api, broker, fonds_euros):
    db = api.db
    h = the_holding(api, fonds_euros)
    report = api.get("/api/reports/investments",
                     params={"start_date": "2026-01-01", "end_date": TODAY}).json()

    assert h["current_value"] == pytest.approx(10010)
    assert h["price_source"] == "cost"
    assert h["gain_loss"] == pytest.approx(0)
    assert db.get_account(broker)["balance"] == pytest.approx(10010)
    assert db.get_net_worth_at(TODAY)["investments"] == pytest.approx(10010)
    assert api.get("/api/investments/summary").json()["total_value"] == pytest.approx(10010)
    assert sum(row["end_value"] for row in report["holdings"]) == pytest.approx(10010)


def test_a_past_date_counts_the_payments_made_by_then(api, broker, fonds_euros):
    assert api.db.get_net_worth_at("2026-03-20")["investments"] == pytest.approx(7000)


def test_a_typed_price_still_comes_first(api, broker, fonds_euros):
    api.db.update_holding_price(fonds_euros, 3500.0)
    assert the_holding(api, fonds_euros)["current_value"] == pytest.approx(10500)
