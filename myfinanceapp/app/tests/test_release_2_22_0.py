"""
2.22.0: trades are managed from the Transactions page.

The Investments page became "Holdings & securities": no trades tab. A trade's
ledger rows (its cash row, and a sale's gain row) now say which trade they
belong to (`trade_id`), so the Transactions page edits and deletes the whole
trade from either of them. The list can show investment trades only, or the
trades of one holding ("See its trades"), with matching count and totals.
A new holding records no purchase: its first one is a trade like any other.

Run:
  cd app && JWT_SECRET_KEY=test PYTHONPATH=$PWD \
    $VENV/bin/python -m pytest tests/test_release_2_22_0.py -v
"""
import pytest

from tests.test_release_2_11_1 import add_account, add_broker, add_expense, add_security
from tests.test_release_2_15_0 import buy_shares, trade


@pytest.fixture
def cash(api):
    return add_account(api.db, balance=10000.0)


@pytest.fixture
def broker(api, cash):
    return add_broker(api.db, cash)


@pytest.fixture
def two_holdings(api, cash, broker):
    acme = buy_shares(api, broker, symbol="ACME", quantity=10, price=100, date_="2026-02-10")
    trade(api, acme, "sell", 4, 120, "2026-03-10")
    beta = buy_shares(api, broker, symbol="BETA", quantity=1, price=50, date_="2026-02-12")
    add_expense(api.db, cash, 30.0)
    return {"acme": acme, "beta": beta}


def rows(api, **params):
    body = api.get("/api/transactions/", params=params).json()
    return body["transactions"], body["total"]


def trades_of(api, holding):
    return [t for t in api.get("/api/investments/transactions").json()["transactions"]
            if t["holding_id"] == holding]


def test_every_trade_row_names_its_trade(api, two_holdings):
    listed, _ = rows(api)
    sale = next(t for t in trades_of(api, two_holdings["acme"])
                if t["transaction_type"] == "sell")
    sale_rows = [t for t in listed if t["trade_id"] == sale["id"]]

    assert len(sale_rows) == 2                      # the cash row and the gain row
    assert all(t["origin"] == "trade" for t in sale_rows)
    assert all(t["trade_id"] is None for t in listed if t["origin"] != "trade")


def test_trades_only_lists_the_trade_rows(api, two_holdings):
    listed, total = rows(api, trades_only=True)
    assert listed and all(t["origin"] == "trade" for t in listed)
    assert total == len(listed) == 4                # 2 buys of ACME/BETA, sale cash + gain


def test_one_holdings_trades(api, two_holdings):
    listed, total = rows(api, holding_id=two_holdings["beta"])
    assert total == len(listed) == 1
    assert {t["trade_id"] for t in listed} == {trades_of(api, two_holdings["beta"])[0]["id"]}


def test_the_summary_follows_the_filter(api, two_holdings):
    summary = api.get("/api/transactions/stats/summary",
                      params={"holding_id": two_holdings["beta"]}).json()
    assert summary["total_transactions"] == 1
    assert summary["total_amount"] == pytest.approx(-50)
    every_trade = api.get("/api/transactions/stats/summary",
                          params={"trades_only": True}).json()
    assert every_trade["total_transactions"] == 4


def test_deleting_the_trade_removes_all_its_rows(api, two_holdings):
    sale = next(t for t in trades_of(api, two_holdings["acme"])
                if t["transaction_type"] == "sell")
    assert api.delete(f"/api/investments/transactions/{sale['id']}").status_code == 200
    listed, _ = rows(api)
    assert not [t for t in listed if t["trade_id"] == sale["id"]]


def test_a_new_holding_records_no_purchase(api, broker):
    # What the page now sends: the security and the account, nothing bought.
    holding = api.post("/api/investments/holdings", json={
        "security_id": add_security(api, "NEWCO"), "account_id": broker}).json()["holding_id"]
    assert trades_of(api, holding) == []
    assert rows(api, holding_id=holding)[1] == 0
