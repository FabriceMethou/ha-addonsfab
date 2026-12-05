"""
2.44.0: payments read from the phone, reviewed before anything is added.

The wordings are those Trade Republic and Google Wallet sent the household's
phone (December 2026), with names, shops and amounts changed.

- Every kind is read: card (in euros, abroad), Google Wallet card, "Confirm
  payment" (dropped), transfers sent and received, savings plan, Saveback,
  dividend; anything else is "unknown", never lost.
- The same payment from Trade Republic and Google Wallet is one proposal.
- Nothing is added until approved; Add writes the line through the usual
  routes (expense, transfer, loan payment, trade, income) and remembers the
  account, card or loan for the next one.
- A line already entered is pointed out; Skip, Already entered and Undo.

Run:
  cd app && JWT_SECRET_KEY=test PYTHONPATH=$PWD \
    $VENV/bin/python -m pytest tests/test_release_2_44_0.py -v
"""
import pytest

from phone_reader import GOOGLE_WALLET, TRADE_REPUBLIC, read
from tests.test_release_2_11_1 import add_account, add_broker, add_debt
from tests.test_release_2_39_0 import line

TR, GW = TRADE_REPUBLIC, GOOGLE_WALLET
NBSP = " "


# ── reading ─────────────────────────────────────────────────────────────────

@pytest.mark.parametrize("package, title, text, expected", [
    (TR, "Bakery", "Spent €8.40 at Bakery", {"kind": "card", "amount": 8.4, "payee": "Bakery"}),
    (TR, "Kiosk", "Spent NOK137.60 (€12.93) at Kiosk",
     {"kind": "card", "amount": 12.93, "original": "NOK 137.60", "payee": "Kiosk"}),
    (TR, "Confirm payment", "Please confirm an online payment with your card: NOK395.00 to Airline",
     {"kind": "confirm"}),
    (GW, "Supermarket Example oHG", "€31.37 with Trade Republic Visa Card ••1234",
     {"kind": "wallet_card", "amount": 31.37, "payee": "Supermarket Example oHG", "last4": "1234"}),
    (TR, "Scheduled transfer sent", f"You have sent 1,220.00{NBSP}€ to Jane Doe",
     {"kind": "transfer_out", "amount": 1220.0, "payee": "Jane Doe"}),
    (TR, "Transfer received", f"You have received 15,000.00{NBSP}€ from MR   JOHN DOE",
     {"kind": "transfer_in", "amount": 15000.0, "payee": "MR JOHN DOE"}),
    (TR, "Savings plan executed", "Your World Tech Fund (Acc) Savings Plan of €20.00 has been executed",
     {"kind": "savings_plan", "amount": 20.0, "security": "World Tech Fund (Acc)"}),
    (TR, "Saveback invested", "You earned and invested €15.00 in Saveback!",
     {"kind": "saveback", "amount": 15.0}),
    (TR, "Dividend received",
     "Example Moët Group paid a dividend of €5.50 per share today. You have received €0.95.",
     {"kind": "dividend", "amount": 0.95, "security": "Example Moët Group"}),
    (TR, "News", "A wording never seen", {"kind": "unknown"}),
])
def test_every_kind_is_read(package, title, text, expected):
    found = read(package, title, text)
    assert {k: found.get(k) for k in expected} == expected


# ── proposals ───────────────────────────────────────────────────────────────

_ms = iter(range(10_000))


def send(api, title, text, at="2026-12-04 13:16:08", package=TR, big=False):
    from datetime import datetime, timezone
    posted = int(datetime.strptime(at, "%Y-%m-%d %H:%M:%S").replace(tzinfo=timezone.utc).timestamp() * 1000)
    item = {"package": package, "title": title, "posted_at": posted, "key": f"k{next(_ms)}",
            ("big_text" if big else "text"): text}
    response = api.post("/api/capture/notifications", json={"items": [item]})
    assert response.status_code == 200, response.text


def proposals(api, status=None):
    params = {"status": status} if status else {}
    return api.get("/api/phone/proposals", params=params).json()["proposals"]


def waiting(api):
    return proposals(api, "new")


def test_confirm_messages_are_dropped(api):
    send(api, "Confirm payment", "Please confirm an online payment with your card: NOK395.00 to Airline")
    send(api, "Airline", "Spent NOK395.00 (€37.30) at Airline", at="2026-12-04 13:16:30", big=True)
    assert [p["kind"] for p in waiting(api)] == ["card"]
    assert [p["kind"] for p in proposals(api, "dropped")] == ["confirm"]


def test_the_same_payment_from_two_apps_is_one(api):
    send(api, "Supermarket", "Spent €31.37 at Supermarket", at="2026-12-05 14:49:11")
    send(api, "Supermarket Example oHG", "€31.37 with Trade Republic Visa Card ••1234",
         at="2026-12-05 14:49:17", package=GW)
    [kept] = waiting(api)
    assert (kept["app"], kept["payee"]) == ("Trade Republic", "Supermarket")
    assert [m["app"] for m in kept["merged"]] == ["Google Wallet"]


def test_wallet_first_then_trade_republic(api):
    send(api, "Shop oHG", "€9.99 with Trade Republic Visa Card ••1234", at="2026-12-05 10:00:00", package=GW)
    send(api, "Shop", "Spent €9.99 at Shop", at="2026-12-05 10:00:04")
    assert [p["app"] for p in waiting(api)] == ["Trade Republic"]


def test_far_apart_payments_stay_two(api):
    send(api, "Cafe", "Spent €3.50 at Cafe", at="2026-12-05 08:00:00")
    send(api, "Cafe oHG", "€3.50 with Trade Republic Visa Card ••1234", at="2026-12-05 11:00:00", package=GW)
    assert len(waiting(api)) == 2


def test_nothing_is_added_before_review(api):
    account = add_account(api.db, balance=1000.0)
    send(api, "Shop", "Spent €10.00 at Shop")
    assert api.db.get_account(account)["balance"] == 1000
    assert api.get("/api/transactions/").json()["transactions"] == []


# ── adding ──────────────────────────────────────────────────────────────────

def food(api):
    with api.db.db_connection(commit=False) as conn:
        return tuple(conn.execute("""SELECT tt.id, MIN(ts.id) FROM transaction_types tt
                                     JOIN transaction_subtypes ts ON ts.type_id = tt.id
                                     WHERE tt.name = 'Food'""").fetchone())


def test_a_card_payment_becomes_an_expense_and_teaches_the_account(api):
    account = add_account(api.db, balance=1000.0)
    type_id, subtype_id = food(api)
    send(api, "Kiosk", "Spent NOK137.60 (€12.93) at Kiosk")
    [p] = waiting(api)
    assert p["suggestion"]["account_id"] is None          # never seen: chosen in review
    response = api.post(f"/api/phone/proposals/{p['id']}/add", json={
        "account_id": account, "type_id": type_id, "subtype_id": subtype_id})
    assert response.status_code == 200, response.text
    [row] = api.get("/api/transactions/").json()["transactions"]
    assert (row["amount"], row["destinataire"], row["transaction_date"]) == (-12.93, "Kiosk", "2026-12-04")
    assert "NOK 137.60" in row["description"]
    assert api.db.get_account(account)["balance"] == pytest.approx(1000 - 12.93)
    # The next one already knows the account, and the shop's category.
    send(api, "Kiosk", "Spent €4.00 at Kiosk", at="2026-12-05 09:00:00")
    [nxt] = waiting(api)
    assert nxt["suggestion"]["account_id"] == account
    assert nxt["suggestion"]["category"]["subtype_id"] == subtype_id


def test_a_wallet_card_is_paired_once(api):
    account = add_account(api.db, balance=1000.0)
    type_id, subtype_id = food(api)
    send(api, "Shop oHG", "€9.99 with Trade Republic Visa Card ••1234", package=GW)
    [p] = waiting(api)
    api.post(f"/api/phone/proposals/{p['id']}/add", json={
        "account_id": account, "type_id": type_id, "subtype_id": subtype_id})
    send(api, "Other oHG", "€5.00 with Trade Republic Visa Card ••1234", package=GW, at="2026-12-06 10:00:00")
    assert waiting(api)[0]["suggestion"]["account_id"] == account


def test_a_transfer_to_a_person_can_be_a_loan_payment(api):
    account = add_account(api.db, balance=5000.0)
    loan = add_debt(api.db, account, principal=9000.0, rate=0.0, name="Car loan")
    send(api, "Scheduled transfer sent", f"You have sent 500.00{NBSP}€ to Mme Jane Doe")
    [p] = waiting(api)
    response = api.post(f"/api/phone/proposals/{p['id']}/add", json={"account_id": account, "loan_id": loan})
    assert response.status_code == 200, response.text
    assert api.db.get_debt(loan)["current_balance"] == pytest.approx(8500)
    send(api, "Scheduled transfer sent", f"You have sent 500.00{NBSP}€ to Mme Jane Doe",
         at="2027-01-04 09:00:00")
    assert waiting(api)[0]["suggestion"]["loan_id"] == loan


def test_transfers_between_your_accounts(api):
    tr = add_account(api.db, name="Main", balance=5000.0)
    other = add_account(api.db, name="Revolut", balance=1000.0)
    send(api, "Scheduled transfer sent", f"You have sent 1,220.00{NBSP}€ to John Doe")
    [out] = waiting(api)
    assert api.post(f"/api/phone/proposals/{out['id']}/add", json={
        "account_id": tr, "to_account_id": other}).status_code == 200
    assert (api.db.get_account(tr)["balance"], api.db.get_account(other)["balance"]) == (3780, 2220)
    send(api, "Transfer received", f"You have received 200.00{NBSP}€ from MR JOHN DOE", at="2026-12-06 09:00:00")
    [came] = waiting(api)
    assert api.post(f"/api/phone/proposals/{came['id']}/add", json={
        "account_id": tr, "from_account_id": other}).status_code == 200
    assert (api.db.get_account(tr)["balance"], api.db.get_account(other)["balance"]) == (3980, 2020)


@pytest.fixture
def fund(api):
    cash = add_account(api.db, name="Main", balance=5000.0)
    broker = add_broker(api.db, cash)
    security = api.db.add_security({"symbol": "WTF", "name": "WORLD TECH FUND (ACC)",
                                    "investment_type": "etf", "currency": "EUR"})
    holding = api.post("/api/investments/holdings", json={
        "security_id": security, "account_id": broker, "quantity": 2, "purchase_price": 10,
        "purchase_date": "2026-11-01"}).json()["holding_id"]
    api.db.update_holding_price(holding, 10.0)
    return {"cash": cash, "broker": broker, "holding": holding}


def test_a_savings_plan_is_a_buy_with_shares_to_check(api, fund):
    send(api, "Savings plan executed", "Your World Tech Fund (Acc) Savings Plan of €20.00 has been executed")
    [p] = waiting(api)
    assert (p["suggestion"]["holding_id"], p["suggestion"]["shares"]) == (fund["holding"], 2)
    response = api.post(f"/api/phone/proposals/{p['id']}/add", json={
        "holding_id": fund["holding"], "shares": 1.98})
    assert response.status_code == 200, response.text
    with api.db.db_connection(commit=False) as conn:
        buy = conn.execute("""SELECT shares, total_amount FROM investment_transactions
                               WHERE holding_id = ? AND transaction_type = 'buy'
                               ORDER BY id DESC LIMIT 1""", (fund["holding"],)).fetchone()
    assert (buy["shares"], buy["total_amount"]) == (pytest.approx(1.98), pytest.approx(20))


def test_saveback_is_income_and_a_buy(api, fund):
    send(api, "Savings plan executed", "Your World Tech Fund (Acc) Savings Plan of €20.00 has been executed")
    send(api, "Saveback invested", "You earned and invested €15.00 in Saveback!", at="2026-12-04 15:00:00")
    saveback = next(p for p in waiting(api) if p["kind"] == "saveback")
    assert saveback["suggestion"]["holding_id"] == fund["holding"]      # the plan's fund
    response = api.post(f"/api/phone/proposals/{saveback['id']}/add", json={
        "account_id": fund["cash"], "holding_id": fund["holding"], "shares": 1.5})
    assert response.status_code == 200, response.text
    income = [t for t in api.get("/api/transactions/").json()["transactions"]
              if t["subtype_name"] == "Saveback"]
    assert [t["amount"] for t in income] == [15]
    # Income in, the same 15 invested: the cash account ends where it was.
    assert api.db.get_account(fund["cash"])["balance"] == pytest.approx(5000 - 20)


def test_a_dividend(api, fund):
    send(api, "Dividend received",
         "World Tech Fund paid a dividend of €5.50 per share today. You have received €0.95.")
    [p] = waiting(api)
    response = api.post(f"/api/phone/proposals/{p['id']}/add", json={"holding_id": fund["holding"]})
    assert response.status_code == 200, response.text
    assert api.db.get_account(fund["cash"])["balance"] == pytest.approx(5000 - 20 + 0.95)


# ── review choices ──────────────────────────────────────────────────────────

def test_a_line_already_entered_is_pointed_out(api):
    account = add_account(api.db, balance=1000.0)
    line(api.db, account, -48.24, "2026-12-03", payee="Shop")
    send(api, "Shop", "Spent €48.24 at Shop")
    with api.db.db_connection(commit=True) as conn:
        conn.execute("INSERT INTO phone_links (what, key, account_id) VALUES ('cash', ?, ?)",
                     (f"|{TR}", account))
    [p] = waiting(api)
    assert p["possible_duplicate"]["transaction_date"] == "2026-12-03"
    assert api.post(f"/api/phone/proposals/{p['id']}/already").status_code == 200
    assert waiting(api) == [] and [x["status"] for x in proposals(api, "already")] == ["already"]


def test_skip_undo_and_no_second_add(api):
    send(api, "Shop", "Spent €5.00 at Shop")
    [p] = waiting(api)
    assert api.post(f"/api/phone/proposals/{p['id']}/skip").status_code == 200
    assert api.post(f"/api/phone/proposals/{p['id']}/skip").status_code == 400
    assert api.post(f"/api/phone/proposals/{p['id']}/reopen").status_code == 200
    assert [x["id"] for x in waiting(api)] == [p["id"]]


def test_not_understood_cannot_be_added(api):
    send(api, "News", "Something new happened")
    [p] = waiting(api)
    assert p["kind"] == "unknown"
    assert api.post(f"/api/phone/proposals/{p['id']}/add", json={}).status_code == 400


def test_the_menu_counter(api):
    send(api, "Shop", "Spent €5.00 at Shop")
    send(api, "Confirm payment", "Please confirm an online payment with your card: €5.00 to Shop")
    assert api.get("/api/phone/proposals/count").json() == {"waiting": 1}
