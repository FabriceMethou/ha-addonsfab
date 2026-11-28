"""
Exchange rates from the European Central Bank, and amounts at their own date (2.18.0).

The rates were typed by hand and never changed, so every report converted last
year's transactions at one old rate: a year on, NOK was 6% off. Now:
- the ECB's daily rates fill the history from before the first transaction,
  replacing the copies of the hand-typed rate;
- each transaction converts at the rate of its date (the working day before,
  on a weekend), a balance at today's rate, and the net worth trend at each
  point's date;
- a currency the ECB does not publish keeps its typed rate;
- the service unreachable, or the setting off, leaves the rates as they are;
- a currency with no rate warns instead of silently counting 1:1, and one in
  use cannot be switched off.

The ECB service is replaced by a fake here: the tests never touch the network.

Run:
  cd app && JWT_SECRET_KEY=test PYTHONPATH=$PWD \
    ../.venv-dev/bin/python -m pytest tests/test_exchange_rates.py -v
"""
import logging
import os
import sys
from datetime import date

import pytest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
sys.path.insert(0, os.path.join(ROOT, "backend"))

import exchange_rates  # noqa: E402
import price_refresh  # noqa: E402

TODAY = date(2026, 3, 31)

#: Units per euro, as the service quotes them, on the working days it publishes.
#: SEK: 10 per euro in January (0.10 EUR each), 12.5 from March (0.08 EUR).
PER_EURO = {
    "2026-01-02": {"SEK": 10.0, "NOK": 11.0, "DKK": 7.46},
    "2026-01-30": {"SEK": 10.0, "NOK": 11.0, "DKK": 7.46},   # a Friday
    "2026-03-02": {"SEK": 12.5, "NOK": 11.5, "DKK": 7.46},
}


class FakeECB:
    """Answers like api.frankfurter.dev, and counts the calls."""

    def __init__(self, per_euro=PER_EURO, fail=False):
        self.per_euro, self.fail, self.calls = per_euro, fail, []

    def __call__(self, path, params=None):
        self.calls.append((path, params))
        if self.fail:
            raise ConnectionError("no network")
        if path == "/currencies":
            return {"SEK": "Swedish Krona", "NOK": "Norwegian Krone", "DKK": "Danish Krone"}
        start, end = path.strip("/").split("..")
        wanted = params["symbols"].split(",")
        return {"base": "EUR", "rates": {
            day: {c: v for c, v in quotes.items() if c in wanted}
            for day, quotes in self.per_euro.items() if start <= day <= end}}


@pytest.fixture
def api(monkeypatch, tmp_path):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient

    from api import currencies, reports, transactions
    from api.auth import get_current_user
    from database import FinanceDatabase

    db = FinanceDatabase(db_path=str(tmp_path / "rates.db"))
    db.set_preference("display_currency", "EUR")
    app = FastAPI()
    for module, prefix in ((currencies, "/api/currencies"), (reports, "/api/reports"),
                           (transactions, "/api/transactions")):
        monkeypatch.setattr(module, "db", db)
        app.include_router(module.router, prefix=prefix)
    user = type("User", (), {"is_admin": True, "username": "admin"})()
    app.dependency_overrides[get_current_user] = lambda: user
    client = TestClient(app, raise_server_exceptions=False)
    client.db, client.user = db, user
    return client


def ids(db, name):
    with db.db_connection(commit=False) as conn:
        return tuple(conn.execute(
            "SELECT tt.id, ts.id FROM transaction_types tt "
            "JOIN transaction_subtypes ts ON ts.type_id = tt.id "
            "WHERE tt.name = ? ORDER BY ts.id LIMIT 1", (name,)).fetchone())


def account(db, currency="SEK", name="Kort"):
    return db.add_account({"name": name, "owner_id": db.get_owners()[0]["id"], "balance": 0.0,
                           "opening_balance": 0.0, "opening_date": "2026-01-01",
                           "currency": currency, "account_type": "checking",
                           "create_initial_validation": False})


def book(db, account_id, amount, day, category):
    type_id, subtype_id = ids(db, category)
    return db.add_transaction({"account_id": account_id, "amount": amount, "currency": "SEK",
                               "transaction_date": day, "type_id": type_id,
                               "subtype_id": subtype_id, "description": "", "destinataire": "X"})


@pytest.fixture
def sek(api):
    """A SEK card: 10,000 SEK of salary in January, 2,000 SEK spent in March."""
    card = account(api.db)
    book(api.db, card, 10000, "2026-01-05", "Salary")
    book(api.db, card, -2000, "2026-03-10", "Food")
    exchange_rates.refresh(api.db, today=TODAY, get=FakeECB())
    return card


# ── fetching ─────────────────────────────────────────────────────────────────

def test_the_quotes_are_turned_into_euros_per_unit():
    rates = exchange_rates.fetch_rates(date(2026, 1, 1), date(2026, 1, 31), ["SEK"], get=FakeECB())
    assert rates == {"2026-01-02": {"SEK": 0.1}, "2026-01-30": {"SEK": 0.1}}


def test_a_long_history_is_fetched_a_year_at_a_time():
    fake = FakeECB()
    exchange_rates.fetch_rates(date(2023, 1, 1), date(2026, 3, 31), ["SEK"], get=fake)
    assert len(fake.calls) == 4


def test_the_first_refresh_fills_the_history_from_before_the_first_transaction(api, sek):
    history = {(h["code"], h["effective_date"]): (h["rate_to_eur"], h["source"])
               for h in api.db.get_exchange_rate_history()}
    assert history[("SEK", "2026-01-02")] == (pytest.approx(0.1), "ecb")
    assert history[("SEK", "2026-03-02")] == (pytest.approx(0.08), "ecb")
    # The copy of the hand-typed rate made when the database was created is gone.
    assert all(source == "ecb" for (code, _), (_, source) in history.items() if code == "SEK")
    assert api.db.get_currency("SEK")["exchange_rate_to_eur"] == pytest.approx(0.08)


def test_the_next_refresh_fetches_only_the_new_days(api, sek):
    fake = FakeECB()
    exchange_rates.refresh(api.db, today=TODAY, get=fake)
    assert fake.calls[1][0] == "/2026-03-02..2026-03-31"


def test_a_currency_the_ecb_does_not_publish_keeps_its_rate(api):
    api.db.add_currency({"code": "XAU", "name": "Gold", "exchange_rate_to_eur": 2500.0})
    result = exchange_rates.refresh(api.db, today=TODAY, get=FakeECB())
    assert result["manual"] == ["XAU"]
    assert api.db.get_currency("XAU")["exchange_rate_to_eur"] == 2500.0


def test_an_unreachable_service_changes_nothing_and_is_tried_again(api):
    before = api.db.get_currency("SEK")["exchange_rate_to_eur"]
    run = lambda: exchange_rates.refresh(api.db, today=TODAY, get=FakeECB(fail=True))  # noqa: E731
    kwargs = dict(enabled=exchange_rates.ENABLED_PREFERENCE,
                  last_run=exchange_rates.LAST_RUN_PREFERENCE, what="exchange rate")
    assert price_refresh.refresh_if_due(api.db, run, TODAY, **kwargs) is False
    assert api.db.get_currency("SEK")["exchange_rate_to_eur"] == before
    assert api.db.get_preference(exchange_rates.LAST_RUN_PREFERENCE, "") == ""


def test_switched_off_it_does_not_call_the_service(api):
    api.db.set_preference(exchange_rates.ENABLED_PREFERENCE, "false")
    fake = FakeECB()
    assert price_refresh.refresh_if_due(
        api.db, lambda: exchange_rates.refresh(api.db, get=fake), TODAY,
        enabled=exchange_rates.ENABLED_PREFERENCE,
        last_run=exchange_rates.LAST_RUN_PREFERENCE) is False
    assert fake.calls == []


# ── converting at the date ───────────────────────────────────────────────────

def test_a_weekend_uses_the_last_working_day(api, sek):
    rates = api.db.get_rate_book()
    assert rates.rate("SEK", "2026-01-31") == pytest.approx(0.1)     # Saturday: Friday's
    assert rates.rate("SEK", "2026-03-01") == pytest.approx(0.1)     # Sunday before the change
    assert rates.rate("SEK", "2026-03-02") == pytest.approx(0.08)
    assert rates.rate("SEK", "2025-06-01") == pytest.approx(0.1)     # before the history: the oldest
    assert rates.rate("SEK") == pytest.approx(0.08)                  # no date: today's


def test_each_transaction_converts_at_the_rate_of_its_date(api, sek):
    """10,000 SEK earned at 0.10 and 2,000 SEK spent at 0.08: 1,000 and 160 EUR.
    At today's rate for both it would have been 800 and 160."""
    totals = api.get("/api/reports/income-vs-expenses",
                     params={"start_date": "2026-01-01", "end_date": "2026-03-31"}).json()
    assert (totals["income"], totals["expenses"]) == (pytest.approx(1000), pytest.approx(160))

    summary = api.get("/api/transactions/stats/summary",
                      params={"start_date": "2026-01-01", "end_date": "2026-03-31"}).json()
    assert (summary["total_income"], summary["total_expense"]) == (pytest.approx(1000),
                                                                   pytest.approx(160))
    owners = api.get("/api/transactions/stats/summary-by-owner",
                     params={"start_date": "2026-01-01", "end_date": "2026-03-31"}).json()
    assert owners["by_owner"][0]["income"] == pytest.approx(1000)


def test_money_flow_adds_up_at_each_rows_rate(api, sek):
    flow = api.get("/api/reports/where-money-went",
                   params={"start_date": "2026-01-01", "end_date": "2026-03-31"}).json()
    assert (flow["income"], flow["expenses"], flow["kept"]) == (
        pytest.approx(1000), pytest.approx(160), pytest.approx(840))


def test_a_balance_converts_at_todays_rate(api, sek):
    worth = api.get("/api/reports/net-worth").json()
    assert worth["cash"] == pytest.approx(8000 * 0.08)


def test_the_net_worth_trend_is_at_the_rates_of_each_date(api, sek):
    trend = api.get("/api/reports/net-worth/trend",
                    params={"start_date": "2026-01-01", "end_date": "2026-03-31"}).json()["trend"]
    cash = {point["date"]: point["cash"] for point in trend}
    assert cash["2026-02-01"] == pytest.approx(10000 * 0.1)     # 1,000 EUR then
    assert cash["2026-03-31"] == pytest.approx(8000 * 0.08)     # and 640 EUR now


def test_a_refund_in_another_currency_counts_at_the_rate_of_its_day(api, sek):
    """A 100 EUR expense refunded with 1,000 SEK in January (100 EUR then) is
    fully refunded, though 1,000 SEK is 80 EUR today."""
    euros = account(api.db, "EUR", "Checking")
    type_id, subtype_id = ids(api.db, "Food")
    expense = api.db.add_transaction({
        "account_id": euros, "amount": -100, "currency": "EUR", "transaction_date": "2026-01-10",
        "type_id": type_id, "subtype_id": subtype_id, "description": "", "destinataire": "Shop"})
    api.db.add_refund(expense, {"account_id": sek, "transaction_date": "2026-01-20", "amount": 1000})
    with pytest.raises(ValueError, match="left to refund"):
        api.db.add_refund(expense, {"account_id": euros, "transaction_date": "2026-03-20",
                                    "amount": 10})


# ── Settings › Currencies ────────────────────────────────────────────────────

def test_the_currencies_say_where_their_rate_comes_from(api, sek):
    api.db.add_currency({"code": "XAU", "name": "Gold", "exchange_rate_to_eur": 2500.0})
    listed = {c["code"]: c["rate_source"] for c in api.get("/api/currencies/").json()["currencies"]}
    assert listed == {"EUR": "base", "SEK": "ecb", "DKK": "ecb", "XAU": "manual"}


def test_refreshing_from_settings(api, monkeypatch):
    book(api.db, account(api.db), 10000, "2026-01-05", "Salary")
    monkeypatch.setattr(exchange_rates, "_get", FakeECB())
    response = api.post("/api/currencies/rates/refresh")
    assert response.status_code == 200, response.text
    assert set(response.json()["updated"]) == {"SEK", "DKK"}
    status = api.get("/api/currencies/rates/status").json()
    assert status["auto_refresh"] is True and status["rates_date"] == "2026-03-02"


def test_only_an_admin_refreshes_the_rates(api, monkeypatch):
    monkeypatch.setattr(exchange_rates, "_get", FakeECB())
    api.user.is_admin = False
    assert api.post("/api/currencies/rates/refresh").status_code == 403


def test_an_unreachable_service_is_reported(api, monkeypatch):
    monkeypatch.setattr(exchange_rates, "_get", FakeECB(fail=True))
    response = api.post("/api/currencies/rates/refresh")
    assert response.status_code == 502 and "could not be fetched" in response.json()["detail"]


# ── no silent 1:1 ────────────────────────────────────────────────────────────

def test_a_currency_in_use_cannot_be_switched_off(api, sek):
    response = api.put("/api/currencies/SEK", json={"is_active": False})
    assert response.status_code == 400 and "used by accounts" in response.json()["detail"]
    assert api.db.get_currency("SEK")["is_active"] == 1


def test_a_currency_without_a_rate_warns(api, caplog):
    rates = api.db.get_rate_book()
    with caplog.at_level(logging.WARNING, logger="database"):
        assert rates.convert(1000, "XYZ", "EUR") == 1000
    assert "No exchange rate for 'XYZ'" in caplog.text


def test_starting_again_no_longer_copies_the_current_rate(api, sek):
    from database import FinanceDatabase
    FinanceDatabase(db_path=api.db.db_path)          # what every start of the app does
    sources = {h["source"] for h in api.db.get_exchange_rate_history("SEK")}
    assert sources == {"ecb"}
