"""
2.69.0: each account can carry, optionally, the last digits of its number
and of its cards, typed in the account window; no account number is kept
whole.

- Endings are 4 to 6 digits ("••9786" is read as 9786), each on one account
  only (number or card): one already on another account is refused with its
  name.
- A phone payment whose card has an account's ending goes to that account,
  before any pairing the reviews taught.
- A bank statement's account whose number has an account's ending is that
  account, before a saved choice or a guess.
- The statement's saved choices keep the last 4 digits: new ones, and the
  ones saved whole before (schema 20).

Run:
  cd app && JWT_SECRET_KEY=test PYTHONPATH=$PWD \
    $VENV/bin/python -m pytest tests/test_release_2_69_0.py -v
"""
import json

from tests.test_release_2_11_1 import add_account
from tests.test_release_2_44_0 import GW, food, send, waiting
from tests.test_release_2_46_0 import upload
from tests.test_release_2_47_0 import LEL, bank, ce_statement  # noqa: F401 (fixture)


def endings(api, account, cards=None, number=None):
    body = {"card_endings": cards} if cards is not None else {}
    if number is not None:
        body["number_ending"] = number
    return api.put(f"/api/accounts/{account}", json=body)


def stored(api, account):
    row = api.db.get_account(account)
    return row["number_ending"], row["card_endings"]


def test_endings_are_kept_as_digits(api):
    account = add_account(api.db)
    assert endings(api, account, ["••9786", " 1234 ", "9786"], number="••6789").status_code == 200
    assert stored(api, account) == ("6789", "9786,1234")
    # Each is optional and changes alone.
    assert endings(api, account, []).status_code == 200
    assert stored(api, account) == ("6789", None)
    assert endings(api, account, number="").status_code == 200
    assert stored(api, account) == (None, None)


def test_a_whole_number_or_a_short_one_is_refused(api):
    account = add_account(api.db)
    for value in ("04123456789", "12", "97a6"):
        response = endings(api, account, number=value)
        assert response.status_code == 400 and "last 4 digits" in response.json()["detail"]


def test_an_ending_names_one_account(api):
    first = add_account(api.db, name="Main Checking")
    second = add_account(api.db, name="Livret")
    endings(api, first, ["9786"])
    response = endings(api, second, number="129786")
    assert response.status_code == 400
    assert response.json()["detail"] == "••129786 is already on Main Checking"
    # Saving the same account again keeps its own endings.
    assert endings(api, first, ["9786"]).status_code == 200


def test_a_new_account_takes_its_endings(api):
    owner = api.db.get_owners()[0]["id"]
    bank_id = api.post("/api/accounts/banks/", json={"name": "Bank"}).json()["bank_id"]
    created = api.post("/api/accounts/", json={
        "name": "Card account", "bank_id": bank_id, "owner_id": owner,
        "account_type": "checking", "balance": 0, "card_endings": ["5555"]})
    assert created.status_code == 200, created.text
    assert stored(api, created.json()["account_id"]) == (None, "5555")


def test_a_phone_payment_goes_to_the_account_with_its_card(api):
    paired = add_account(api.db, name="Paired before")
    card_account = add_account(api.db, name="Main Checking")
    type_id, subtype_id = food(api)
    send(api, "Shop oHG", "€9.99 with Trade Republic Visa Card ••9786",
         at="2026-12-10 09:00:00", package=GW)
    [p] = waiting(api)
    api.post(f"/api/phone/proposals/{p['id']}/add",
             json={"account_id": paired, "type_id": type_id, "subtype_id": subtype_id})

    endings(api, card_account, ["9786"])
    send(api, "Cafe oHG", "€3.50 with Trade Republic Visa Card ••9786",
         at="2026-12-11 09:00:00", package=GW)
    [p] = waiting(api)
    assert p["suggestion"]["account_id"] == card_account


def test_a_statement_account_is_found_by_its_ending(api, bank):
    other = add_account(api.db, name="Epargne logement Fab")
    endings(api, other, number=LEL[-4:])

    entries = upload(api, bank["checking"], ce_statement(), name="RELEVES.pdf").json()["accounts_check"]

    assert entries[2]["app_account_id"] == other


def test_a_choice_on_the_statement_keeps_four_digits(api, bank):
    other = add_account(api.db, name="Epargne logement Fab")
    assert api.post("/api/reconciliation/statement-accounts",
                    json={"number": LEL, "account_id": other}).status_code == 200
    assert json.loads(api.db.get_preference("statement_accounts")) == {LEL[-4:]: other}

    entries = upload(api, bank["checking"], ce_statement(), name="RELEVES.pdf").json()["accounts_check"]
    assert (entries[2]["app_account_id"], entries[2]["how"]) == (other, "saved")


def test_numbers_saved_whole_are_shortened(api):
    api.db.set_preference("statement_accounts", json.dumps(
        {"04123456789": 3, "revolut-current-EUR": 4}))
    api.db.init_database()
    assert json.loads(api.db.get_preference("statement_accounts")) == {
        "6789": 3, "revolut-current-EUR": 4}
