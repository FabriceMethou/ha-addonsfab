"""
2.75.1: the loan figures in Reports. A loan typed in today, with payments all
year, is a debt in the earlier months too; a deleted loan is not "still owed";
Spending trends says how much of a month is capital paid back; and the tabs
give the same loan figures for the same period.
"""
from datetime import date

from tests.test_release_2_11_1 import add_account, add_debt, pay
from tests.test_release_2_39_0 import get_review


def test_past_months_have_the_debt(api):
    account = add_account(api.db)
    debt = add_debt(api.db, account, principal=1000.0, rate=0.0)
    assert pay(api, debt, 100.0, date="2026-02-01").status_code == 200
    owed = lambda day: api.db.get_net_worth_at(day)["debts"]
    assert owed("2025-12-31") == 0          # before its first instalment date
    assert owed("2026-01-31") == 1000
    assert owed("2026-02-28") == 900


def test_a_deleted_loan_is_not_still_owed(api):
    account = add_account(api.db)
    debt = add_debt(api.db, account, rate=0.0)
    pay(api, debt, 100.0, date="2026-02-01")
    assert api.delete(f"/api/debts/{debt}").status_code == 200
    loan = get_review(api, year=2026, month=2)["loans"][0]
    assert (loan["capital_repaid"], loan["owed_today"]) == (100, None)


def test_trends_say_what_was_paid_back(api):
    account = add_account(api.db)
    debt = add_debt(api.db, account, rate=12.0)
    pay(api, debt, 100.0, date=date.today().isoformat())
    month = api.get("/api/reports/spending-trends", params={"months": 1}).json()["trends"][-1]
    assert month["categories"]["Debt"] == 100
    assert 0 < month["loan_repaid"] < 100
    assert month["loan_repaid"] + month["total_expenses"] == 100


def test_tabs_agree(api):
    db = api.db
    acc = add_account(db)
    a = add_debt(db, acc, principal=5000.0, rate=12.0, name="Car")
    c = add_debt(db, acc, principal=900.0, rate=0.0, name="Gone")
    today = date.today()
    first = today.replace(day=1).isoformat()
    pay(api, a, 300.0, date=first); pay(api, a, 400.0, kind="extra", date=first)
    pay(api, c, 50.0, date=first); api.delete(f"/api/debts/{c}")
    rng = {"start_date": first, "end_date": today.isoformat()}
    get = lambda u, **p: api.get("/api/reports/" + u, params=p).json()
    debt_type = next(t for t in db.get_types() if t["name"] == "Debt")["id"]
    r = get_review(api, year=today.year, month=today.month)
    flow = get("year-by-year", year=today.year, month=today.month)
    assert r["loan_repaid"] == get("where-money-went", **rng)["loan_capital_repaid"] == 700
    flow = get("year-by-year", year=today.year, month=today.month)
    assert flow["where_money_went"]["loan_capital_repaid"] == 700
    assert [x["amount"] for x in r["by_category"] if x["category"] == "Debt"] == [750]
    assert get("spending-trends", months=1)["trends"][-1]["categories"]["Debt"] == 750
    assert get("category-breakdown", type_id=debt_type, **rng)["summary"]["total"] == 750
    assert get("net-worth")["total_debts"] == get("net-worth/trend", months=12)["trend"][-1]["debts"] == 4350
    assert r["net_worth"]["end"] == get("net-worth")["net_worth"]


def test_every_list_has_the_whole_loan_payment(api):
    account = add_account(api.db)
    debt = add_debt(api.db, account, principal=5000.0, rate=12.0)
    today = date.today()
    first = today.replace(day=1).isoformat()
    pay(api, debt, 300.0, date=first)
    pay(api, debt, 400.0, kind="extra", date=first)
    rng = {"start_date": first, "end_date": today.isoformat()}
    get = lambda url, **p: api.get("/api/reports/" + url, params=p).json()

    def debt_line(rows, key="amount", name="category"):
        return [(r[key], r["with_loans"]) for r in rows if r[name].startswith("Debt")]

    assert debt_line(get("spending-by-category", **rng)["categories"], "total") == [(700, True)]
    by_category = get("spending-by-category", **rng)
    assert by_category["total"] == get("income-vs-expenses", **rng)["expenses"]
    assert by_category["total"] + by_category["loans_listed"] == 700
    summary = get("monthly-summary", **rng)
    assert debt_line(summary["spending_by_category"]) == [(700, True)]
    tag = get("tags/Debt Payment", **rng)
    assert debt_line(tag["spending_by_category"]) == [(300, True)]

    flow = get("year-by-year", year=today.year, month=today.month)
    assert debt_line(flow["categories"]["expenses"], name="name") == [(700, True)]
    spent = flow["summary"]["total_expenses"]
    assert spent == summary["expenses"] and flow["loans_listed"] == 700 - spent
    # The drawing still balances, with no second node for the capital.
    links = flow["sankey"]["links"]
    assert sum(l["value"] for l in links if l["target"] == "budget") == \
        sum(l["value"] for l in links if l["source"] == "budget") == 700
    assert not [l for l in links if l["target"] == "use_loans"]
