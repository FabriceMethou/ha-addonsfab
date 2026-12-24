"""
2.78.0: the Transactions page's search box finds the shop, the note or the
amount, and the totals describe the same lines.

Run:
  cd app && JWT_SECRET_KEY=test PYTHONPATH=$PWD \
    $VENV/bin/python -m pytest tests/test_search.py -v
"""
import pytest

from tests.test_faster_adding import food, spend  # noqa: F401  (food is a fixture)
from tests.test_release_2_11_1 import add_account
from utils import cents_searched


@pytest.mark.parametrize("text, expected", [
    ("12", (1200, 1299)), ("12,5", (1250, 1259)), ("12.50", (1250, 1250)), ("€12,50", (1250, 1250)),
    ("-€1,480.00", (148000, 148000)), ("1 480,00", (148000, 148000)), ("1,480", (148000, 148099)),
    ("0.05", (5, 5)), ("lidl", None), ("12 rue", None), ("12.505", None), ("", None), ("-", None),
])
def test_what_amount_a_search_means(text, expected):
    assert cents_searched(text) == expected


@pytest.fixture
def lines(api, food):  # noqa: F811
    account = add_account(api.db, balance=5000.0)
    for shop, amount, note in (("Épicerie du Port", 12.5, None), ("Lidl", 12.99, "Birthday cake"),
                               ("Bakery 12", 4, "100% rye"), ("Garage", 1480, None)):
        response = api.post("/api/transactions/", json={
            "account_id": account, "date": "2026-12-01", "amount": amount, "destinataire": shop,
            "description": note, **food})
        assert response.status_code in (200, 201), response.text
    return account


@pytest.mark.parametrize("search, shops", [
    ("epicerie", {"Épicerie du Port"}), ("ÉPICERIE", {"Épicerie du Port"}),
    ("birthday", {"Lidl"}),
    ("12,50", {"Épicerie du Port"}),
    ("12", {"Épicerie du Port", "Lidl", "Bakery 12"}),       # amounts from 12.00 to 12.99, and a name
    ("12.99", {"Lidl"}), ("€1,480.00", {"Garage"}),
    ("%", {"Bakery 12"}), ("_", set()),                      # plain characters, not wildcards
    ("  lidl ", {"Lidl"}), ("nowhere", set()),
])
def test_the_list_its_count_and_its_totals_agree(api, lines, search, shops):
    data = api.get("/api/transactions/", params={"search": search}).json()
    assert {t["destinataire"] for t in data["transactions"]} == shops
    assert data["total"] == len(shops)
    summary = api.get("/api/transactions/stats/summary", params={"search": search}).json()
    assert summary["total_transactions"] == len(shops)


def test_it_works_with_the_filters_and_blank_finds_everything(api, food, lines):  # noqa: F811
    other = add_account(api.db, name="Second")
    spend(api, food, other, "Lidl", 1)
    find = lambda **p: api.get("/api/transactions/", params=p).json()["total"]  # noqa: E731
    assert find(search="lidl") == 2
    assert find(search="lidl", account_id=other) == 1
    assert find(search="  ") == find() == 5
