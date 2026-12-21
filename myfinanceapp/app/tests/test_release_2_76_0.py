"""
2.76.0: a shop paying back a card payment ("Received NOK790.00 (€72.91) from
NORWEGIAN AI…") is a refund proposal, matched to the expense it pays back.

Run:
  cd app && JWT_SECRET_KEY=test PYTHONPATH=$PWD \
    $VENV/bin/python -m pytest tests/test_release_2_76_0.py -v
"""
import pytest

from phone_reader import read
from tests.test_release_2_11_1 import add_account
from tests.test_release_2_44_0 import TR, food, proposals, send, waiting

REFUND = "Received NOK790.00 (€72.91) from NORWEGIAN AI3282409939866."


def test_refund_wordings_are_read():
    assert read(TR, "Airline", "Received NOK353.00 (€32.68) from Airline.") == {
        "kind": "refund", "amount": 32.68, "original": "NOK 353.00", "payee": "Airline"}
    assert read(TR, "Shop", "Received €12.00 from Shop")["amount"] == 12.0
    # "You have received" stays a transfer.
    # The wording changed from "15,000.00 €" to "€15,000.00": both are read.
    for text in ("You have received €15,000.00 from MR JOHN DOE", "You have received 15,000.00\u00a0€ from MR JOHN DOE"):
        assert read(TR, "x", text)["kind"] == "transfer_in"
    assert read(TR, "x", "You have sent €20.00 to Jane Doe")["amount"] == 20.0


def expense(api, account, amount, note, who="Airline", day="2026-12-04"):
    type_id, subtype_id = food(api)
    r = api.post("/api/transactions/", json={
        "account_id": account, "date": day, "amount": amount, "type_id": type_id,
        "subtype_id": subtype_id, "destinataire": who, "description": note})
    assert r.status_code == 200, r.text
    return r.json()["transaction_id"]


def test_exact_expense_is_suggested_and_accept_adds_the_refund(api):
    account = add_account(api.db, balance=1000.0)
    paid = expense(api, account, -74.59, "NOK 790.00 — read from Trade Republic")
    expense(api, account, -62.22, "NOK 659.00 — read from Trade Republic")
    send(api, "AIRLINE AI3282409939866", REFUND.replace("NORWEGIAN", "AIRLINE"), at="2026-12-15 14:43:42")
    [p] = waiting(api)
    assert p["kind"] == "refund" and p["amount"] == 72.91
    assert p["suggestion"]["refund_of"]["id"] == paid
    assert len(p["suggestion"]["candidates"]) == 1   # NOK 659 (€62.22) is too small for €72.91
    assert api.post(f"/api/phone/proposals/{p['id']}/add", json={"account_id": account}).status_code == 400
    r = api.post(f"/api/phone/proposals/{p['id']}/add", json={"account_id": account, "refund_of_id": paid})
    assert r.status_code == 200, r.text
    refund = [t for t in api.get("/api/transactions/").json()["transactions"] if t["refund_of_id"] == paid]
    assert [(t["amount"], t["transaction_date"]) for t in refund] == [(72.91, "2026-12-15")]
    assert "NOK 790.00" in refund[0]["description"]


def test_partial_refund_has_no_exact_match_and_accept_asks_for_the_website(api):
    account = add_account(api.db, balance=1000.0)
    expense(api, account, -62.22, "NOK 659.00 — read from Trade Republic")
    send(api, "Airline", "Received NOK353.00 (€32.68) from Airline.", at="2026-12-12 15:06:09")
    [p] = waiting(api)
    assert "refund_of" not in p["suggestion"] and len(p["suggestion"]["candidates"]) == 1
    assert api.post(f"/api/phone/proposals/{p['id']}/accept").status_code == 400


def test_refund_bigger_than_the_expense_is_not_a_match(api):
    account = add_account(api.db, balance=1000.0)
    expense(api, account, -10.0, "NOK 100.00 — read from Trade Republic")
    send(api, "Airline", "Received NOK790.00 (€72.91) from Airline.", at="2026-12-15 14:43:42")
    [p] = waiting(api)
    assert p["suggestion"]["candidates"] == [] and "refund_of" not in p["suggestion"]


def test_accept_works_once_the_account_is_known(api):
    account = add_account(api.db, balance=1000.0)
    paid = expense(api, account, -74.59, "NOK 790.00 — read from Trade Republic")
    send(api, "Airline", "Received NOK790.00 (€72.91) from Airline.", at="2026-12-15 14:43:42")
    [p] = waiting(api)
    assert api.post(f"/api/phone/proposals/{p['id']}/accept").status_code == 400   # account unknown
    api.post(f"/api/phone/proposals/{p['id']}/add", json={"account_id": account, "refund_of_id": paid})
    send(api, "Airline", "Received €5.00 from Airline.", at="2026-12-16 10:00:00")
    [nxt] = waiting(api)
    assert nxt["suggestion"]["account_id"] == account       # taught by the first
