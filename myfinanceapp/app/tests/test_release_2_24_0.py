"""
2.24.0: one payment back for several expenses, money received from a loan,
and many lines recategorized at once.

- A refund split over several expenses: money that came in once for three
  months of a shared subscription becomes one refund line per month, on the
  same account and date, adding up to what arrived. The balance does not move.
- "Loan received": a loan paid out in one go or in parts, each part a line
  that is neither income nor spending (Debt Principal › "<loan> (received)").
  The loan shows what was received; what is owed does not change; Monthly
  "loan capital repaid" still counts payments only. A line filed as income can
  become money received from a loan.
- Lines ticked on the Transactions page move to another subcategory in one go;
  a trade's or loan payment's lines and refunds are left as they are.

Run:
  cd app && JWT_SECRET_KEY=test PYTHONPATH=$PWD \
    $VENV/bin/python -m pytest tests/test_release_2_24_0.py -v
"""
import pytest

from tests.test_release_2_11_1 import add_account, add_broker, add_debt, add_expense
from tests.test_release_2_15_0 import buy_shares


def income_line(api, account, amount, date="2026-07-01", sub_name="Refund"):
    db = api.db
    income = next(c for c in api.get("/api/categories/hierarchy").json()["categories"]
                  if c["name"] == "Other Income")
    sub = next((s["id"] for s in income["subtypes"] if s["name"] == sub_name), None) or \
        api.post("/api/categories/subtypes", json={
            "type_id": income["id"], "name": sub_name}).json()["subtype_id"]
    return db.add_transaction({
        "account_id": account, "amount": amount, "transaction_date": date, "currency": "EUR",
        "type_id": income["id"], "subtype_id": sub, "description": "", "destinataire": "Louis",
        "confirmed": True})


def stats(api):
    return api.get("/api/transactions/stats/summary").json()


# ── split refunds ───────────────────────────────────────────────────────────

@pytest.fixture
def spotify(api):
    account = add_account(api.db, balance=1000.0)
    months = [add_expense(api.db, account, amount=-21.24, date=f"2026-0{m}-24") for m in (4, 5, 6)]
    return {"account": account, "months": months, "paid_back": income_line(api, account, 50.0)}


def test_one_payment_pays_back_several_expenses(api, spotify):
    db = api.db
    before = db.get_account(spotify["account"])["balance"]
    april, may, june = spotify["months"]
    response = api.post(f"/api/transactions/{spotify['paid_back']}/make-refund", json={"parts": [
        {"expense_id": april, "amount": 21.24}, {"expense_id": may, "amount": 21.24},
        {"expense_id": june, "amount": 7.52}]})
    assert response.status_code == 200, response.text

    lines = [db.get_transaction(i) for i in response.json()["transaction_ids"]]
    assert [(t["refund_of_id"], t["amount"]) for t in lines] == [
        (april, 21.24), (may, 21.24), (june, 7.52)]
    assert {t["transaction_date"] for t in lines} == {"2026-07-01"}
    assert db.get_account(spotify["account"])["balance"] == pytest.approx(before)
    assert db.verify_balances() == []
    assert stats(api)["total_income"] == 0
    assert stats(api)["total_expense"] == pytest.approx(3 * 21.24 - 50)


def test_the_parts_must_add_up_to_what_arrived(api, spotify):
    april, may, _ = spotify["months"]
    response = api.post(f"/api/transactions/{spotify['paid_back']}/make-refund", json={"parts": [
        {"expense_id": april, "amount": 21.24}, {"expense_id": may, "amount": 21.24}]})
    assert response.status_code == 400 and "add up to 50.00" in response.json()["detail"]


def test_no_part_exceeds_its_expense(api, spotify):
    april, may, _ = spotify["months"]
    response = api.post(f"/api/transactions/{spotify['paid_back']}/make-refund", json={"parts": [
        {"expense_id": april, "amount": 30.0}, {"expense_id": may, "amount": 20.0}]})
    assert response.status_code == 400 and "left to refund" in response.json()["detail"]


def test_one_expense_still_takes_the_whole_line(api, spotify):
    db = api.db
    big = add_expense(db, spotify["account"], amount=-80.0, date="2026-06-01")
    response = api.post(f"/api/transactions/{spotify['paid_back']}/make-refund",
                        json={"expense_id": big})
    assert response.status_code == 200, response.text
    assert db.get_transaction(spotify["paid_back"])["amount"] == 50.0


# ── money received from a loan ──────────────────────────────────────────────

@pytest.fixture
def loan(api):
    db = api.db
    account = add_account(db, balance=0.0)
    return {"account": account, "debt": add_debt(db, account, principal=20000.0, name="Maman")}


def receive(api, loan, amount, date):
    response = api.post(f"/api/debts/{loan['debt']}/received", json={
        "account_id": loan["account"], "amount": amount, "date": date})
    assert response.status_code == 200, response.text
    return response.json()["transaction_id"]


def the_debt(api, loan):
    return next(d for d in api.get("/api/debts/").json()["debts"] if d["id"] == loan["debt"])


def test_a_loan_received_in_parts_is_neither_income_nor_spending(api, loan):
    db = api.db
    receive(api, loan, 5000, "2026-01-04")
    receive(api, loan, 15000, "2026-01-05")

    assert db.get_account(loan["account"])["balance"] == pytest.approx(20000)
    assert stats(api)["total_income"] == 0
    debt = the_debt(api, loan)
    assert debt["received"] == pytest.approx(20000)
    assert debt["current_balance"] == pytest.approx(20000)       # still owed in full
    monthly = api.get("/api/investments/monthly",
                      params={"start_date": "2026-01-01", "end_date": "2026-01-31"}).json()
    assert monthly["loan_capital_repaid"] == 0


def test_a_line_filed_as_income_becomes_money_received(api, loan):
    db = api.db
    old = income_line(api, loan["account"], 15000.0, date="2026-01-05", sub_name="Loan")
    response = api.post(f"/api/debts/{loan['debt']}/received/from/{old}")
    assert response.status_code == 200, response.text
    assert stats(api)["total_income"] == 0
    assert the_debt(api, loan)["received"] == pytest.approx(15000)


def test_money_going_out_is_not_money_received(api, loan):
    spent = add_expense(api.db, loan["account"], amount=-10.0)
    assert api.post(f"/api/debts/{loan['debt']}/received/from/{spent}").status_code == 400


# ── many lines at once ──────────────────────────────────────────────────────

def test_ticked_lines_move_together_and_the_trades_stay(api):
    db = api.db
    cash = add_account(db, balance=10000.0)
    shop = [add_expense(db, cash, amount=-5.0) for _ in range(3)]
    buy_shares(api, add_broker(db, cash))
    trade_row = next(t["id"] for t in api.get("/api/transactions/").json()["transactions"]
                     if t["origin"] == "trade")
    fees = api.post("/api/categories/types", json={"name": "Bank & fees",
                                                    "category": "expense"}).json()["type_id"]
    fee = api.post("/api/categories/subtypes", json={"type_id": fees,
                                                     "name": "Bank fee"}).json()["subtype_id"]

    response = api.post("/api/transactions/recategorize", json={
        "transaction_ids": [*shop, trade_row], "subtype_id": fee})
    assert response.status_code == 200, response.text
    assert (response.json()["moved"], response.json()["skipped"]) == (3, 1)
    assert {db.get_transaction(i)["subtype_id"] for i in shop} == {fee}
    assert db.get_transaction(trade_row)["subtype_id"] != fee
