"""
2.20.0: a holding with no market price is worth its latest purchase price.

Funds Yahoo does not cover (most French funds, life insurance) used to be
valued at the average cost of every buy, so they always showed no gain. Each
buy records how many units and at what price: the latest one is the most
recent real price, and every valuation uses it. A quote (from Yahoo or typed
by hand) still comes first, and a sale's price is not a purchase price.

The cost, and so the gain, still come from what was really paid.

Run:
  cd app && JWT_SECRET_KEY=test PYTHONPATH=$PWD \
    $VENV/bin/python -m pytest tests/test_release_2_20_0.py -v
"""
from datetime import date

import pytest

from tests.test_release_2_11_1 import add_account, add_broker
from tests.test_release_2_15_0 import buy_shares, trade

TODAY = date.today().isoformat()


@pytest.fixture
def broker(api):
    return add_broker(api.db, add_account(api.db, balance=100000.0))


@pytest.fixture
def fund(api, broker):
    """One unit bought at 100, one more later at 120, never quoted."""
    holding = buy_shares(api, broker, symbol="FUND", quantity=1, price=100, date_="2026-02-10")
    trade(api, holding, "buy", 1, 120, "2026-03-10")
    return holding


def the_holding(api, holding):
    return next(h for h in api.get("/api/investments/holdings").json()["holdings"]
                if h["id"] == holding)


def test_the_investments_page_shows_the_latest_purchase_price(api, fund):
    h = the_holding(api, fund)
    assert h["valuation_price"] == 120
    assert h["price_source"] == "last_purchase"
    assert h["last_buy_date"] == "2026-03-10"
    assert h["current_value"] == 240
    assert h["cost_basis"] == 220            # what was really paid
    assert h["gain_loss"] == 20


def test_every_valuation_agrees(api, broker, fund):
    db = api.db
    summary = api.get("/api/investments/summary").json()
    report = api.get("/api/reports/investments",
                     params={"start_date": "2026-01-01", "end_date": TODAY}).json()

    assert db.get_account(broker)["balance"] == 240
    assert db.get_net_worth_at(TODAY)["investments"] == 240
    assert summary["total_value"] == 240
    assert sum(row["end_value"] for row in report["holdings"]) == 240


def test_a_past_date_uses_the_purchase_known_then(api, broker, fund):
    assert api.db.get_net_worth_at("2026-02-20")["investments"] == 100


def test_a_quote_comes_first(api, broker, fund):
    api.db.update_holding_price(fund, 130.0)
    h = the_holding(api, fund)
    assert (h["valuation_price"], h["price_source"]) == (130, "quote")
    assert api.db.get_account(broker)["balance"] == 260


def test_a_sale_is_not_a_purchase_price(api, broker, fund):
    trade(api, fund, "sell", 1, 150, "2026-04-10")
    h = the_holding(api, fund)
    assert (h["valuation_price"], h["current_value"]) == (120, 120)
    assert api.db.get_account(broker)["balance"] == 120


def test_a_fund_yahoo_does_not_cover_is_not_a_failure(api, broker, fund, monkeypatch):
    from api import investments
    monkeypatch.setattr(investments, "_get_quote", lambda symbol: (None, None))
    monkeypatch.setitem(investments._price_update_state, "running", False)

    investments._run_price_update(api.db.get_investment_holdings(), 0)

    state = investments._price_update_state
    assert [u["symbol"] for u in state["unpriced"]] == ["FUND"]
    assert state["failed"] == []
