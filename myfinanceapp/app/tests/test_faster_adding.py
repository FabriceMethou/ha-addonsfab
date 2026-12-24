"""
2.77.0, faster adding: what the server gives the add window.

- The recipient list starts with the names used lately, the latest first.
- The category suggestion also says which account the shop was last paid from.

Run:
  cd app && JWT_SECRET_KEY=test PYTHONPATH=$PWD \
    $VENV/bin/python -m pytest tests/test_faster_adding.py -v
"""
from datetime import date, timedelta

import pytest

from tests.test_release_2_11_1 import add_account


def day(ago):
    return (date.today() - timedelta(days=ago)).isoformat()


@pytest.fixture
def food(api):
    categories = api.get("/api/categories/hierarchy").json()["categories"]
    found = next(c for c in categories if c["name"] == "Food")
    return {"type_id": found["id"], "subtype_id": found["subtypes"][0]["id"]}


def spend(api, food, account, shop, ago, amount=10):
    response = api.post("/api/transactions/", json={
        "account_id": account, "date": day(ago), "amount": amount, "destinataire": shop, **food})
    assert response.status_code in (200, 201), response.text


def names(api):
    return api.get("/api/transactions/recipients/all").json()["recipients"]


def suggest(api, shop):
    return api.post("/api/transactions/auto-categorize", json={"recipient": shop})


def test_recent_names_come_first_then_the_rest_by_name(api, food):
    account = add_account(api.db)
    for shop, ago in (("Zoo", 1), ("Mill", 30), ("Bakery", 200), ("Atlas", 400)):
        spend(api, food, account, shop, ago)
    api.db.add_recipient("Corner")  # never used yet
    listed = [n for n in names(api) if n in {"Zoo", "Mill", "Bakery", "Atlas", "Corner"}]
    assert listed == ["Zoo", "Mill", "Atlas", "Bakery", "Corner"]


def test_the_suggestion_names_the_last_account_whatever_the_case(api, food):
    first, second = add_account(api.db), add_account(api.db, name="Second")
    spend(api, food, second, "Lidl", 20)
    spend(api, food, first, "Lidl", 3)
    spend(api, food, second, "Lidl", 9)
    answer = suggest(api, " LIDL ").json()
    assert (answer["source"], answer["total_transactions"], answer["account_id"]) == ("history", 3, first)


def test_a_rule_gives_the_account_too_and_none_when_the_shop_is_new(api, food):
    account = add_account(api.db)
    api.db.save_category_rule("Lidl", food["subtype_id"])
    assert suggest(api, "Lidl").json()["account_id"] is None
    spend(api, food, account, "Lidl", 1)
    answer = suggest(api, "Lidl").json()
    assert (answer["source"], answer["account_id"]) == ("rule", account)


def test_a_transfer_does_not_count_as_paying_a_shop(api, food):
    account, savings = add_account(api.db), add_account(api.db, name="Savings")
    transfer = next(c for c in api.get("/api/categories/hierarchy").json()["categories"] if c["name"] == "Transfer")
    response = api.post("/api/transactions/", json={
        "account_id": account, "date": day(1), "amount": 5, "transfer_account_id": savings,
        "type_id": transfer["id"], "subtype_id": transfer["subtypes"][0]["id"]})
    assert response.status_code in (200, 201), response.text
    assert api.db.last_account_for_recipient("Savings") is None
