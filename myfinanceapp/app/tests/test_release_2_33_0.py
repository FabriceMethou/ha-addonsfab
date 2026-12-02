"""
2.33.0: categorization rules.

"Lines whose shop or description contains REWE go to Food › Groceries." A rule
wins over the suggestion from past lines, matches whatever the case, and the
longest matching text wins. The same text again moves the rule. A category the
app fills itself (trades, loan payments, transfers) cannot be a rule's target.
A rule goes with its subcategory, and is in "Download all my data".

Run:
  cd app && JWT_SECRET_KEY=test PYTHONPATH=$PWD \
    $VENV/bin/python -m pytest tests/test_release_2_33_0.py -v
"""
import data_export
from tests.test_release_2_11_1 import add_account


def first_sub(db, category):
    type_id = next(t["id"] for t in db.get_types() if t["name"] == category)
    return next(s["id"] for s in db.get_subtypes() if s["type_id"] == type_id)


def rule(api, text, subtype_id):
    return api.post("/api/categories/rules", json={"match_text": text, "subtype_id": subtype_id})


def test_a_rule_wins_over_the_history(api):
    db = api.db
    food, other = first_sub(db, "Food"), first_sub(db, "Shopping")
    account = add_account(db, name="Card", balance=0.0)
    # The history says Shopping...
    type_of = {s["id"]: s["type_id"] for s in db.get_subtypes()}
    for _ in range(3):
        db.add_transaction({"account_id": account, "amount": -10.0, "transaction_date": "2026-11-01",
                            "currency": "EUR", "type_id": type_of[other], "subtype_id": other,
                            "description": "", "destinataire": "REWE", "confirmed": True})
    history = api.post("/api/transactions/auto-categorize", json={"recipient": "REWE"}).json()
    assert (history["subtype_id"], history["source"]) == (other, "history")

    # ...the rule says Food, and wins.
    assert rule(api, "rewe", food).status_code == 200
    suggested = api.post("/api/transactions/auto-categorize", json={"recipient": "REWE Markt"}).json()
    assert (suggested["subtype_id"], suggested["source"], suggested["rule_text"]) == (food, "rule", "rewe")
    assert suggested["confidence"] == 1.0


def test_matches_the_description_of_a_bank_line(api):
    food = first_sub(api.db, "Food")
    rule(api, "Bäckerei", food)
    found = api.post("/api/transactions/auto-categorize",
                     json={"recipient": "", "description": "KARTENZAHLUNG bäckerei müller 12:04"}).json()
    assert found["subtype_id"] == food


def test_the_longest_matching_text_wins(api):
    food, other = first_sub(api.db, "Food"), first_sub(api.db, "Shopping")
    rule(api, "REWE", food)
    rule(api, "REWE Getränke", other)
    match = api.get("/api/categories/rules/match", params={"recipient": "rewe getränke markt"}).json()["rule"]
    assert match["subtype_id"] == other
    assert api.get("/api/categories/rules/match", params={"recipient": "Lidl"}).json()["rule"] is None


def test_the_same_text_again_moves_the_rule(api):
    food, other = first_sub(api.db, "Food"), first_sub(api.db, "Shopping")
    first = rule(api, "Amazon", food).json()
    again = rule(api, "AMAZON", other).json()
    assert again["id"] == first["id"] and again["subtype_id"] == other
    assert len(api.get("/api/categories/rules").json()["rules"]) == 1


def test_no_rule_into_a_category_the_app_fills(api):
    app_owned = sorted(api.db.get_app_owned_subtype_ids())[0]
    response = rule(api, "Bank", app_owned)
    assert response.status_code == 400
    assert "choose another" in response.json()["detail"]
    assert rule(api, "x", first_sub(api.db, "Food")).status_code == 400   # too short


def test_a_rule_goes_with_its_subcategory(api):
    db = api.db
    food_type = next(t["id"] for t in db.get_types() if t["name"] == "Food")
    created = api.post("/api/categories/subtypes", json={"type_id": food_type, "name": "Rule test bakery"}).json()
    sub_id = created.get("id") or created.get("subtype_id") or next(
        s["id"] for s in db.get_subtypes() if s["name"] == "Rule test bakery")
    rule(api, "Bäckerei", sub_id)
    assert api.delete(f"/api/categories/subtypes/{sub_id}").status_code == 200
    assert api.get("/api/categories/rules").json()["rules"] == []


def test_deleting_a_rule(api):
    made = rule(api, "Netflix", first_sub(api.db, "Food")).json()
    assert api.delete(f"/api/categories/rules/{made['id']}").status_code == 200
    assert api.delete(f"/api/categories/rules/{made['id']}").status_code == 404


def test_rules_are_in_the_export():
    assert "category_rules" in data_export.INCLUDED
