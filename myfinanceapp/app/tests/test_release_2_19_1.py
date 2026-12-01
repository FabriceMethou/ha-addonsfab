"""
2.19.1: prices from Yahoo again, and a clean stop when Yahoo says "too many".

- yfinance 0.2.32 was refused by Yahoo (429) on every request, and each symbol
  cost up to five of them (fast_info, three histories, then `info`). A price
  is now one chart request, which also gives its currency.
- On a 429, a refresh of all prices stops at once instead of asking again for
  every remaining symbol, keeps the prices already saved, and says so in plain
  words. The daily refresh is then not counted as done, so it runs again.

Yahoo is never reached: yfinance's Ticker is replaced by a fake.

Run:
  cd app && JWT_SECRET_KEY=test PYTHONPATH=$PWD \
    $VENV/bin/python -m pytest tests/test_release_2_19_1.py -v
"""
import pandas as pd
import pytest
from fastapi import HTTPException
from yfinance.exceptions import YFRateLimitError

from tests.test_investment_fixes import db, path, pf, holding, trade  # noqa: F401  (fixtures)


@pytest.fixture
def api(db, monkeypatch):  # noqa: F811
    from api import investments
    investments.db = db
    monkeypatch.delenv("YAHOO_PROXY_PREFIX", raising=False)
    monkeypatch.setitem(investments._price_update_state, "running", False)
    return investments


class FakeTicker:
    """Stands in for yf.Ticker: a price per symbol, or a 429."""

    prices = {}
    limited = set()
    requests = []

    def __init__(self, symbol):
        self.symbol = symbol

    def history(self, **_kwargs):
        FakeTicker.requests.append(self.symbol)
        if self.symbol in FakeTicker.limited:
            raise YFRateLimitError()
        price = FakeTicker.prices.get(self.symbol)
        return pd.DataFrame({"Close": [] if price is None else [price - 1, price]})

    def get_history_metadata(self):
        return {"currency": "EUR"}

    @property
    def info(self):
        raise AssertionError("`info` is the request Yahoo rate-limits hardest: never asked")

    @property
    def fast_info(self):
        raise AssertionError("one chart request per price, nothing more")


@pytest.fixture
def yahoo(api, monkeypatch):
    FakeTicker.prices, FakeTicker.limited, FakeTicker.requests = {}, set(), []
    monkeypatch.setattr(api.yf, "Ticker", FakeTicker)
    return FakeTicker


def add_holding(db, pf, symbol):  # noqa: F811
    return db.add_investment_holding({
        "account_id": pf["broker"], "symbol": symbol, "name": symbol,
        "investment_type": "stock", "currency": "EUR", "quantity": 0, "average_cost": 0})


def price_of(db, holding_id):  # noqa: F811
    return next(h for h in db.get_investment_holdings() if h["id"] == holding_id)["current_price"]


def test_a_price_is_one_request_with_its_currency(api, yahoo):
    yahoo.prices["ACME"] = 120.0
    assert api._get_quote("ACME") == (120.0, "EUR")
    assert yahoo.requests == ["ACME"]


def test_a_symbol_yahoo_does_not_price_gives_no_price(api, yahoo):
    assert api._get_quote("FUND") == (None, None)


def test_a_429_is_reported_as_rate_limited(api, yahoo):
    yahoo.limited.add("ACME")
    with pytest.raises(api.YahooRateLimited):
        api._get_quote("ACME")


def test_one_price_says_yahoo_is_limiting_requests(api, db, pf, yahoo):  # noqa: F811
    yahoo.limited.add("ACME")
    with pytest.raises(HTTPException) as err:
        api.update_holding_price(pf["holding"], current_user=None)
    assert err.value.status_code == 429
    assert err.value.detail == api.RATE_LIMITED_MESSAGE


def test_all_prices_stop_at_the_first_429_and_keep_what_was_saved(api, db, pf, yahoo):  # noqa: F811
    trade(db, pf, "buy", 10, 100.0, "2026-09-01")
    second = add_holding(db, pf, "BETA")
    third = add_holding(db, pf, "GAMMA")
    yahoo.prices.update({"ACME": 120.0, "GAMMA": 50.0})
    yahoo.limited.add("BETA")

    holdings = sorted(db.get_investment_holdings(), key=lambda h: h["id"])
    api._run_price_update(holdings, 0)

    state = api._price_update_state
    assert state["rate_limited"] is True
    assert state["error"] == api.RATE_LIMITED_MESSAGE
    assert state["updated_count"] == 1
    assert price_of(db, pf["holding"]) == 120.0           # saved before the 429
    assert yahoo.requests == ["ACME", "BETA"]             # GAMMA never asked
    assert not price_of(db, second) and not price_of(db, third)


def test_the_daily_refresh_is_not_done_when_yahoo_limits_it(api, db, pf, yahoo):  # noqa: F811
    yahoo.limited.add("ACME")
    with pytest.raises(RuntimeError):
        api.refresh_all_prices_now()
    assert api._price_update_state["rate_limited"] is True
