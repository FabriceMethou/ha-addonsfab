"""
2.35.0: your yearly return.

The money-weighted return (XIRR): the one yearly rate that explains every
euro put in and taken out, whenever it happened, and the value at the end.
What was held at the start of a period counts as put in that day; dividends
count as taken out. Over less than a year only the return of the period is
given: one good month must not read as a huge yearly rate. Fonds euros and
other statement values are valued as everywhere else.

Run:
  cd app && JWT_SECRET_KEY=test PYTHONPATH=$PWD \
    $VENV/bin/python -m pytest tests/test_release_2_35_0.py -v
"""
from datetime import date, timedelta

import pytest

from portfolio import _money_weighted, _xirr
from tests.test_release_2_11_1 import add_account, add_broker
from tests.test_release_2_15_0 import buy_shares, trade

TODAY = date.today()


def test_one_payment_growing_ten_percent_in_a_year():
    assert _xirr([("2025-01-01", -1000.0), ("2026-01-01", 1100.0)]) == pytest.approx(0.10, abs=1e-6)


def test_money_put_in_later_counts_for_less_time():
    flows = [("2025-01-01", -1000.0), ("2025-07-02", -1000.0), ("2026-01-01", 2150.0)]
    rate = _xirr(flows)
    # The rate makes the flows add up to nothing...
    first = date(2025, 1, 1)
    npv = sum(a / (1 + rate) ** ((date.fromisoformat(d) - first).days / 365) for d, a in flows)
    assert npv == pytest.approx(0.0, abs=1e-6)
    # ...and is higher than the 7.5 % a simple "gain on all money" would say.
    assert rate > 0.075


def test_a_loss_and_nothing_to_solve():
    assert _xirr([("2025-01-01", -1000.0), ("2026-01-01", 900.0)]) == pytest.approx(-0.10, abs=1e-6)
    assert _xirr([("2025-01-01", -1000.0)]) is None
    assert _xirr([]) is None


def test_under_a_year_only_the_period_return():
    figures = _money_weighted([("2026-01-01", -1000.0), ("2026-04-01", 1030.0)], "2026-04-01")
    assert figures["yearly_return_pct"] is None
    assert figures["period_return_pct"] == pytest.approx(3.0, abs=0.01)


def test_the_report_gives_the_yearly_return(api):
    db = api.db
    broker = add_broker(db, add_account(db, balance=10000.0))
    bought_on = (TODAY - timedelta(days=500)).isoformat()
    acme = buy_shares(api, broker, symbol="ACME", quantity=10, price=100, date_=bought_on)
    db.update_holding_price(acme, 110.0)
    report = api.get("/api/reports/investments",
                     params={"start_date": bought_on, "end_date": TODAY.isoformat()}).json()
    expected = (1.10 ** (365 / 500) - 1) * 100
    assert report["summary"]["yearly_return_pct"] == pytest.approx(expected, abs=0.05)
    assert report["holdings"][0]["yearly_return_pct"] == pytest.approx(expected, abs=0.05)
    assert report["summary"]["period_return_pct"] == pytest.approx(10.0, abs=0.05)

    since = api.get("/api/reports/investments/yearly-return").json()
    assert since["since"] == bought_on
    assert since["yearly_return_pct"] == pytest.approx(expected, abs=0.05)


def test_dividends_count_as_money_taken_out(api):
    db = api.db
    broker = add_broker(db, add_account(db, balance=10000.0))
    bought_on = (TODAY - timedelta(days=400)).isoformat()
    acme = buy_shares(api, broker, symbol="ACME", quantity=10, price=100, date_=bought_on)
    trade(api, acme, "dividend", 0, 50, (TODAY - timedelta(days=200)).isoformat())
    db.update_holding_price(acme, 100.0)          # price unchanged: the return is the dividend
    since = api.get("/api/reports/investments/yearly-return").json()
    assert since["yearly_return_pct"] > 4.0


def test_no_investments_no_return(api):
    assert api.get("/api/reports/investments/yearly-return").json() == \
        {"since": None, "yearly_return_pct": None, "period_return_pct": None}
