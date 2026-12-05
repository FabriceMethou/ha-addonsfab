"""
2.44.1: Phone payments — Accept as shown, or Modify in the usual window.

What Modify saves in the add window is learnt like an Accept: the account a
card's payments come from, where a person's transfers go, the loan they pay.

Run:
  cd app && JWT_SECRET_KEY=test PYTHONPATH=$PWD \
    $VENV/bin/python -m pytest tests/test_release_2_44_1.py -v
"""
import pytest

from tests.test_release_2_11_1 import add_account, add_debt, pay
from tests.test_release_2_44_0 import GW, NBSP, food, send, waiting


def test_modify_teaches_the_card_account(api):
    account = add_account(api.db, balance=1000.0)
    type_id, subtype_id = food(api)
    send(api, "Shop oHG", "€9.99 with Trade Republic Visa Card ••1234", package=GW)
    [p] = waiting(api)
    # What the add window saved:
    created = api.post("/api/transactions/", json={
        "account_id": account, "date": "2026-12-04", "amount": 9.99, "type_id": type_id,
        "subtype_id": subtype_id, "destinataire": "Shop"}).json()["transaction_id"]
    response = api.post(f"/api/phone/proposals/{p['id']}/done", json={"transaction_id": created})
    assert response.status_code == 200, response.text
    send(api, "Other oHG", "€5.00 with Trade Republic Visa Card ••1234", package=GW, at="2026-12-06 10:00:00")
    assert waiting(api)[0]["suggestion"]["account_id"] == account


def test_modify_teaches_the_loan(api):
    account = add_account(api.db, balance=5000.0)
    loan = add_debt(api.db, account, principal=9000.0, rate=0.0, name="Car loan")
    send(api, "Scheduled transfer sent", f"You have sent 500.00{NBSP}€ to Mme Jane Doe")
    [p] = waiting(api)
    payment = pay(api, loan, 500.0, date="2026-12-04").json()["payment_id"]
    assert api.post(f"/api/phone/proposals/{p['id']}/done", json={"payment_id": payment}).status_code == 200
    send(api, "Scheduled transfer sent", f"You have sent 500.00{NBSP}€ to Mme Jane Doe",
         at="2027-01-04 09:00:00")
    nxt = waiting(api)[0]["suggestion"]
    assert (nxt["loan_id"], nxt["account_id"]) == (loan, account)


def test_modify_teaches_a_transfer_received(api):
    tr = add_account(api.db, name="Main", balance=1000.0)
    other = add_account(api.db, name="Revolut", balance=1000.0)
    send(api, "Transfer received", f"You have received 200.00{NBSP}€ from MR JOHN DOE")
    [p] = waiting(api)
    transfer = next(c for c in api.get("/api/categories/hierarchy").json()["categories"]
                    if c["name"] == "Transfer")
    # Entered from the account it came from, to this one (the window's "incoming").
    created = api.post("/api/transactions/", json={
        "account_id": other, "date": "2026-12-04", "amount": 200, "type_id": transfer["id"],
        "subtype_id": transfer["subtypes"][0]["id"], "transfer_account_id": tr}).json()["transaction_id"]
    api.post(f"/api/phone/proposals/{p['id']}/done", json={"transaction_id": created})
    send(api, "Transfer received", f"You have received 50.00{NBSP}€ from MR JOHN DOE", at="2026-12-08 09:00:00")
    nxt = waiting(api)[0]["suggestion"]
    assert (nxt["account_id"], nxt["from_account_id"]) == (tr, other)


def test_done_without_details_still_marks_it(api):
    send(api, "Shop", "Spent €5.00 at Shop")
    [p] = waiting(api)
    assert api.post(f"/api/phone/proposals/{p['id']}/done").status_code == 200
    assert waiting(api) == []
