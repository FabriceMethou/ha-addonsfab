"""
2.41.0: a budget on the "Debt" category counts every loan payment.

A loan payment files its interest under Debt Interest and the part that pays
the loan back under Debt Principal (neither income nor spending), so a budget
on "Debt" saw none of it: an interest-free family loan never showed in it.
Now the Debt budget counts each payment once, whole, beside the lines filed
under Debt by hand, everywhere budgets are read (Budgets page, alerts, Review).

The Review also shows what was paid back on loans beside Money out (it is not
spending: what the loan paid for was, when it was bought), extra payments
included.

Run:
  cd app && JWT_SECRET_KEY=test PYTHONPATH=$PWD \
    $VENV/bin/python -m pytest tests/test_release_2_41_0.py -v
"""
import pytest

from tests.test_release_2_11_1 import add_account, add_debt, pay


def debt_category(db):
    """The "Debt" category every database has (an expense), with a subcategory."""
    with db.db_connection(commit=True) as conn:
        type_id = conn.execute(
            "SELECT id FROM transaction_types WHERE name = 'Debt' AND category = 'expense'"
        ).fetchone()[0]
        subtype_id = conn.execute(
            "INSERT INTO transaction_subtypes (type_id, name) VALUES (?, 'Bank Fee test')",
            (type_id,)).lastrowid
    return type_id, subtype_id


@pytest.fixture
def debt_budget(api):
    db = api.db
    account = add_account(db, balance=10000.0)
    type_id, subtype_id = debt_category(db)
    response = api.post("/api/budgets/", json={
        "type_id": type_id, "amount": 500.0, "period": "monthly", "start_date": "2026-01-01"})
    assert response.status_code == 200, response.text
    return {"account": account, "type_id": type_id, "subtype_id": subtype_id}


def spent(api, month=2):
    rows = api.get(f"/api/budgets/vs-actual/2026/{month}").json()["categories"]
    return next(r for r in rows if r["type_name"] == "Debt")


def test_an_interest_free_payment_counts_in_the_debt_budget(api, debt_budget):
    loan = add_debt(api.db, debt_budget["account"], principal=5000.0, rate=0.0, name="Family loan")
    assert pay(api, loan, 400.0, date="2026-02-03").status_code == 200
    row = spent(api)
    assert row["actual"] == pytest.approx(400)
    assert row["difference"] == pytest.approx(100)
    # Only in the month it was paid.
    assert spent(api, month=3)["actual"] == 0


def test_a_payment_with_interest_counts_once_and_whole(api, debt_budget):
    loan = add_debt(api.db, debt_budget["account"], principal=1000.0, rate=12.0)
    assert pay(api, loan, 100.0, date="2026-02-01").status_code == 200
    assert spent(api)["actual"] == pytest.approx(100)


def test_lines_filed_under_debt_still_count(api, debt_budget):
    db = api.db
    db.add_transaction({
        "account_id": debt_budget["account"], "amount": -5.0, "transaction_date": "2026-02-10",
        "currency": "EUR", "type_id": debt_budget["type_id"],
        "subtype_id": debt_budget["subtype_id"], "description": "", "destinataire": "Bank",
        "confirmed": True})
    loan = add_debt(db, debt_budget["account"], principal=5000.0, rate=0.0, name="Family loan")
    pay(api, loan, 400.0, date="2026-02-03")
    assert spent(api)["actual"] == pytest.approx(405)


def test_an_old_payment_still_filed_under_debt_is_not_counted_twice(api, debt_budget):
    db = api.db
    loan = add_debt(db, debt_budget["account"], principal=5000.0, rate=0.0, name="Family loan")
    pay(api, loan, 400.0, date="2026-02-03")
    # Payments from before the split into Interest and Principal kept their
    # rows under Debt.
    with db.db_connection(commit=True) as conn:
        conn.execute("""UPDATE transactions SET type_id = ?, subtype_id = ?
                         WHERE id IN (SELECT principal_transaction_id FROM debt_payments
                                      UNION SELECT transaction_id FROM debt_payments)""",
                     (debt_budget["type_id"], debt_budget["subtype_id"]))
    assert spent(api)["actual"] == pytest.approx(400)


def test_the_review_shows_it_too(api, debt_budget):
    loan = add_debt(api.db, debt_budget["account"], principal=5000.0, rate=0.0, name="Family loan")
    pay(api, loan, 400.0, date="2026-02-03")
    budgets = api.get("/api/reports/review", params={"year": 2026, "month": 2}).json()["budgets"]
    debt = next(b for b in budgets["budgets"] if b["name"] == "Debt")
    assert (debt["spent"], debt["kept"]) == (pytest.approx(400), True)


def test_without_a_debt_budget_nothing_changes(api):
    account = add_account(api.db, balance=10000.0)
    loan = add_debt(api.db, account, principal=5000.0, rate=0.0, name="Family loan")
    pay(api, loan, 400.0, date="2026-02-03")
    assert api.get("/api/budgets/vs-actual/2026/2").json()["categories"] == []


def test_the_review_shows_what_was_paid_back_beside_money_out(api, debt_budget):
    loan = add_debt(api.db, debt_budget["account"], principal=5000.0, rate=0.0, name="Family loan")
    pay(api, loan, 400.0, date="2026-02-03")
    pay(api, loan, 600.0, kind="extra", date="2026-02-20")
    pay(api, loan, 400.0, date="2026-03-03")
    data = api.get("/api/reports/review", params={"year": 2026, "month": 2}).json()
    assert data["loan_repaid"] == pytest.approx(1000)
    assert data["loans"][0]["capital_repaid"] == pytest.approx(1000)
    # Still not spending.
    assert data["totals"]["expenses"] == 0
