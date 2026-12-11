"""
2.70.0: the Accounts page shows when each account was last checked: the
latest balance check that agreed with the bank (`last_verified`). A check
that found a difference does not count.

Run:
  cd app && JWT_SECRET_KEY=test PYTHONPATH=$PWD \
    $VENV/bin/python -m pytest tests/test_release_2_70_0.py -v
"""
from tests.test_release_2_11_1 import add_account


def last_verified(api, account):
    rows = api.get("/api/accounts/").json()["accounts"]
    return next(r for r in rows if r["id"] == account)["last_verified"]


def check(api, account, day, actual):
    response = api.post("/api/accounts/validations/", json={
        "account_id": account, "validation_date": day, "actual_balance": actual})
    assert response.status_code == 200, response.text


def test_last_verified_is_the_latest_matching_check(api):
    account = add_account(api.db, balance=100.0)
    assert last_verified(api, account) is None
    check(api, account, "2026-10-31", 100.0)
    check(api, account, "2026-11-30", 90.0)  # a difference: not verified
    assert last_verified(api, account) == "2026-10-31"
    check(api, account, "2026-11-15", 100.0)
    assert last_verified(api, account) == "2026-11-15"
