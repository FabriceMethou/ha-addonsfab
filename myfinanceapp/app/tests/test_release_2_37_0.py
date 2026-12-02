"""
2.37.0: dividends expected over the next 12 months.

Each dividend of the last 12 months comes again a year later, at the same
amount per share, for the shares held today: bought more since, it pays more;
sold out, it pays nothing. Older dividends are not counted.

Run:
  cd app && JWT_SECRET_KEY=test PYTHONPATH=$PWD \
    $VENV/bin/python -m pytest tests/test_release_2_37_0.py -v
"""
from datetime import date, timedelta

import pytest

from tests.test_release_2_11_1 import add_account, add_broker
from tests.test_release_2_15_0 import buy_shares, trade

TODAY = date.today()


def days_ago(n):
    return (TODAY - timedelta(days=n)).isoformat()


def ahead(api):
    return api.get("/api/reports/investments/dividends-ahead").json()


def test_last_years_dividends_again_for_todays_shares(api):
    db = api.db
    broker = add_broker(db, add_account(db, balance=10000.0))
    acme = buy_shares(api, broker, symbol="ACME", quantity=10, price=100, date_=days_ago(300))
    trade(api, acme, "dividend", 0, 30, days_ago(200))        # 3 per share
    trade(api, acme, "buy", 10, 100, days_ago(100))           # 20 shares now
    trade(api, acme, "dividend", 0, 500, days_ago(400))       # more than a year ago: not counted

    result = ahead(api)
    assert result["total"] == pytest.approx(60.0)
    paid = date.fromisoformat(days_ago(200))
    expected_month = date(paid.year + 1, paid.month, 1).strftime("%Y-%m")
    assert [m["month"] for m in result["months"]] == [expected_month]
    assert [item["amount"] for item in result["months"][0]["items"]] == [60.0]


def test_a_holding_sold_out_pays_nothing(api):
    db = api.db
    broker = add_broker(db, add_account(db, balance=10000.0))
    acme = buy_shares(api, broker, symbol="ACME", quantity=10, price=100, date_=days_ago(300))
    trade(api, acme, "dividend", 0, 30, days_ago(200))
    trade(api, acme, "sell", 10, 110, days_ago(50))
    assert ahead(api) == {"currency": "EUR", "total": 0.0, "months": []}
