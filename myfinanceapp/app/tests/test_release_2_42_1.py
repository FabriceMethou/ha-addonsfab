"""
2.42.1: Reports › Review — loans and investments.

- In "What changed most" and the "By category" chart, "Debt" counts every
  loan payment, both its rows, once (the interest moves there from Debt
  Interest), as the Debt budget does since 2.41.0. An interest-free loan paid
  back showed as "Debt: spent less, €0".
- "Where the money went": spent, invested, paid back on loans and kept in
  cash, as the Money Flow and Monthly Summary tabs split it.

Run:
  cd app && JWT_SECRET_KEY=test PYTHONPATH=$PWD \
    $VENV/bin/python -m pytest tests/test_release_2_42_1.py -v
"""
import pytest

from tests.test_release_2_11_1 import add_account, add_debt, pay
from tests.test_release_2_15_0 import buy_shares
from tests.test_release_2_11_1 import add_broker
from tests.test_release_2_39_0 import get_review, line


@pytest.fixture
def family(api):
    db = api.db
    account = add_account(db, balance=20000.0)
    for month in range(1, 7):
        line(db, account, 3000.0, f"2026-{month:02d}-25", kind="income")
        line(db, account, -500.0, f"2026-{month:02d}-10")
    loan = add_debt(db, account, principal=9000.0, rate=0.0, name="Family loan")
    for month in range(2, 7):
        assert pay(api, loan, 300.0, date=f"2026-{month:02d}-01").status_code == 200
    return {"account": account, "loan": loan}


def debt_row(rows):
    return next((r for r in rows if r["category"] == "Debt"), None)


def test_debt_counts_what_was_paid_back(api, family):
    data = get_review(api, year=2026, month=6)
    assert data["debt_with_loans"] is True
    debt = debt_row(data["by_category"])
    assert (debt["amount"], debt["compared"], debt["with_loans"]) == (300, 300, True)
    # Paid back every month, as usual: not a change.
    assert debt_row(data["changes"]["up"] + data["changes"]["down"]) is None
    # Money out stays spending.
    assert data["totals"]["expenses"] == pytest.approx(500)


def test_a_month_paid_back_more_than_usual_is_a_change(api, family):
    pay(api, family["loan"], 1000.0, kind="extra", date="2026-06-15")
    up = get_review(api, year=2026, month=6)["changes"]["up"]
    assert (debt_row(up)["now"], debt_row(up)["before"]) == (1300, 300)


def test_interest_is_counted_once_under_debt(api):
    account = add_account(api.db, balance=20000.0)
    line(api.db, account, 3000.0, "2026-03-25", kind="income")
    loan = add_debt(api.db, account, principal=1200.0, rate=12.0, name="Car loan")
    pay(api, loan, 100.0, date="2026-03-01")
    data = get_review(api, year=2026, month=3)
    rows = {r["category"]: r["amount"] for r in data["by_category"]}
    assert rows["Debt"] == pytest.approx(100)
    assert "Debt Interest" not in rows
    # The interest is spending; the rest of the payment is not.
    interest = 1200 * 0.12 / 12
    assert data["totals"]["expenses"] == pytest.approx(interest)


def test_where_the_money_went_is_money_flows(api, family):
    broker = add_broker(api.db, family["account"])
    buy_shares(api, broker, quantity=2, price=100, date_="2026-06-12")
    data = get_review(api, year=2026, month=6)
    where = data["where_money_went"]
    flow = api.get("/api/reports/where-money-went", params={
        "start_date": "2026-06-01", "end_date": "2026-06-30"}).json()
    assert where["invested"] == pytest.approx(flow["net_invested"]) == pytest.approx(200)
    assert where["loan_repaid"] == pytest.approx(flow["loan_capital_repaid"]) == pytest.approx(300)
    assert where["kept"] == pytest.approx(flow["kept"]) == pytest.approx(3000 - 500 - 200 - 300)
    assert where["spent"] == pytest.approx(data["totals"]["expenses"])


def test_without_loans_debt_is_spending_only(api):
    account = add_account(api.db, balance=1000.0)
    line(api.db, account, 3000.0, "2026-03-25", kind="income")
    data = get_review(api, year=2026, month=3)
    assert data["debt_with_loans"] is False
    assert data["where_money_went"]["loan_repaid"] == 0
