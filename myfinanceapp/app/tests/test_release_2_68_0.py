"""
2.68.0: an investment account's history, account fees, and checking any
account by hand at the month's close.

- On the Transactions page, an investment account also lists the trades of its
  holdings, whose money is booked on the linked bank account. Bank statement
  matching still compares only the lines booked on the account.
- Investments › Account Fees exists, can be filed by hand, and the investments
  report counts those lines with the trades' fees and in the yearly return.
- At the month's close, an account checked with its bank statement can also be
  ticked "I've checked it", by anyone, and taken back.

Run:
  cd app && JWT_SECRET_KEY=test PYTHONPATH=$PWD \
    $VENV/bin/python -m pytest tests/test_release_2_68_0.py -v
"""
import pytest

import month_close
from tests.test_release_2_11_1 import add_account
from tests.test_release_2_48_0 import add_users, sign_in, stamp, MONTH, END


@pytest.fixture
def broker(api):
    db = api.db
    cash = add_account(db, name="Main Checking")
    broker = add_account(db, name="CTO", balance=0.0, account_type="investment",
                         linked_account_id=cash)
    holding = db.add_investment_holding({
        "account_id": broker, "symbol": "ACME", "name": "Acme Corp",
        "investment_type": "stock", "currency": "EUR", "quantity": 0, "average_cost": 0})
    for kind, shares, price, day in (("buy", 10, 100.0, "2026-01-05"),
                                     ("sell", 4, 120.0, "2026-03-10"),
                                     ("dividend", None, None, "2026-04-01")):
        db.add_investment_transaction({
            "holding_id": holding, "transaction_type": kind, "transaction_date": day,
            "shares": shares, "price_per_share": price,
            "total_amount": 15.0 if kind == "dividend" else shares * price,
            "fees": 1.0 if kind != "dividend" else 0.0, "tax": 0.0, "currency": "EUR"})
    return {"cash": cash, "broker": broker, "holding": holding}


def account_fees(db):
    with db.db_connection(commit=False) as conn:
        row = conn.execute("""SELECT tt.id AS type_id, ts.id AS subtype_id FROM transaction_subtypes ts
                               JOIN transaction_types tt ON tt.id = ts.type_id
                              WHERE tt.name = 'Investments' AND ts.name = 'Account Fees'""").fetchone()
    return dict(row) if row else None


# ── 1. an investment account's history ───────────────────────────────────────

def test_an_investment_account_lists_its_trades(api, broker):
    listed = api.get("/api/transactions/", params={"account_id": broker["broker"]}).json()
    # buy, sale (capital + gain) and dividend: all booked on Main Checking.
    assert listed["total"] == 4
    assert {t["account_id"] for t in listed["transactions"]} == {broker["cash"]}
    summary = api.get("/api/transactions/stats/summary", params={"account_id": broker["broker"]})
    assert summary.status_code == 200, summary.text


def test_the_bank_account_keeps_its_own_lines(api, broker):
    listed = api.get("/api/transactions/", params={"account_id": broker["cash"]}).json()
    assert listed["total"] == 4


def test_statement_matching_still_sees_only_the_account_lines(api, broker):
    assert api.db.get_transactions({"account_id": broker["broker"]}) == []


# ── 2. account fees ──────────────────────────────────────────────────────────

def test_account_fees_can_be_filed_by_hand(api, broker):
    fees = account_fees(api.db)
    assert fees, "Investments › Account Fees is seeded"
    assert fees["subtype_id"] not in api.db.get_app_owned_subtype_ids()
    made = api.post("/api/transactions/", json={
        "account_id": broker["cash"], "date": "2026-06-30", "amount": -12.0,
        "type_id": fees["type_id"], "subtype_id": fees["subtype_id"],
        "description": "Custody fee"})
    assert made.status_code == 200, made.text
    assert api.db.get_transaction(made.json()["transaction_id"])["amount"] == -12.0


def test_the_report_counts_account_fees(api, broker):
    params = {"start_date": "2026-01-01", "end_date": "2026-12-31"}
    before = api.get("/api/reports/investments", params=params).json()["summary"]
    assert before["fees_and_tax"] == 2.0
    fees = account_fees(api.db)
    api.post("/api/transactions/", json={
        "account_id": broker["cash"], "date": "2026-06-30", "amount": -12.0,
        "type_id": fees["type_id"], "subtype_id": fees["subtype_id"]})
    after = api.get("/api/reports/investments", params=params).json()["summary"]
    assert after["fees_and_tax"] == 14.0
    assert after["period_return_pct"] < before["period_return_pct"]
    # The same through the account: the fee is on the bank account it is linked to.
    on_account = api.get("/api/reports/investments",
                         params={**params, "account_id": broker["broker"]}).json()["summary"]
    assert on_account["fees_and_tax"] == 14.0
    # Market gain is what prices did: fees do not change it.
    assert after["market_gain"] == before["market_gain"]


# ── 3. checking any account by hand ──────────────────────────────────────────

def test_a_statement_account_can_be_ticked_by_hand(api):
    add_users(api.db, "fab", "anna")
    current = add_account(api.db, name="Compte courant")
    sign_in(api, "anna")

    def card():
        state = api.get("/api/month-close/").json()
        return next(a for a in state["accounts"] if a["id"] == current)

    assert card()["checked"] is False and card()["manual"] is False
    response = api.post("/api/month-close/account-check", json={"month": MONTH, "account_id": current})
    assert response.status_code == 200, response.text
    assert card()["checked"] is True and card()["checked_by"] == "anna"
    api.post("/api/month-close/account-check", json={"month": MONTH, "account_id": current, "done": False})
    assert card()["checked"] is False
    # A statement stamp still does it on its own.
    stamp(api.db, current, END)
    assert card()["checked"] is True and card()["checked_by"] is None


def test_a_hand_account_still_ignores_stamps(api):
    current = add_account(api.db, name="Credit card")
    month_close.save_settings(api.db, account_ids=[current], manual_account_ids=[current])
    stamp(api.db, current, END)
    state = month_close.status(api.db)
    assert state["accounts"][0]["checked"] is False


# ── 4. an account fee from the trade form ────────────────────────────────────

def test_an_account_fee_lands_on_the_linked_bank_account(api, broker):
    before = api.db.get_account(broker["cash"])["balance"]
    made = api.post("/api/investments/account-fee", json={
        "account_id": broker["broker"], "transaction_date": "2026-06-30", "amount": 12.5})
    assert made.status_code == 200, made.text
    line = api.db.get_transaction(made.json()["transaction_id"])
    fees = account_fees(api.db)
    assert (line["account_id"], line["amount"], line["subtype_id"]) == (broker["cash"], -12.5, fees["subtype_id"])
    assert "CTO" in line["description"]
    assert api.db.get_account(broker["cash"])["balance"] == before - 12.5
    # It shows with the account's history and in the report.
    listed = api.get("/api/transactions/", params={"account_id": broker["broker"]}).json()
    assert listed["total"] == 5
    summary = api.get("/api/reports/investments",
                      params={"start_date": "2026-01-01", "end_date": "2026-12-31"}).json()["summary"]
    assert summary["fees_and_tax"] == 14.5


def test_an_account_without_a_bank_account_takes_its_own_fee(api):
    gold = add_account(api.db, name="Gold", balance=0.0, account_type="investment")
    made = api.post("/api/investments/account-fee", json={
        "account_id": gold, "transaction_date": "2026-06-30", "amount": 3, "notes": "Storage"})
    line = api.db.get_transaction(made.json()["transaction_id"])
    assert (line["account_id"], line["description"]) == (gold, "Storage")


def test_an_account_fee_needs_an_investment_account_and_an_amount(api, broker):
    for body in ({"account_id": broker["cash"], "amount": 5},
                 {"account_id": broker["broker"], "amount": 0}):
        response = api.post("/api/investments/account-fee", json={"transaction_date": "2026-06-30", **body})
        assert response.status_code == 400


def test_a_deleted_account_fees_subcategory_comes_back_when_needed(api, broker):
    with api.db.db_connection(commit=True) as conn:
        conn.execute("DELETE FROM transaction_subtypes WHERE name = 'Account Fees'")
    made = api.post("/api/investments/account-fee", json={
        "account_id": broker["broker"], "transaction_date": "2026-06-30", "amount": 2})
    assert made.status_code == 200, made.text
    assert account_fees(api.db)
