"""
2.36.0: where the money is invested.

The investments report breaks the value at the end of the period down by the
region (or country) and the sector set on each security. The same word with
other capitals is one group; what has none set is "not set", listed last,
so the page can say where to fill it in.

Run:
  cd app && JWT_SECRET_KEY=test PYTHONPATH=$PWD \
    $VENV/bin/python -m pytest tests/test_release_2_36_0.py -v
"""
from datetime import date

import pytest

from tests.test_release_2_11_1 import add_account, add_broker
from tests.test_release_2_15_0 import buy_shares

TODAY = date.today().isoformat()


def set_security(db, holding, country=None, sector=None):
    with db.db_connection(commit=True) as conn:
        conn.execute("""UPDATE securities SET country = ?, sector = ?
                         WHERE id = (SELECT security_id FROM investment_holdings WHERE id = ?)""",
                     (country, sector, holding))


def test_the_value_by_region_and_sector(api):
    db = api.db
    broker = add_broker(db, add_account(db, balance=10000.0))
    world = buy_shares(api, broker, symbol="WRLD", quantity=10, price=60, date_="2026-02-01")   # 600
    europe = buy_shares(api, broker, symbol="EURO", quantity=2, price=100, date_="2026-02-01")  # 200
    tech = buy_shares(api, broker, symbol="TECH", quantity=1, price=100, date_="2026-02-01")    # 100
    loose = buy_shares(api, broker, symbol="LOOSE", quantity=1, price=100, date_="2026-02-01")  # 100
    set_security(db, world, "World", "Diversified")
    set_security(db, europe, "Europe", "diversified ")
    set_security(db, tech, "world", "Technology")

    report = api.get("/api/reports/investments",
                     params={"start_date": "2026-01-01", "end_date": TODAY}).json()
    regions = [(r["name"], r["total"], r["percent"]) for r in report["by_country"]]
    assert regions == [("World", 700.0, 70.0), ("Europe", 200.0, 20.0), (None, 100.0, 10.0)]
    sectors = {r["name"]: r["total"] for r in report["by_sector"]}
    assert sectors == {"Diversified": 800.0, "Technology": 100.0, None: 100.0}
    assert report["by_sector"][-1]["name"] is None     # not set comes last


def test_nothing_held_nothing_to_break_down(api):
    report = api.get("/api/reports/investments",
                     params={"start_date": "2026-01-01", "end_date": TODAY}).json()
    assert report["by_country"] == [] and report["by_sector"] == []
