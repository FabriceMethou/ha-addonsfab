"""
2.67.0: feedback from using 2.49 to 2.66.

1. Filtering the Transactions page on "Debt" shows every loan payment (both
   its rows), as the Debt budget counts them; the list found none of them.
2. A budget's lines: the Transactions page filtered on its category, person
   and period gives exactly what the budget counts (filters owner_id).
3. Any ordinary line of money coming in can become money received from a
   loan, and keeps its recipient (the lender).
5. A note changes alone, on any line, a loan payment's included; a loan
   payment's own note changes without recording the payment again.
6. What an expense was for (`occasion`): usual (NULL), holiday, friends &
   family. Still spending, still in its budget; the budget, the Review and
   the transaction filters show it apart.
7. The phone app may accept a proposal as suggested, skip it, or mark it
   already entered; nothing else.

Run:
  cd app && JWT_SECRET_KEY=test PYTHONPATH=$PWD \
    $VENV/bin/python -m pytest tests/test_release_2_67_0.py -v
"""
import pytest

from api.auth import PHONE_REVIEW_PATH
from tests.test_release_2_11_1 import add_account, add_debt, pay, payment_rows
from tests.test_release_2_39_0 import category, get_review, line
from tests.test_release_2_44_0 import food, send, waiting
from tests.test_sign_in_security import app, bearer, phone_key  # noqa: F401  (app is a fixture)


def debt_type(db):
    with db.db_connection(commit=False) as conn:
        return conn.execute("SELECT id FROM transaction_types WHERE name = 'Debt' "
                            "AND category = 'expense'").fetchone()[0]


def listed(api, **params):
    response = api.get("/api/transactions/", params=params)
    assert response.status_code == 200, response.text
    return response.json()


# 1. Debt shows the loan payments ───────────────────────────────────────────

def test_debt_filter_lists_both_rows_of_a_loan_payment(api):
    account = add_account(api.db, balance=5000.0)
    debt = add_debt(api.db, account, principal=1000.0, rate=12.0)
    assert pay(api, debt, 100.0, date="2026-03-02").status_code == 200
    data = listed(api, type_id=debt_type(api.db))
    assert data["total"] == 2
    assert {t["type_name"] for t in data["transactions"]} == {"Debt Interest", "Debt Principal"}
    summary = api.get("/api/transactions/stats/summary", params={"type_id": debt_type(api.db)}).json()
    assert summary["total_transactions"] == 2


def test_another_category_does_not_take_loan_payments(api):
    account = add_account(api.db, balance=5000.0)
    debt = add_debt(api.db, account)
    pay(api, debt, 100.0, date="2026-03-02")
    food_type, _ = food(api)
    assert listed(api, type_id=food_type)["total"] == 0


def test_by_category_counts_a_loan_payment_once(api):
    account = add_account(api.db, balance=5000.0)
    debt = add_debt(api.db, account, rate=0.0, name="Family loan")
    pay(api, debt, 300.0, date="2026-03-02")
    data = api.get("/api/reports/category-breakdown", params={
        "type_id": debt_type(api.db), "start_date": "2026-03-01", "end_date": "2026-03-31"}).json()
    assert data["summary"]["total"] == pytest.approx(300)


# 2. A budget's lines ───────────────────────────────────────────────────────

def test_a_budgets_lines_are_what_it_counts(api):
    db = api.db
    owners = db.get_owners()
    mine = add_account(db, name="Mine", owner=owners[0]["id"])
    type_id, _ = category(db, "expense", 0)
    line(db, mine, -40.0, "2026-03-05")
    line(db, mine, -60.0, "2026-03-20", occasion="holiday")
    line(db, mine, -99.0, "2026-04-01")                  # next month
    response = api.post("/api/budgets/", json={
        "type_id": type_id, "amount": 500, "period": "monthly", "owner_id": owners[0]["id"],
        "currency": "EUR", "start_date": "2026-01-01"})
    assert response.status_code == 200, response.text
    [b] = [b for b in db.get_budget_vs_actual(2026, 3)["categories"] if b["type_id"] == type_id]
    assert b["actual"] == pytest.approx(100)
    assert b["by_occasion"] == {"holiday": pytest.approx(60)}
    data = listed(api, type_id=type_id, owner_id=owners[0]["id"],
                  start_date="2026-03-01", end_date="2026-03-31")
    assert -sum(t["amount"] for t in data["transactions"]) == pytest.approx(b["actual"])


# 3. Money received from a loan ─────────────────────────────────────────────

def test_a_transfer_kind_line_becomes_a_loan_received_and_keeps_the_lender(api):
    db = api.db
    account = add_account(db, balance=0.0)
    debt = add_debt(db, account, principal=9000.0, rate=0.0, name="Car loan")
    with db.db_connection(commit=False) as conn:
        borrowed = conn.execute("""SELECT tt.id, ts.id FROM transaction_types tt
                                     JOIN transaction_subtypes ts ON ts.type_id = tt.id
                                    WHERE tt.category = 'transfer' AND tt.name != 'Transfer'
                                    LIMIT 1""").fetchone()
    if borrowed is None:
        pytest.skip("no transfer-kind category other than Transfer in the seed")
    row = db.add_transaction({
        "account_id": account, "amount": 9000.0, "transaction_date": "2026-01-10", "currency": "EUR",
        "type_id": borrowed[0], "subtype_id": borrowed[1], "description": "",
        "destinataire": "Mom", "confirmed": True})
    response = api.post(f"/api/debts/{debt}/received/from/{row}")
    assert response.status_code == 200, response.text
    moved = db.get_transaction(row)
    assert moved["destinataire"] == "Mom"
    assert db.loans_received()["Car loan"] == pytest.approx(9000)


# 5. Notes ──────────────────────────────────────────────────────────────────

def test_a_note_changes_alone_on_a_loan_payment_row(api):
    account = add_account(api.db, balance=5000.0)
    debt = add_debt(api.db, account)
    pay(api, debt, 100.0, date="2026-03-02")
    [payment] = payment_rows(api.db, debt)
    response = api.put(f"/api/transactions/{payment['transaction_id']}", json={"description": "March"})
    assert response.status_code == 200, response.text
    assert api.db.get_transaction(payment["transaction_id"])["description"] == "March"


def test_a_loan_payments_note_keeps_its_rows(api):
    account = add_account(api.db, balance=5000.0)
    debt = add_debt(api.db, account)
    pay(api, debt, 100.0, date="2026-03-02")
    [before] = payment_rows(api.db, debt)
    balance = api.db.get_account(account)["balance"]
    response = api.put(f"/api/debts/payments/{before['id']}", json={"notes": "Paid early"})
    assert response.status_code == 200, response.text
    [after] = payment_rows(api.db, debt)
    assert (after["id"], after["transaction_id"], after["notes"]) == \
        (before["id"], before["transaction_id"], "Paid early")
    assert api.db.get_account(account)["balance"] == balance


# 6. Usual or exceptional ───────────────────────────────────────────────────

def test_an_occasion_is_set_on_add_edit_and_in_bulk(api):
    db = api.db
    account = add_account(db)
    type_id, subtype_id = category(db, "expense", 0)
    made = api.post("/api/transactions/", json={
        "account_id": account, "date": "2026-03-01", "amount": 30, "type_id": type_id,
        "subtype_id": subtype_id, "destinataire": "Hotel", "occasion": "holiday"})
    assert made.status_code == 200, made.text
    first = made.json()["transaction_id"]
    assert db.get_transaction(first)["occasion"] == "holiday"
    assert api.put(f"/api/transactions/{first}", json={"occasion": None}).status_code == 200
    assert db.get_transaction(first)["occasion"] is None
    second = line(db, account, -20.0, "2026-03-02")
    response = api.post("/api/transactions/occasion",
                        json={"transaction_ids": [first, second], "occasion": "family"})
    assert response.json()["changed"] == 2
    assert listed(api, occasion="family")["total"] == 2
    assert listed(api, occasion="exceptional")["total"] == 2
    assert listed(api, occasion="usual")["total"] == 0


def test_an_unknown_occasion_is_refused(api):
    account = add_account(api.db)
    type_id, subtype_id = category(api.db, "expense", 0)
    response = api.post("/api/transactions/", json={
        "account_id": account, "date": "2026-03-01", "amount": 30, "type_id": type_id,
        "subtype_id": subtype_id, "occasion": "party"})
    assert response.status_code == 422
    assert api.post("/api/transactions/occasion",
                    json={"transaction_ids": [1], "occasion": "party"}).status_code == 422
    assert api.get("/api/transactions/", params={"occasion": "party"}).status_code == 400


def test_review_shows_the_exceptional_part_of_spending(api):
    db = api.db
    account = add_account(db)
    line(db, account, 2000.0, "2026-03-01", kind="income")
    line(db, account, -100.0, "2026-03-05")
    line(db, account, -250.0, "2026-03-10", occasion="holiday")
    line(db, account, -50.0, "2026-03-12", occasion="family")
    review = get_review(api, year=2026, month=3)
    assert review["totals"]["expenses"] == pytest.approx(400)       # still spending
    assert review["exceptional"] == {"total": pytest.approx(300), "usual": pytest.approx(100),
                                     "by_occasion": {"holiday": pytest.approx(250),
                                                     "family": pytest.approx(50)}}


# 7. Reviewing on the phone ─────────────────────────────────────────────────

def test_accept_adds_the_suggestion(api):
    account = add_account(api.db, balance=1000.0)
    type_id, subtype_id = food(api)
    send(api, "Kiosk", "Spent €4.00 at Kiosk")
    [first] = waiting(api)
    assert api.post(f"/api/phone/proposals/{first['id']}/accept").status_code == 400   # nothing known yet
    api.post(f"/api/phone/proposals/{first['id']}/add", json={
        "account_id": account, "type_id": type_id, "subtype_id": subtype_id})
    send(api, "Kiosk", "Spent €6.00 at Kiosk", at="2026-12-05 09:00:00")
    [nxt] = waiting(api)
    response = api.post(f"/api/phone/proposals/{nxt['id']}/accept")
    assert response.status_code == 200, response.text
    assert waiting(api) == []
    assert api.db.get_account(account)["balance"] == pytest.approx(990)


def test_the_phone_key_may_review_and_nothing_more():
    for path in ("/api/phone/proposals/12/accept", "/api/phone/proposals/12/skip",
                 "/api/phone/proposals/12/already"):
        assert PHONE_REVIEW_PATH.fullmatch(path)
    for path in ("/api/phone/proposals/12/add", "/api/phone/proposals/12/done",
                 "/api/phone/proposals/12/reopen", "/api/phone/proposals/x/accept",
                 "/api/phone/proposals/12/accept/more"):
        assert not PHONE_REVIEW_PATH.fullmatch(path)


def test_a_phone_key_passes_the_gate_for_review_only(app, monkeypatch):  # noqa: F811
    from api import phone
    monkeypatch.setattr(phone, "_proposal", lambda _id: {"status": "skipped"})
    app.app.include_router(phone.router, prefix="/api/phone")
    _, created = phone_key(app)
    key = bearer(created["key"])
    # Past the gate, the route answers "already reviewed"; else the gate says 403.
    for action in ("accept", "skip", "already"):
        assert app.post(f"/api/phone/proposals/1/{action}", headers=key).status_code == 400
    for action in ("add", "reopen"):
        response = app.post(f"/api/phone/proposals/1/{action}", json={}, headers=key)
        assert (response.status_code, response.json()["detail"]) == \
            (403, "A phone access key can only read")
