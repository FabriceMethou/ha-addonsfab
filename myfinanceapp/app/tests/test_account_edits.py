"""
Editing an account, through the real API.

The edit form sent back the balance it had loaded, and the server wrote it: an
expense saved while the form was open (by the other person, say) disappeared
from the balance on the next rename. The currency could change under existing
transactions, and a new opening balance or date left the balance as it was.

Run:
  cd app && JWT_SECRET_KEY=test PYTHONPATH=$PWD \
    ../.venv-dev/bin/python -m pytest tests/test_account_edits.py -v
"""
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)


def add_account(db, name="Card", balance=1000.0, **extra):
    return db.add_account({
        "name": name, "owner_id": db.get_owners()[0]["id"], "balance": balance,
        "opening_balance": balance, "currency": "EUR", "account_type": "checking",
        "create_initial_validation": False, **extra})


def expense_type(db):
    with db.db_connection(commit=False) as conn:
        return tuple(conn.execute("""
            SELECT tt.id, ts.id FROM transaction_types tt
              JOIN transaction_subtypes ts ON ts.type_id = tt.id
             WHERE tt.category = 'expense' AND tt.name NOT LIKE 'Debt%' LIMIT 1
        """).fetchone())


def spend(api, account, amount, date="2026-11-10"):
    type_id, subtype_id = expense_type(api.db)
    response = api.post("/api/transactions/", json={
        "account_id": account, "date": date, "amount": amount, "type_id": type_id,
        "subtype_id": subtype_id, "description": "", "destinataire": "Shop"})
    assert response.status_code == 200, response.text


def account(api, account_id):
    return next(a for a in api.get("/api/accounts/").json()["accounts"] if a["id"] == account_id)


def form(row, **changes):
    """What the edit form sends: everything, the balance it loaded included."""
    return {"name": row["name"], "bank_id": row["bank_id"], "owner_id": row["owner_id"],
            "account_type": row["account_type"], "balance": row["balance"],
            "currency": row["currency"], "opening_date": row["opening_date"],
            "opening_balance": row["opening_balance"], **changes}


def test_a_rename_keeps_an_expense_saved_while_the_form_was_open(api):
    card = add_account(api.db)
    loaded = account(api, card)             # the form opens: 1000
    spend(api, card, 50)                    # meanwhile, an expense: 950
    response = api.put(f"/api/accounts/{card}", json=form(loaded, name="Daily card"))
    assert response.status_code == 200, response.text
    row = account(api, card)
    assert (row["name"], row["balance"]) == ("Daily card", 950.0)


def test_the_balance_cannot_be_typed_over(api):
    card = add_account(api.db)
    api.put(f"/api/accounts/{card}", json=form(account(api, card), balance=5000))
    assert account(api, card)["balance"] == 1000.0


def test_the_currency_is_fixed_once_the_account_has_transactions(api):
    card = add_account(api.db)
    empty = add_account(api.db, name="New")
    spend(api, card, 50)
    refused = api.put(f"/api/accounts/{card}", json=form(account(api, card), currency="DKK"))
    assert refused.status_code == 400
    assert "transactions in EUR" in refused.json()["detail"]
    assert api.put(f"/api/accounts/{empty}",
                   json=form(account(api, empty), currency="DKK")).status_code == 200
    assert (account(api, card)["currency"], account(api, empty)["currency"]) == ("EUR", "DKK")


def test_accounts_say_how_many_transactions_they_have(api):
    card = add_account(api.db)
    spend(api, card, 50)
    spend(api, card, 20)
    assert account(api, card)["transaction_count"] == 2


def test_a_new_opening_balance_moves_the_balance(api):
    card = add_account(api.db)
    spend(api, card, 50)
    api.put(f"/api/accounts/{card}", json=form(account(api, card), opening_balance=1200))
    assert account(api, card)["balance"] == 1150.0
    assert api.db.verify_balances() == []


def test_a_new_opening_date_leaves_earlier_rows_to_the_opening_balance(api):
    card = add_account(api.db, opening_date="2026-01-01")
    spend(api, card, 50, date="2026-01-10")
    spend(api, card, 20, date="2026-03-10")
    assert account(api, card)["balance"] == 930.0

    # Opened in February: the January expense is in the opening balance already.
    api.put(f"/api/accounts/{card}", json=form(account(api, card), opening_date="2026-02-01"))
    assert account(api, card)["balance"] == 980.0
    assert api.db.find_stale_historical_flags() == []

    # Back to January: it counts again.
    api.put(f"/api/accounts/{card}", json=form(account(api, card), opening_date="2026-01-01"))
    assert account(api, card)["balance"] == 930.0
    assert api.db.verify_balances() == []


# ── rows dated before the opening date ───────────────────────────────────────

def test_rows_before_the_opening_date_are_flagged_by_the_data_check(api):
    """Found in real data: 45 rows from 2025 on accounts opened 29 Dec 2025, unflagged.

    The balance already leaves them out, by date; deleting one moved it anyway.
    """
    db = api.db
    card = add_account(db, opening_date="2026-02-01")
    spend(api, card, 30, date="2026-03-01")                # 970
    type_id, subtype_id = expense_type(db)
    with db.db_connection(commit=True) as conn:            # as an opening date set later left it
        early = conn.execute("""
            INSERT INTO transactions (account_id, transaction_date, amount, currency, description,
                                      destinataire, type_id, subtype_id, confirmed, is_historical)
            VALUES (?, '2026-01-10', -50, 'EUR', '', 'Shop', ?, ?, 1, 0)
        """, (card, type_id, subtype_id)).lastrowid
    assert db.verify_balances() == [] and account(api, card)["balance"] == 970.0

    report = api.get("/api/settings/data-check").json()
    repair = next(r for r in report["repairs"] if r["id"] == "unflagged_before_opening")
    assert repair["count"] == 1
    assert repair["items"] == ["Card: 1 transaction from 2026-01-10 to 2026-01-10, opened 2026-02-01"]

    api.post("/api/settings/data-check/repair", json={"repair": "unflagged_before_opening"})
    assert account(api, card)["balance"] == 970.0          # nothing moves
    assert api.delete(f"/api/transactions/{early}").status_code == 200
    assert account(api, card)["balance"] == 970.0          # and deleting it no longer does
    assert db.verify_balances() == []
