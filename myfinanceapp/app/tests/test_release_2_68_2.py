"""
2.68.2: one card per payment on the Phone payments page.

- Abroad, Google Wallet gives no euros ("NOK 255.00 with … ••9786") and the
  shop is spelt differently from Trade Republic's ("MCDTROMSO" against
  "McDonald's"): the two are still one proposal, matched on the amount paid.
  Trade Republic's is kept and takes the card, so the card's pairing gives
  the account.
- A notification Google Wallet shows again (same key and wording, a new time)
  is not a second payment.

Run:
  cd app && JWT_SECRET_KEY=test PYTHONPATH=$PWD \
    $VENV/bin/python -m pytest tests/test_release_2_68_2.py -v
"""
from datetime import datetime, timezone

from tests.test_release_2_11_1 import add_account
from tests.test_release_2_44_0 import GW, TR, food, proposals, send, waiting


def send_keyed(api, key, title, text, at, package=GW):
    posted = int(datetime.strptime(at, "%Y-%m-%d %H:%M:%S").replace(tzinfo=timezone.utc).timestamp() * 1000)
    response = api.post("/api/capture/notifications", json={"items": [
        {"package": package, "title": title, "text": text, "posted_at": posted, "key": key}]})
    assert response.status_code == 200, response.text


def test_abroad_the_two_apps_are_one_payment(api):
    send(api, "MCDTROMSO", "NOK 255.00 with Trade Republic Visa Card ••9786",
         at="2026-12-11 12:00:00", package=GW)
    send(api, "McDonald's", "Spent NOK255.00 (€24.03) at McDonald's.",
         at="2026-12-11 12:00:05", big=True)
    [kept] = waiting(api)
    assert (kept["app"], kept["payee"], kept["amount"]) == ("Trade Republic", "McDonald's", 24.03)
    assert kept["card"] == "Trade Republic Visa Card ••9786"
    assert [m["payee"] for m in kept["merged"]] == ["MCDTROMSO"]


def test_trade_republic_first_abroad(api):
    send(api, "McDonald's", "Spent NOK255.00 (€24.03) at McDonald's.",
         at="2026-12-11 12:00:00", big=True)
    send(api, "MCDTROMSO", "NOK 255.00 with Trade Republic Visa Card ••9786",
         at="2026-12-11 12:00:05", package=GW)
    assert [p["app"] for p in waiting(api)] == ["Trade Republic"]


def test_another_amount_abroad_stays_apart(api):
    send(api, "MCDTROMSO", "NOK 255.00 with Trade Republic Visa Card ••9786",
         at="2026-12-11 12:00:00", package=GW)
    send(api, "Kiosk", "Spent NOK125.00 (€11.78) at Kiosk.", at="2026-12-11 12:00:05", big=True)
    assert len(waiting(api)) == 2


def test_the_card_pairing_chooses_the_merged_account(api):
    card_account = add_account(api.db, balance=1000.0)
    other = add_account(api.db, balance=1000.0)
    type_id, subtype_id = food(api)
    # The phone + app pairing points elsewhere; the card's must win.
    send(api, "Bakery", "Spent €2.00 at Bakery", at="2026-12-10 08:00:00")
    [p] = waiting(api)
    api.post(f"/api/phone/proposals/{p['id']}/add",
             json={"account_id": other, "type_id": type_id, "subtype_id": subtype_id})
    send(api, "Shop oHG", "€9.99 with Trade Republic Visa Card ••9786",
         at="2026-12-10 09:00:00", package=GW)
    [p] = waiting(api)
    api.post(f"/api/phone/proposals/{p['id']}/add",
             json={"account_id": card_account, "type_id": type_id, "subtype_id": subtype_id})

    send(api, "MCDTROMSO", "NOK 255.00 with Trade Republic Visa Card ••9786",
         at="2026-12-11 12:00:00", package=GW)
    send(api, "McDonald's", "Spent NOK255.00 (€24.03) at McDonald's.",
         at="2026-12-11 12:00:05", big=True)
    [kept] = waiting(api)
    assert kept["suggestion"]["account_id"] == card_account


def test_a_notification_shown_again_is_one_payment(api):
    text = "NOK 125.00 with Trade Republic Visa Card ••9786"
    send_keyed(api, "0|com.google|7", "AIRPORT EXPRESS", text, "2026-12-11 10:00:00")
    send_keyed(api, "0|com.google|7", "AIRPORT EXPRESS", text, "2026-12-11 10:01:30")
    [first] = waiting(api)
    assert [p["merged_into"] for p in proposals(api, "merged")] == [first["id"]]


def test_a_new_notification_of_the_same_wording_is_another_payment(api):
    text = "NOK 125.00 with Trade Republic Visa Card ••9786"
    send_keyed(api, "0|com.google|7", "AIRPORT EXPRESS", text, "2026-12-11 10:00:00")
    send_keyed(api, "0|com.google|8", "AIRPORT EXPRESS", text, "2026-12-11 10:01:30")
    assert len(waiting(api)) == 2
