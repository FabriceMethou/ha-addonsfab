"""
The two sides of a transfer, through the real API.

A transfer is two rows pointing at each other: the sending row, written first,
and the receiving row. Editing the receiving row as if it were the transfer
turned the transfer round, even when only its description changed: its amount
became negative and the sync made the sending row positive, so each balance
moved by twice the amount. The receiving row now keeps its money columns, the
web app edits a transfer through its sending row, and the Data check turns back
the transfers that were already reversed.

Run:
  cd app && JWT_SECRET_KEY=test PYTHONPATH=$PWD \
    ../.venv-dev/bin/python -m pytest tests/test_transfer_sides.py -v
"""
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)


def add_account(db, name, balance, currency="EUR"):
    return db.add_account({
        "name": name, "owner_id": db.get_owners()[0]["id"], "balance": balance,
        "opening_balance": balance, "currency": currency, "account_type": "checking",
        "create_initial_validation": False})


def transfer_type(db):
    with db.db_connection(commit=False) as conn:
        return tuple(conn.execute("""
            SELECT tt.id, ts.id FROM transaction_types tt
              JOIN transaction_subtypes ts ON ts.type_id = tt.id
             WHERE tt.category = 'transfer' AND tt.name NOT LIKE 'Debt%' LIMIT 1
        """).fetchone())


def balances(db):
    return {a["name"]: round(a["balance"], 2) for a in db.get_accounts()}


def rows(api):
    """The rows of the only transfer, sending first."""
    found = api.get("/api/transactions/", params={"limit": 100}).json()["transactions"]
    return sorted(found, key=lambda t: t["id"])


def setup_transfer(api, amount=500.0, transfer_amount=None, savings_currency="EUR"):
    db = api.db
    checking = add_account(db, "Checking", 1000.0)
    savings = add_account(db, "Savings", 0.0, savings_currency)
    type_id, subtype_id = transfer_type(db)
    response = api.post("/api/transactions/", json={
        "account_id": checking, "date": "2026-11-01", "amount": amount,
        "type_id": type_id, "subtype_id": subtype_id, "description": "to savings",
        "destinataire": "", "transfer_account_id": savings,
        "transfer_amount": transfer_amount})
    assert response.status_code == 200, response.text
    return checking, savings, type_id, subtype_id


def form(row, **changes):
    """What the edit form sends back for a row, with the user's changes."""
    return {"account_id": row["account_id"], "date": row["date"], "amount": abs(row["amount"]),
            "type_id": row["type_id"], "subtype_id": row["subtype_id"],
            "description": row["description"], "destinataire": row["destinataire"],
            "transfer_account_id": row["transfer_account_id"],
            "transfer_amount": row["transfer_amount"], "tags": row["tags"], **changes}


def reverse_by_hand(db, sending, receiving):
    """What the old edit did to a pair: both signs, and twice each amount on the balances."""
    with db.db_connection(commit=True) as conn:
        for row_id in (sending, receiving):
            account, amount = conn.execute(
                "SELECT account_id, amount FROM transactions WHERE id = ?", (row_id,)).fetchone()
            conn.execute("UPDATE transactions SET amount = ? WHERE id = ?", (-amount, row_id))
            conn.execute("UPDATE accounts SET balance = balance + ? WHERE id = ?", (-2 * amount, account))


# ── editing ──────────────────────────────────────────────────────────────────

def test_the_list_says_which_side_each_row_is(api):
    setup_transfer(api)
    sending, receiving = rows(api)
    assert (sending["transfer_side"], sending["amount"]) == ("sending", -500.0)
    assert (receiving["transfer_side"], receiving["amount"]) == ("receiving", 500.0)


def test_editing_the_receiving_side_no_longer_turns_the_transfer_round(api):
    """The 2.16.0 bug: Checking 500 -> 1500 and Savings 500 -> -500 on a description fix."""
    setup_transfer(api)
    _, receiving = rows(api)
    response = api.put(f"/api/transactions/{receiving['id']}",
                       json=form(receiving, description="to savings (fixed)"))
    assert response.status_code == 200, response.text
    sending, receiving = rows(api)
    assert (sending["amount"], receiving["amount"]) == (-500.0, 500.0)
    assert receiving["description"] == "to savings (fixed)"
    assert balances(api.db) == {"Checking": 500.0, "Savings": 500.0}


def test_moving_money_from_the_receiving_side_is_refused(api):
    setup_transfer(api)
    _, receiving = rows(api)
    response = api.put(f"/api/transactions/{receiving['id']}", json=form(receiving, amount=600))
    assert response.status_code == 400
    assert 'transfer from "Checking"' in response.json()["detail"]
    assert balances(api.db) == {"Checking": 500.0, "Savings": 500.0}


def test_the_sending_side_still_edits_both(api):
    setup_transfer(api)
    sending, _ = rows(api)
    response = api.put(f"/api/transactions/{sending['id']}", json=form(sending, amount=600))
    assert response.status_code == 200, response.text
    sending, receiving = rows(api)
    assert (sending["amount"], receiving["amount"]) == (-600.0, 600.0)
    assert balances(api.db) == {"Checking": 400.0, "Savings": 600.0}


def test_deleting_from_the_receiving_side_still_removes_both(api):
    setup_transfer(api)
    _, receiving = rows(api)
    assert api.delete(f"/api/transactions/{receiving['id']}").status_code == 200
    assert rows(api) == []
    assert balances(api.db) == {"Checking": 1000.0, "Savings": 0.0}


# ── the Data check ───────────────────────────────────────────────────────────

def reversed_repair(api):
    report = api.get("/api/settings/data-check").json()
    return next(r for r in report["repairs"] if r["id"] == "reversed_transfers")


def test_a_reversed_transfer_is_listed_then_turned_back(api):
    setup_transfer(api)
    sending, receiving = rows(api)
    reverse_by_hand(api.db, sending["id"], receiving["id"])
    assert balances(api.db) == {"Checking": 1500.0, "Savings": -500.0}

    repair = reversed_repair(api)
    assert repair["count"] == 1
    assert repair["items"] == [
        "2026-11-01: 500.00 EUR from Checking to Savings, booked the other way round"]

    response = api.post("/api/settings/data-check/repair", json={"repair": "reversed_transfers"})
    assert response.json()["repaired"] == 1
    sending, receiving = rows(api)
    assert (sending["amount"], receiving["amount"]) == (-500.0, 500.0)
    assert balances(api.db) == {"Checking": 500.0, "Savings": 500.0}
    assert api.db.verify_balances() == []
    assert reversed_repair(api)["count"] == 0


def test_a_reversed_cross_currency_transfer_keeps_each_amount(api):
    """410 EUR sent, 3,054.40 DKK received: each row keeps its own amount."""
    setup_transfer(api, amount=410.0, transfer_amount=3054.40, savings_currency="DKK")
    sending, receiving = rows(api)
    reverse_by_hand(api.db, sending["id"], receiving["id"])

    api.post("/api/settings/data-check/repair", json={"repair": "reversed_transfers"})
    sending, receiving = rows(api)
    assert (sending["amount"], sending["transfer_amount"]) == (-410.0, 3054.40)
    assert (receiving["amount"], receiving["transfer_amount"]) == (3054.40, 410.0)
    assert balances(api.db) == {"Checking": 590.0, "Savings": 3054.40}


def test_a_transfer_entered_the_other_way_is_not_reversed(api):
    """Money going Savings -> Checking is entered on Savings: its sending row is negative."""
    db = api.db
    checking = add_account(db, "Checking", 1000.0)
    savings = add_account(db, "Savings", 800.0)
    type_id, subtype_id = transfer_type(db)
    api.post("/api/transactions/", json={
        "account_id": savings, "date": "2026-11-02", "amount": 300, "type_id": type_id,
        "subtype_id": subtype_id, "description": "", "destinataire": "",
        "transfer_account_id": checking})
    assert reversed_repair(api)["count"] == 0


# ── a transfer needs its other side ──────────────────────────────────────────

def test_a_transfer_without_the_other_account_is_refused(api):
    db = api.db
    checking = add_account(db, "Checking", 1000.0)
    type_id, subtype_id = transfer_type(db)
    base = {"account_id": checking, "date": "2026-11-03", "amount": 100, "type_id": type_id,
            "subtype_id": subtype_id, "description": "", "destinataire": ""}
    nowhere = api.post("/api/transactions/", json=base)
    to_itself = api.post("/api/transactions/", json={**base, "transfer_account_id": checking})
    assert (nowhere.status_code, nowhere.json()["detail"]) == (400, "Choose the account the money goes to")
    assert (to_itself.status_code, to_itself.json()["detail"]) == (400, "A transfer goes to another account")
    assert balances(db) == {"Checking": 1000.0}
