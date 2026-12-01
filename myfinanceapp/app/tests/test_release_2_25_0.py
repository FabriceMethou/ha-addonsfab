"""
2.25.0: the Investments report in percent as well as in euros.

Each percentage is taken on what makes it comparable: a holding's gain and
the period's market gain on the value at the start plus what was bought (a
large purchase mid-period does not read as a gain), dividends on the average
value held, fees on what was bought, a holding's weight and each allocation
slice on the value at the end, each point of the value curve on what was in
by then. The total return since the start is taken on everything ever bought.

Run:
  cd app && JWT_SECRET_KEY=test PYTHONPATH=$PWD \
    $VENV/bin/python -m pytest tests/test_release_2_25_0.py -v
"""
from datetime import date

import pytest

from tests.test_release_2_11_1 import add_account, add_broker
from tests.test_release_2_15_0 import buy_shares, trade

TODAY = date.today().isoformat()


@pytest.fixture
def portfolio(api):
    db = api.db
    broker = add_broker(db, add_account(db, balance=10000.0))
    acme = buy_shares(api, broker, symbol="ACME", quantity=10, price=100, date_="2026-02-01")
    beta = buy_shares(api, broker, symbol="BETA", quantity=1, price=300, date_="2026-02-01")
    trade(api, acme, "dividend", 0, 30, "2026-03-01")
    db.update_holding_price(acme, 120.0)       # +20 %
    db.update_holding_price(beta, 300.0)       # unchanged
    return {"acme": acme, "beta": beta}


def report(api):
    return api.get("/api/reports/investments",
                   params={"start_date": "2026-01-01", "end_date": TODAY}).json()


def test_each_holding_has_its_gain_and_weight_in_percent(api, portfolio):
    rows = {r["symbol"]: r for r in report(api)["holdings"]}
    assert rows["ACME"]["gain_pct"] == pytest.approx(23.0)    # 200 gain + 30 dividend on 1000
    assert rows["BETA"]["gain_pct"] == pytest.approx(0.0)
    assert rows["ACME"]["weight_pct"] == pytest.approx(80.0)  # 1200 of 1500
    assert rows["BETA"]["weight_pct"] == pytest.approx(20.0)


def test_the_period_figures_in_percent(api, portfolio):
    summary = report(api)["summary"]
    assert summary["market_gain_pct"] == pytest.approx(200 / 1300 * 100, abs=0.01)
    assert summary["fees_pct"] == 0
    assert summary["dividend_yield_pct"] > 0


def test_the_allocation_adds_up_to_100(api, portfolio):
    allocation = report(api)["allocation"]
    assert sum(kind["percent"] for kind in allocation) == pytest.approx(100)
    assert sum(sub["percent"] for kind in allocation for sub in kind["subcategories"]) \
        == pytest.approx(100)


def test_the_value_curve_in_percent_ends_on_the_gain(api, portfolio):
    series = report(api)["series"]
    assert series[-1]["gain_pct"] == pytest.approx(200 / 1300 * 100, abs=0.01)


def test_an_empty_period_has_no_percent_rather_than_a_division_by_zero(api):
    summary = report(api)["summary"]
    assert summary["market_gain_pct"] is None and summary["fees_pct"] is None


def test_the_total_return_since_the_start_in_percent(api, portfolio):
    summary = api.get("/api/investments/summary").json()
    assert summary["total_bought"] == pytest.approx(1300)
    assert summary["total_return_on_bought_percent"] == pytest.approx(230 / 1300 * 100, abs=0.01)
