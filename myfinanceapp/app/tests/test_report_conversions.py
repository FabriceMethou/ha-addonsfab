"""
Reports read the exchange rates once, not once per amount (2.17.1).

Every foreign-currency amount in a report was converted by convert_currency,
which opens a database connection to read two rates. With DKK, SEK and NOK
accounts that grew with the history: a year's report opened 752 connections,
five years of spending trends 3,057 (1.6 s). The reports now read the rates
once per request; the figures are the same.

Run:
  cd app && JWT_SECRET_KEY=test PYTHONPATH=$PWD \
    ../.venv-dev/bin/python -m pytest tests/test_report_conversions.py -v
"""
import sqlite3
from datetime import date

import pytest
from dateutil.relativedelta import relativedelta

MONTHS = 4
PER_MONTH = 25


def type_ids(db, name):
    with db.db_connection(commit=False) as conn:
        return tuple(conn.execute(
            "SELECT tt.id, ts.id FROM transaction_types tt "
            "JOIN transaction_subtypes ts ON ts.type_id = tt.id "
            "WHERE tt.name = ? ORDER BY ts.id LIMIT 1", (name,)).fetchone())


@pytest.fixture
def history(api):
    """A SEK card with 100 expenses and a salary each month, over four months."""
    db = api.db
    account = db.add_account({"name": "Kort", "owner_id": db.get_owners()[0]["id"],
                              "balance": 0.0, "opening_balance": 0.0, "currency": "SEK",
                              "account_type": "checking", "create_initial_validation": False})
    food, salary = type_ids(db, "Food"), type_ids(db, "Salary")
    first = date.today().replace(day=1) - relativedelta(months=MONTHS)
    for m in range(MONTHS):
        day = first + relativedelta(months=m)
        db.add_transaction({"account_id": account, "amount": 20000, "currency": "SEK",
                            "transaction_date": day.isoformat(), "type_id": salary[0],
                            "subtype_id": salary[1], "description": "", "destinataire": "Work"})
        for n in range(PER_MONTH):
            db.add_transaction({"account_id": account, "amount": -100, "currency": "SEK",
                                "transaction_date": (day + relativedelta(days=n)).isoformat(),
                                "type_id": food[0], "subtype_id": food[1],
                                "description": "", "destinataire": "ICA"})
    return {"first": first, "food": food, "rate": db.get_exchange_rates_map()["SEK"]}


@pytest.fixture
def connections(monkeypatch):
    """How many database connections the code opens."""
    opened = {"n": 0}
    real = sqlite3.connect

    def counting(*args, **kwargs):
        opened["n"] += 1
        return real(*args, **kwargs)

    monkeypatch.setattr(sqlite3, "connect", counting)
    return opened


REPORTS = [
    "/api/reports/spending-trends?months={months}",
    "/api/reports/year-by-year?start_date={start}&end_date={end}",
    "/api/reports/monthly-summary?start_date={start}&end_date={end}",
    "/api/reports/spending-by-category?start_date={start}&end_date={end}",
    "/api/reports/income-vs-expenses?start_date={start}&end_date={end}",
    "/api/reports/category-breakdown?type_id={food}&months={months}",
    "/api/reports/net-worth/trend",
    "/api/reports/net-worth",
]


@pytest.mark.parametrize("report", REPORTS)
def test_a_report_does_not_open_a_connection_per_amount(api, history, connections, report):
    url = report.format(months=MONTHS + 1, start=history["first"].isoformat(),
                        end=date.today().isoformat(), food=history["food"][0])
    connections["n"] = 0
    response = api.get(url)
    assert response.status_code == 200, response.text
    # 104 SEK amounts: one connection each before.
    assert connections["n"] < 25, f"{connections['n']} connections for {url}"


def test_the_amounts_are_still_converted(api, history):
    """4 x 25 x 100 SEK spent and 4 x 20,000 SEK earned, in EUR at the stored rate."""
    rate = history["rate"]
    totals = api.get("/api/reports/income-vs-expenses", params={
        "start_date": history["first"].isoformat(), "end_date": date.today().isoformat()}).json()
    assert totals["expenses"] == pytest.approx(MONTHS * PER_MONTH * 100 * rate)
    assert totals["income"] == pytest.approx(MONTHS * 20000 * rate)

    worth = api.get("/api/reports/net-worth").json()
    assert worth["cash"] == pytest.approx(MONTHS * (20000 - PER_MONTH * 100) * rate)


def test_the_net_worth_trend_ends_on_the_balance(api, history):
    """The trend's ledger is summed by SQLite now: it still lands on the balance."""
    trend = api.get("/api/reports/net-worth/trend").json()["trend"]
    assert trend[-1]["cash"] == pytest.approx(
        MONTHS * (20000 - PER_MONTH * 100) * history["rate"])
