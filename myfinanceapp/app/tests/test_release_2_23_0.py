"""
2.23.0: categories cleaned up after the trades moved to the Transactions page.

- The categories the app looks up by name (Investments, Investment Income,
  Debt Interest, Debt Principal, Transfer) and the subcategories only it files
  rows under cannot be renamed, moved or deleted: the app would recreate them
  and leave the old rows under the renamed copy.
- Leftovers seeded by older versions and no longer written by the app are
  removed at start while nothing uses them, and are not seeded any more.
- The Categories page shows how many lines each subcategory holds, and can
  move the lines entered by hand to another subcategory (a trade's or loan
  payment's rows stay; a refund follows its expense; a transfer only goes to a
  transfer category). Moving a subcategory to another category takes its
  lines along.
- A category of the transfer kind other than "Transfer" (Work expenses, Money
  borrowed) counts as neither income nor spending, needs no second account,
  and keeps the direction it is given.
- Money that came in, filed as income by older versions, can become a refund
  of the expense it pays back.

Run:
  cd app && JWT_SECRET_KEY=test PYTHONPATH=$PWD \
    $VENV/bin/python -m pytest tests/test_release_2_23_0.py -v
"""
import pytest

from database import FinanceDatabase
from tests.test_release_2_11_1 import add_account, add_broker, add_expense
from tests.test_release_2_15_0 import buy_shares


def hierarchy(api):
    return api.get("/api/categories/hierarchy").json()["categories"]


def category(api, name):
    return next(c for c in hierarchy(api) if c["name"] == name)


def sub(api, cat, name):
    return next(s for s in category(api, cat)["subtypes"] if s["name"] == name)


def new_category(api, name, kind, sub_name):
    type_id = api.post("/api/categories/types", json={
        "name": name, "category": kind}).json()["type_id"]
    subtype_id = api.post("/api/categories/subtypes", json={
        "type_id": type_id, "name": sub_name}).json()["subtype_id"]
    return type_id, subtype_id


def row(db, transaction_id):
    return db.get_transaction(transaction_id)


# ── the app's own categories ────────────────────────────────────────────────

@pytest.mark.parametrize("name", ["Investments", "Investment Income", "Transfer"])
def test_the_apps_categories_keep_their_name_and_stay(api, name):
    type_id = category(api, name)["id"]
    assert category(api, name)["app_managed"] is True
    assert api.put(f"/api/categories/types/{type_id}", json={"name": "Renamed"}).status_code == 400
    assert api.delete(f"/api/categories/types/{type_id}").status_code == 400
    assert api.put(f"/api/categories/types/{type_id}", json={"color": "#123456"}).status_code == 200


def test_the_apps_subcategories_cannot_be_renamed_or_deleted(api):
    purchase = sub(api, "Investments", "Securities Purchase")
    assert purchase["app_owned"] is True
    assert api.put(f"/api/categories/subtypes/{purchase['id']}",
                   json={"name": "Buys"}).status_code == 400
    assert api.delete(f"/api/categories/subtypes/{purchase['id']}").status_code == 400


# ── leftovers ───────────────────────────────────────────────────────────────

def test_a_new_database_has_no_leftovers(api):
    names = {(c["name"], s["name"]) for c in hierarchy(api) for s in c["subtypes"]}
    for leftover in [("Investments", "Investment Fees"), ("Investments", "Trading Costs"),
                     ("Investment Income", "Sale Proceeds"), ("Debt", "Mortgage"),
                     ("Debt", "Loan Payment")]:
        assert leftover not in names
    assert "Envelope" not in {c["name"] for c in hierarchy(api)}
    assert ("Investment Income", "Interest") in names


def test_an_old_leftover_goes_at_start_unless_used(tmp_path):
    path = str(tmp_path / "old.db")
    db = FinanceDatabase(db_path=path)
    with db.db_connection(commit=True) as conn:
        debt = conn.execute("SELECT id FROM transaction_types WHERE name = 'Debt'").fetchone()[0]
        conn.execute("INSERT INTO transaction_subtypes (type_id, name) VALUES (?, 'Mortgage')", (debt,))
        conn.execute("INSERT INTO transaction_subtypes (type_id, name) VALUES (?, 'Loan Payment')", (debt,))
        used = conn.execute("SELECT id FROM transaction_subtypes WHERE name = 'Loan Payment'").fetchone()[0]
    account = add_account(db)
    db.add_transaction({"account_id": account, "amount": -10.0, "transaction_date": "2026-02-01",
                        "currency": "EUR", "type_id": debt, "subtype_id": used,
                        "description": "kept", "destinataire": "x", "confirmed": True})

    restarted = FinanceDatabase(db_path=path)
    with restarted.db_connection(commit=False) as conn:
        left = {r[0] for r in conn.execute(
            "SELECT name FROM transaction_subtypes WHERE type_id = ?", (debt,))}
    assert "Mortgage" not in left
    assert "Loan Payment" in left          # one line still uses it


# ── counts and moving lines ─────────────────────────────────────────────────

def test_each_subcategory_says_how_many_lines_it_holds(api):
    db = api.db
    account = add_account(db)
    add_expense(db, account)
    add_expense(db, account)
    counted = [s for c in hierarchy(api) for s in c["subtypes"] if s["transaction_count"]]
    assert [(s["transaction_count"], s["manual_count"]) for s in counted] == [(2, 2)]


def test_lines_entered_by_hand_move_and_the_trades_stay(api):
    """The gold payments filed under Securities Purchase by hand."""
    db = api.db
    cash = add_account(db, balance=10000.0)
    broker = add_broker(db, cash)
    buy_shares(api, broker)                                     # a real trade
    purchase = sub(api, "Investments", "Securities Purchase")
    between = sub(api, "Transfer", "Between Accounts")
    gold = db.add_account({"name": "Gold", "owner_id": db.get_owners()[0]["id"],
                           "balance": 0.0, "currency": "EUR", "account_type": "investment"})
    # As older versions let it be entered: a transfer filed under the trade's
    # subcategory. The form refuses that now (see the test below).
    between_row = api.post("/api/transactions/", json={
        "account_id": cash, "date": "2026-04-01", "amount": 150, "type_id": between["type_id"],
        "subtype_id": between["id"], "description": "gold", "transfer_account_id": gold})
    assert between_row.status_code == 200, between_row.text
    with db.db_connection(commit=True) as conn:
        conn.execute("UPDATE transactions SET type_id = ?, subtype_id = ? WHERE description = 'gold'",
                     (purchase["type_id"], purchase["id"]))

    assert sub(api, "Investments", "Securities Purchase")["manual_count"] == 2   # both sides
    moved = api.post(f"/api/categories/subtypes/{purchase['id']}/move-rows",
                     json={"to_subtype_id": between["id"]})
    assert moved.json()["moved"] == 2
    after = sub(api, "Investments", "Securities Purchase")
    assert (after["transaction_count"], after["manual_count"]) == (1, 0)
    assert sub(api, "Transfer", "Between Accounts")["transaction_count"] == 2


def test_a_line_cannot_be_filed_by_hand_under_the_apps_subcategory(api):
    db = api.db
    purchase = sub(api, "Investments", "Securities Purchase")
    response = api.post("/api/transactions/", json={
        "account_id": add_account(db), "date": "2026-04-01", "amount": 150,
        "type_id": purchase["type_id"], "subtype_id": purchase["id"], "description": "x"})
    assert response.status_code == 400 and "Investment trade" in response.json()["detail"]


def test_a_transfer_only_moves_to_a_transfer_category(api):
    db = api.db
    cash, other = add_account(db), add_account(db, "Other")
    purchase = sub(api, "Investments", "Securities Purchase")
    between = sub(api, "Transfer", "Between Accounts")
    api.post("/api/transactions/", json={
        "account_id": cash, "date": "2026-04-01", "amount": 150, "type_id": between["type_id"],
        "subtype_id": between["id"], "description": "x", "transfer_account_id": other})
    with db.db_connection(commit=True) as conn:
        conn.execute("UPDATE transactions SET type_id = ?, subtype_id = ?",
                     (purchase["type_id"], purchase["id"]))
    _, food = new_category(api, "Fees", "expense", "Bank fee")
    response = api.post(f"/api/categories/subtypes/{purchase['id']}/move-rows",
                        json={"to_subtype_id": food})
    assert response.status_code == 400 and "transfer" in response.json()["detail"]


def test_nothing_moves_into_the_apps_subcategories(api):
    db = api.db
    add_expense(db, add_account(db))
    source = next(s for c in hierarchy(api) for s in c["subtypes"] if s["transaction_count"])
    purchase = sub(api, "Investments", "Securities Purchase")
    assert api.post(f"/api/categories/subtypes/{source['id']}/move-rows",
                    json={"to_subtype_id": purchase["id"]}).status_code == 400


def test_a_subcategory_moved_to_another_category_takes_its_lines(api):
    """Debt › Bank Fee moved to a new "Bank & fees" category."""
    db = api.db
    debt = category(api, "Debt")
    fee = api.post("/api/categories/subtypes", json={
        "type_id": debt["id"], "name": "Bank Fee"}).json()["subtype_id"]
    line = db.add_transaction({"account_id": add_account(db), "amount": -5.0,
                               "transaction_date": "2026-02-01", "currency": "EUR",
                               "type_id": debt["id"], "subtype_id": fee, "description": "fee",
                               "destinataire": "Bank", "confirmed": True})
    bank_type = api.post("/api/categories/types", json={
        "name": "Bank & fees", "category": "expense"}).json()["type_id"]

    assert api.put(f"/api/categories/subtypes/{fee}", json={"type_id": bank_type}).status_code == 200
    assert row(db, line)["type_id"] == bank_type


# ── neither income nor spending ─────────────────────────────────────────────

def test_a_work_expense_needs_no_account_and_keeps_its_direction(api):
    db = api.db
    account = add_account(db, balance=1000.0)
    work, costs = new_category(api, "Work expenses", "transfer", "Advanced")
    paid_back = api.post("/api/transactions/", json={
        "account_id": account, "date": "2026-03-01", "amount": 300, "type_id": work,
        "subtype_id": costs, "description": "employer"})
    charged = api.post("/api/transactions/", json={
        "account_id": account, "date": "2026-05-01", "amount": -290, "type_id": work,
        "subtype_id": costs, "description": "card"})
    assert paid_back.status_code == charged.status_code == 200, paid_back.text

    assert db.get_account(account)["balance"] == pytest.approx(1010)
    stats = api.get("/api/transactions/stats/summary").json()
    assert (stats["total_income"], stats["total_expense"]) == (0, 0)


def test_the_transfer_category_still_needs_its_second_account(api):
    db = api.db
    between = sub(api, "Transfer", "Between Accounts")
    response = api.post("/api/transactions/", json={
        "account_id": add_account(db), "date": "2026-03-01", "amount": 10,
        "type_id": between["type_id"], "subtype_id": between["id"], "description": "x"})
    assert response.status_code == 400


# ── income that was a refund ────────────────────────────────────────────────

@pytest.fixture
def hotel_and_refund(api):
    db = api.db
    account = add_account(db, balance=5000.0)
    hotel = add_expense(db, account, amount=-1000.0, date="2026-03-01")
    income = category(api, "Other Income")
    refund_sub = api.post("/api/categories/subtypes", json={
        "type_id": income["id"], "name": "Refund"}).json()["subtype_id"]
    old_style = db.add_transaction({
        "account_id": account, "amount": 771.36, "transaction_date": "2026-03-30",
        "currency": "EUR", "type_id": income["id"], "subtype_id": refund_sub,
        "description": "", "destinataire": "Hotel", "confirmed": True})
    return {"account": account, "hotel": hotel, "old": old_style}


def test_income_becomes_a_refund_of_its_expense(api, hotel_and_refund):
    db = api.db
    hotel, old = hotel_and_refund["hotel"], hotel_and_refund["old"]
    before = db.get_account(hotel_and_refund["account"])["balance"]

    response = api.post(f"/api/transactions/{old}/make-refund", json={"expense_id": hotel})
    assert response.status_code == 200, response.text

    converted = row(db, old)
    assert converted["refund_of_id"] == hotel
    assert converted["type_id"] == row(db, hotel)["type_id"]
    assert db.get_account(hotel_and_refund["account"])["balance"] == before
    stats = api.get("/api/transactions/stats/summary").json()
    assert stats["total_income"] == 0
    assert stats["total_expense"] == pytest.approx(1000 - 771.36)


def test_a_refund_cannot_exceed_its_expense(api, hotel_and_refund):
    db = api.db
    small = add_expense(db, hotel_and_refund["account"], amount=-100.0, date="2026-03-02")
    response = api.post(f"/api/transactions/{hotel_and_refund['old']}/make-refund",
                        json={"expense_id": small})
    assert response.status_code == 400 and "left to refund" in response.json()["detail"]


def test_money_going_out_cannot_become_a_refund(api, hotel_and_refund):
    response = api.post(f"/api/transactions/{hotel_and_refund['hotel']}/make-refund",
                        json={"expense_id": hotel_and_refund["hotel"]})
    assert response.status_code == 400
