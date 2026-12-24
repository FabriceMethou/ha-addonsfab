"""
2.79.0: "Add it" on a bill due this month starts from its latest payment (or
from its loan), and "Last line entered" says when a line was last typed in.

Run:
  cd app && JWT_SECRET_KEY=test PYTHONPATH=$PWD \
    $VENV/bin/python -m pytest tests/test_add_a_bill.py -v
"""
from datetime import date

import pytest
from dateutil.relativedelta import relativedelta

from tests.test_faster_adding import food, spend  # noqa: F401  (food is a fixture)
from tests.test_release_2_11_1 import add_account, add_debt, pay
from tests.test_release_2_39_0 import line

FIRST = date.today().replace(day=1)


@pytest.fixture
def account(api):
    return add_account(api.db, balance=20000.0)


def paid(api, account, payee, months=range(6, 0, -1), amount=-50.0, **extra):
    return [line(api.db, account, amount, (FIRST - relativedelta(months=m)).isoformat(), payee=payee, **extra)
            for m in months]


def bills(api):
    return {b["payee"]: b for b in api.get("/api/reports/upcoming-bills").json()["soon"]}


def test_a_bill_starts_from_its_latest_payment(api, account):
    last = paid(api, account, "Gym")[-1]
    # Neither a refund nor the same shop in another category is its payment.
    line(api.db, account, -9.0, FIRST.isoformat(), payee="Gym", nth=1)
    api.db.add_transaction({"account_id": account, "amount": 5.0, "transaction_date": FIRST.isoformat(),
                            "currency": "EUR", "description": "", "destinataire": "Gym", "confirmed": True,
                            "refund_of_id": last, **{k: api.db.get_transaction(last)[k]
                                                     for k in ("type_id", "subtype_id")}})
    category = api.db.get_transaction(last)["type_name"]
    assert api.db.last_line_of_bill("Gym", category) == last


def test_only_a_bill_due_this_month_can_be_added(api, account):
    last = paid(api, account, "Gym")[-1]
    assert bills(api)["Gym"]["add"] == {"line_id": last}
    # Paid this month: its next one, if listed yet, is next month's.
    line(api.db, account, -50.0, date.today().isoformat(), payee="Gym")
    assert "Gym" not in bills(api) or bills(api)["Gym"]["add"] is None


def test_a_loan_offers_its_payment_until_it_is_paid(api, account):
    debt = add_debt(api.db, account, rate=0.0, name="Family loan")
    assert bills(api)["Family loan"]["add"] == {"loan_id": debt, "amount": 100, "account_id": account}
    assert pay(api, debt, 100.0, date=date.today().isoformat()).status_code == 200
    assert "Family loan" not in bills(api) or bills(api)["Family loan"]["add"] is None
    # What the app wrote for the loan is never offered as a line to copy.
    assert api.db.last_line_of_bill("Family loan", "Debt Principal") is None


def test_when_a_line_was_last_entered(api, account, food):  # noqa: F811
    entered = lambda: api.get("/api/transactions/last-entered").json()["entered_at"]  # noqa: E731
    assert entered() is None
    spend(api, food, account, "Lidl", 40)
    assert entered()[:4] == str(date.today().year) and entered().endswith("Z")
    with api.db.db_connection(commit=True) as conn:
        conn.execute("UPDATE transactions SET created_at = '2026-01-05 09:30:00'")
    assert entered() == "2026-01-05T09:30:00Z"
    # A trade does not count: correcting an old one writes its lines again.
    broker = api.db.add_account({"name": "Broker", "owner_id": api.db.get_owners()[0]["id"], "balance": 0.0,
                                 "opening_balance": 0.0, "currency": "EUR", "account_type": "investment",
                                 "linked_account_id": account, "opening_date": "2020-01-01"})
    security = api.db.add_security({"symbol": "X", "name": "Fund", "investment_type": "etf", "currency": "EUR"})
    holding = api.db.add_investment_holding({"account_id": broker, "security_id": security,
                                             "currency": "EUR", "current_price": 0})
    api.db.add_investment_transaction({
        "holding_id": holding, "transaction_type": "buy", "transaction_date": date.today().isoformat(),
        "shares": 2, "price_per_share": 50, "total_amount": 100, "fees": 0, "tax": 0, "currency": "EUR"})
    assert entered() == "2026-01-05T09:30:00Z"
