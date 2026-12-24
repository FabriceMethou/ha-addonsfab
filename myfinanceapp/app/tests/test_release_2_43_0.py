"""
2.43.0: loan repayments everywhere debt is shown (after the 2.42.1 audit).

A loan payment files its interest as spending and the part that pays the loan
back as neither income nor spending, so an interest-free loan was invisible
outside the Debts page and the budgets:

1. Bills coming up lists each active loan's monthly payment on its day (next
   month once this month's is recorded; late when the day passed; never more
   than what is owed), in place of the interest lines the detection found.
2. The new-look dashboard shows "Paid back on loans" (from investment
   activity's loan_capital_repaid) and its lines (flow `loan_repaid`).
3. Spending Trends: "Debt" counts loan payments (both rows); the month's
   spending total does not change.
4. By Category › Debt lists each loan's payments as "<loan> (paid back)".
5. Overview › Cash flow shows loans paid back and investments apart (page).
6. The spending forecast gives this month's loans still due and next month's
   loan payments beside the forecast.

Run:
  cd app && JWT_SECRET_KEY=test PYTHONPATH=$PWD \
    $VENV/bin/python -m pytest tests/test_release_2_43_0.py -v
"""
from datetime import date

import pytest

from api import reports
from tests.test_release_2_11_1 import add_account, add_debt, pay
from tests.test_release_2_39_0 import line


@pytest.fixture
def loan(api):
    account = add_account(api.db, balance=20000.0)
    debt = add_debt(api.db, account, principal=9000.0, rate=0.0, name="Family loan")
    with api.db.db_connection(commit=True) as conn:
        conn.execute("UPDATE debts SET monthly_payment = 300, payment_day = 28 WHERE id = ?", (debt,))
    return {"account": account, "debt": debt}


# 1. Bills coming up ───────────────────────────────────────────────────────

def test_a_loan_is_a_bill_on_its_day(api, loan):
    bills = reports.loan_bills(api.db, "EUR", today=date(2026, 3, 10))
    assert bills == [{"payee": "Family loan", "category": "Loan payment", "amount": 300,
                      "kind": "monthly", "due_date": "2026-03-28", "late": False,
                      "add": {"loan_id": loan["debt"], "amount": 300, "account_id": loan["account"]}}]


def test_once_paid_it_is_due_next_month(api, loan):
    pay(api, loan["debt"], 300.0, date="2026-03-02")
    bills = reports.loan_bills(api.db, "EUR", today=date(2026, 3, 10), soon_days=60)
    assert [b["due_date"] for b in bills] == ["2026-04-28"]


def test_a_day_passed_without_payment_is_late(api, loan):
    bills = reports.loan_bills(api.db, "EUR", today=date(2026, 3, 30))
    assert (bills[0]["due_date"], bills[0]["late"]) == ("2026-03-28", True)


def test_never_more_than_is_owed(api, loan):
    with api.db.db_connection(commit=True) as conn:
        conn.execute("UPDATE debts SET current_balance = 120 WHERE id = ?", (loan["debt"],))
    assert reports.loan_bills(api.db, "EUR", today=date(2026, 3, 10))[0]["amount"] == 120


def test_the_bills_list_has_the_loan(api, loan):
    data = api.get("/api/reports/upcoming-bills", params={"days": 62}).json()
    assert "Family loan" in [b["payee"] for b in data["soon"]]
    assert data["soon_total"] == pytest.approx(sum(b["amount"] for b in data["soon"]))


# 2. The dashboard's figure and its lines ──────────────────────────────────

def test_the_lines_paid_back_on_loans(api, loan):
    pay(api, loan["debt"], 300.0, date="2026-03-02")
    rows = api.get("/api/transactions/", params={
        "flow": "loan_repaid", "start_date": "2026-03-01", "end_date": "2026-03-31"}).json()
    assert [t["amount"] for t in rows["transactions"]] == [-300]
    activity = api.get("/api/investments/monthly", params={
        "start_date": "2026-03-01", "end_date": "2026-03-31"}).json()
    assert activity["loan_capital_repaid"] == pytest.approx(300)


# 3. Spending Trends ───────────────────────────────────────────────────────

def test_spending_trends_count_loans_under_debt(api, loan):
    line(api.db, loan["account"], -50.0, "2026-03-05")
    pay(api, loan["debt"], 300.0, date="2026-03-02")
    data = api.get("/api/reports/spending-trends", params={
        "start_date": "2026-03-01", "end_date": "2026-03-31"}).json()
    march = data["trends"][0]
    assert data["debt_with_loans"] is True
    assert march["groups"]["Debt"] == pytest.approx(300)
    assert march["total_expenses"] == pytest.approx(50)     # still spending only
    sub = api.get("/api/reports/spending-trends", params={
        "start_date": "2026-03-01", "end_date": "2026-03-31", "category": "Debt"}).json()
    assert sub["trends"][0]["groups"] == {"Family loan (paid back)": pytest.approx(300)}


# 4. By Category › Debt ────────────────────────────────────────────────────

def test_by_category_debt_lists_the_loan(api, loan):
    pay(api, loan["debt"], 300.0, date="2026-03-02")
    with api.db.db_connection(commit=False) as conn:
        debt_type = conn.execute("SELECT id FROM transaction_types WHERE name = 'Debt'").fetchone()[0]
    data = api.get("/api/reports/category-breakdown", params={
        "type_id": debt_type, "start_date": "2026-03-01", "end_date": "2026-03-31"}).json()
    assert data["with_loans"] is True
    assert [(s["name"], s["amount"]) for s in data["subcategories"]] == \
        [("Family loan (paid back)", pytest.approx(300))]
    assert data["summary"]["total"] == pytest.approx(300)


def test_another_category_is_unchanged(api, loan):
    pay(api, loan["debt"], 300.0, date="2026-03-02")
    with api.db.db_connection(commit=False) as conn:
        food = conn.execute("SELECT id FROM transaction_types WHERE name = 'Food'").fetchone()[0]
    data = api.get("/api/reports/category-breakdown", params={
        "type_id": food, "start_date": "2026-03-01", "end_date": "2026-03-31"}).json()
    assert (data["with_loans"], data["summary"]["total"]) == (False, 0)


# 6. The forecast ──────────────────────────────────────────────────────────

def test_the_forecast_gives_the_loans(api, loan):
    data = api.get("/api/reports/spending-prediction").json()
    loans = data["prediction"]["loans"]
    assert loans["next_month"] == pytest.approx(300)
    assert all(b["payee"] == "Family loan" for b in loans["this_month_remaining"])


def test_the_forecast_debt_budget_counts_the_loans(api, loan):
    with api.db.db_connection(commit=False) as conn:
        debt_type = conn.execute("SELECT id FROM transaction_types WHERE name = 'Debt'").fetchone()[0]
    api.post("/api/budgets/", json={"type_id": debt_type, "amount": 350.0, "period": "monthly",
                                    "start_date": "2020-01-01"})
    today = date.today()
    # A few months of spending, or the forecast has nothing to work from.
    for k in range(1, 5):
        month = (today.replace(day=1) - __import__("datetime").timedelta(days=28 * k)).replace(day=5)
        line(api.db, loan["account"], -100.0, month.isoformat())
    pay(api, loan["debt"], 300.0, date=today.isoformat())
    comparison = api.get("/api/reports/spending-prediction").json()["prediction"]["budget_comparison"]
    debt = next(c for c in comparison["categories"] if c["category"] == "Debt")
    assert debt["this_month_spent"] == pytest.approx(300)
    assert debt["predicted"] >= 300          # next month's payment is in
    assert debt["with_loans"] is True
