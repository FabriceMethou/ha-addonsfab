"""
2.38.0: who lent the money, on "Loan received".

- The add-transaction window asks who lent the money ("Lent by"). What is
  typed is the line's recipient, in the catalogue's spelling, and shows in the
  recipients list. Left empty, the line keeps the loan's name, as before.

Run:
  cd app && JWT_SECRET_KEY=test PYTHONPATH=$PWD \
    $VENV/bin/python -m pytest tests/test_release_2_38_0.py -v
"""
import pytest

from tests.test_release_2_11_1 import add_account, add_debt


@pytest.fixture
def loan(api):
    account = add_account(api.db, balance=0.0)
    return {"account": account, "debt": add_debt(api.db, account, principal=20000.0, name="Car loan")}


def receive(api, loan, **extra):
    response = api.post(f"/api/debts/{loan['debt']}/received", json={
        "account_id": loan["account"], "amount": 5000, "date": "2026-11-04", **extra})
    assert response.status_code == 200, response.text
    return api.db.get_transaction(response.json()["transaction_id"])


def test_the_lender_is_the_recipient(api, loan):
    line = receive(api, loan, destinataire="  Crédit Agricole ")
    assert line["destinataire"] == "Crédit Agricole"
    assert "Crédit Agricole" in api.get("/api/transactions/recipients/all").json()["recipients"]
    debt = next(d for d in api.get("/api/debts/").json()["debts"] if d["id"] == loan["debt"])
    assert debt["received"] == pytest.approx(5000)


def test_no_lender_keeps_the_loan_name(api, loan):
    assert receive(api, loan)["destinataire"] == "Car loan"
    assert receive(api, loan, destinataire="   ")["destinataire"] == "Car loan"
