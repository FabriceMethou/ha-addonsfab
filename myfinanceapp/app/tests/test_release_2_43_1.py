"""
2.43.1: savings goals — how each one's money is spread across accounts.

- Each goal carries `by_account`: what of it is kept on each account (None:
  no account in particular); the parts add up to the goal's total.
- "Where the money is" names each account's goals.
- A move puts some of a goal's money on another account: two entries of kind
  'move' naming each other; the total stays; it reads as one line in the
  history, is corrected and deleted as one, and is not money put aside.

Run:
  cd app && JWT_SECRET_KEY=test PYTHONPATH=$PWD \
    $VENV/bin/python -m pytest tests/test_release_2_43_1.py -v
"""
import pytest

from tests.test_release_2_11_1 import add_account
from tests.test_release_2_42_0 import create, entries, goal_of, put


@pytest.fixture
def spread(api):
    daily = add_account(api.db, name="Daily", balance=5000.0)
    livret = add_account(api.db, name="Livret A", balance=3000.0)
    goal = create(api)
    put(api, goal, 1000.0, account_id=daily)
    put(api, goal, 650.0, account_id=livret)
    put(api, goal, 50.0)
    return {"daily": daily, "livret": livret, "goal": goal}


def parts(api, goal):
    return {p["account_name"]: p["amount"] for p in goal_of(api, goal)["by_account"]}


def test_a_goal_says_where_its_money_is(api, spread):
    assert parts(api, spread["goal"]) == {"Daily": 1000, "Livret A": 650, None: 50}
    assert sum(parts(api, spread["goal"]).values()) == goal_of(api, spread["goal"])["current_amount"]


def test_each_account_names_its_goals(api, spread):
    rows = {a["name"]: a for a in api.get("/api/envelopes/allocations/by-account").json()["accounts"]}
    assert rows["Daily"]["goals"] == [{"envelope_id": spread["goal"], "name": "Holidays", "amount": 1000}]
    assert rows["Daily"]["available"] == 4000


def move(api, goal, **body):
    return api.post(f"/api/envelopes/{goal}/move", json=body)


def test_a_move_keeps_the_total(api, spread):
    response = move(api, spread["goal"], amount=400, from_account_id=spread["daily"],
                    to_account_id=spread["livret"], date="2026-03-10")
    assert response.status_code == 200, response.text
    assert parts(api, spread["goal"]) == {"Daily": 600, "Livret A": 1050, None: 50}
    assert goal_of(api, spread["goal"])["current_amount"] == 1700
    # Not money put aside: what this month counts is unchanged.
    before = goal_of(api, spread["goal"])["plan"]["this_month"]
    move(api, spread["goal"], amount=100, from_account_id=spread["livret"],
         to_account_id=spread["daily"])
    assert goal_of(api, spread["goal"])["plan"]["this_month"] == before


def test_a_move_is_one_line_corrected_and_deleted_as_one(api, spread):
    move(api, spread["goal"], amount=400, from_account_id=spread["daily"],
         to_account_id=spread["livret"])
    line = next(e for e in entries(api, spread["goal"]) if e["kind"] == "move")
    assert [e["kind"] for e in entries(api, spread["goal"])].count("move") == 1
    assert line["description"] == "Moved from Daily to Livret A"
    assert api.put(f"/api/envelopes/transactions/{line['id']}", json={"amount": 300}).status_code == 200
    assert parts(api, spread["goal"]) == {"Daily": 700, "Livret A": 950, None: 50}
    assert api.delete(f"/api/envelopes/transactions/{line['id']}").status_code == 200
    assert parts(api, spread["goal"]) == {"Daily": 1000, "Livret A": 650, None: 50}


def test_money_on_no_account_can_be_placed(api, spread):
    assert move(api, spread["goal"], amount=50, to_account_id=spread["livret"]).status_code == 200
    assert parts(api, spread["goal"]) == {"Daily": 1000, "Livret A": 700}


def test_no_more_than_is_there(api, spread):
    response = move(api, spread["goal"], amount=1200, from_account_id=spread["daily"],
                    to_account_id=spread["livret"])
    assert response.status_code == 400
    assert "1,000.00" in response.json()["detail"]
    assert move(api, spread["goal"], amount=10, from_account_id=spread["daily"],
                to_account_id=spread["daily"]).status_code == 400


def test_another_currency_is_refused(api, spread):
    sek = add_account(api.db, name="Swedish", currency="SEK")
    assert move(api, spread["goal"], amount=10, from_account_id=spread["daily"],
                to_account_id=sek).status_code == 400


def test_moving_onto_a_full_account_warns(api, spread):
    small = add_account(api.db, name="Small", balance=100.0)
    response = move(api, spread["goal"], amount=500, from_account_id=spread["daily"],
                    to_account_id=small)
    assert response.status_code == 200
    assert "Small now holds less" in response.json()["warning"]
