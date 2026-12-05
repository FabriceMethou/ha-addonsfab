"""
2.39.0: Reports › Review, a month or a year on one page.

- Its totals are the other tabs' totals: Overview (/income-vs-expenses) and
  Money Flow (/year-by-year) for the same period and person.
- A period still running is compared with the same dates of the other one.
- Biggest expenses are all expenses; unusual purchases leave out regular
  bills and keep what is bigger than 9 in 10 of the year's purchases.
- Budgets: a year counts, per budget, the finished months kept and over.
- Loans repaid and savings goals put in during the period.
- 2.39.1: a period with no income or spending was not tracked, even when it
  holds investment purchases entered for it: it is not compared with.

Run:
  cd app && JWT_SECRET_KEY=test PYTHONPATH=$PWD \
    $VENV/bin/python -m pytest tests/test_release_2_39_0.py -v
"""
from datetime import date

import pytest

import review
from tests.test_release_2_11_1 import add_account, add_broker, add_debt, pay
from tests.test_release_2_15_0 import buy_shares


def category(db, kind, nth=0):
    """(type_id, subtype_id) of the nth category of a kind."""
    with db.db_connection(commit=False) as conn:
        rows = conn.execute("""
            SELECT tt.id, MIN(ts.id) FROM transaction_types tt
              JOIN transaction_subtypes ts ON ts.type_id = tt.id
             WHERE tt.category = ? AND tt.name NOT LIKE 'Debt%' AND tt.name NOT LIKE 'Invest%'
             GROUP BY tt.id ORDER BY tt.id""", (kind,)).fetchall()
    return tuple(rows[nth])


def line(db, account, amount, day, kind="expense", nth=0, payee="Shop", **extra):
    type_id, subtype_id = category(db, kind, nth)
    return db.add_transaction({
        "account_id": account, "amount": amount, "transaction_date": day, "currency": "EUR",
        "type_id": type_id, "subtype_id": subtype_id, "description": "",
        "destinataire": payee, "confirmed": True, **extra})


def get_review(api, **params):
    response = api.get("/api/reports/review", params=params)
    assert response.status_code == 200, response.text
    return response.json()


@pytest.fixture
def household(api):
    db = api.db
    me = db.get_owners()[0]["id"]
    partner = db.add_owner("Partner")
    mine = add_account(db, balance=10000.0)
    theirs = add_account(db, name="Partner's", owner=partner, balance=5000.0)
    for month in range(1, 13):
        line(db, mine, 3000.0, f"2025-{month:02d}-25", kind="income")
        line(db, mine, -900.0, f"2025-{month:02d}-02", payee="Landlord", nth=1)
        for day in (5, 12, 19):
            line(db, mine, -40.0 - month, f"2025-{month:02d}-{day:02d}")
        line(db, theirs, -25.0, f"2025-{month:02d}-08")
    line(db, mine, -650.0, "2025-06-14", payee="Furniture shop")
    expense = line(db, mine, -80.0, "2025-03-03")
    line(db, mine, 30.0, "2025-03-20", refund_of_id=expense)
    return {"me": me, "partner": partner, "mine": mine, "theirs": theirs}


# ── the same totals as the other tabs ───────────────────────────────────────

@pytest.mark.parametrize("month", [None, 3, 6])
def test_the_totals_are_those_of_overview_and_money_flow(api, household, month):
    data = get_review(api, year=2025, **({"month": month} if month else {}))
    period = data["period"]
    overview = api.get("/api/reports/income-vs-expenses", params={
        "start_date": period["start_date"], "end_date": period["end_date"]}).json()
    assert data["totals"]["income"] == pytest.approx(overview["income"], abs=0.01)
    assert data["totals"]["expenses"] == pytest.approx(overview["expenses"], abs=0.01)
    flow = api.get("/api/reports/year-by-year", params={
        "year": 2025, **({"month": month} if month else {})}).json()
    assert data["totals"]["income"] == pytest.approx(flow["summary"]["total_income"], abs=0.01)
    assert data["totals"]["expenses"] == pytest.approx(flow["summary"]["total_expenses"], abs=0.01)


def test_one_persons_review_is_their_overview(api, household):
    data = get_review(api, year=2025, owner_id=household["partner"])
    overview = api.get("/api/reports/income-vs-expenses", params={
        "start_date": "2025-01-01", "end_date": "2025-12-31",
        "owner_id": household["partner"]}).json()
    assert data["totals"]["expenses"] == pytest.approx(overview["expenses"]) == pytest.approx(300)
    assert data["totals"]["income"] == 0
    assert data["totals"]["savings_rate"] is None


# ── periods and comparisons ─────────────────────────────────────────────────

def test_a_year_in_progress_is_compared_with_the_same_dates():
    period = review.periods(2026, None, today=date(2026, 12, 3))
    assert (period["start_date"], period["end_date"], period["partial"]) == \
        ("2026-01-01", "2026-12-03", True)
    assert [(c["key"], c["start_date"], c["end_date"]) for c in period["comparisons"]] == \
        [("last_year", "2025-01-01", "2025-12-03")]


def test_a_month_is_compared_with_the_month_before_and_last_year():
    period = review.periods(2026, 3, today=date(2026, 12, 3))
    assert period["partial"] is False
    assert [(c["key"], c["start_date"], c["end_date"]) for c in period["comparisons"]] == [
        ("previous", "2026-02-01", "2026-02-28"), ("last_year", "2025-03-01", "2025-03-31")]
    running = review.periods(2026, 12, today=date(2026, 12, 3))
    assert running["end_date"] == "2026-12-03"
    assert running["comparisons"][0]["end_date"] == "2026-11-03"


def test_a_period_not_started_is_refused(api):
    assert api.get("/api/reports/review", params={"year": date.today().year + 1}).status_code == 400
    assert api.get("/api/reports/review", params={"year": 2025, "month": 13}).status_code == 400


def test_the_comparisons_carry_their_totals(api, household):
    data = get_review(api, year=2025, month=6)
    previous = data["compared"]["previous"]
    assert previous["label"] == "May 2025"
    assert previous["income"] == pytest.approx(3000)
    assert data["totals"]["savings"] == pytest.approx(
        data["totals"]["income"] - data["totals"]["expenses"])


def test_what_changed_in_a_year_is_against_last_year(api, household):
    line(api.db, household["mine"], -500.0, "2026-01-10", nth=2, payee="Garage")
    data = review.review(api.db, 2026, None, today=date(2026, 12, 3))
    assert data["changes"]["against"] == "last_year"
    assert data["changes"]["up"][0]["difference"] == pytest.approx(500)
    # Everything paid in 2025 and not in 2026 went down.
    assert {c["before"] > 0 and c["now"] == 0 for c in data["changes"]["down"]} == {True}


def test_what_changed_in_a_month_is_against_the_usual_month(api, household):
    data = get_review(api, year=2025, month=6)
    assert data["changes"]["against"] == "usual_month"
    assert data["changes"]["months"] == 5     # January to May: no lines before
    # The shop's category: 3 × (40 + month) + 25 a month, plus a 50 net in
    # March and the 650 furniture in June. The usual month is the median of
    # January to May (148, 151, 204, 157, 160) = 157; June is 163 + 650.
    top = data["changes"]["up"][0]
    assert (top["before"], top["now"], top["difference"]) == \
        (pytest.approx(157), pytest.approx(813), pytest.approx(656))


# ── biggest and unusual ─────────────────────────────────────────────────────

def test_biggest_expenses_include_the_bills(api, household):
    biggest = get_review(api, year=2025)["biggest"]
    assert len(biggest) == review.BIGGEST
    assert biggest[0]["recipient"] == "Landlord" and biggest[0]["amount"] == pytest.approx(900)


def test_unusual_purchases_leave_the_bills_out(api, household):
    unusual = get_review(api, year=2025)["unusual"]
    assert unusual["enough_history"] is True
    assert [l["recipient"] for l in unusual["lines"]] == ["Furniture shop"]
    assert unusual["lines"][0]["amount"] == pytest.approx(650)
    # A month without one says so with an empty list.
    assert get_review(api, year=2025, month=7)["unusual"]["lines"] == []


def test_too_little_history_has_no_unusual_purchases(api):
    account = add_account(api.db)
    line(api.db, account, -700.0, "2025-04-04")
    unusual = get_review(api, year=2025)["unusual"]
    assert (unusual["enough_history"], unusual["lines"]) == (False, [])


# ── budgets, loans, savings goals, net worth ────────────────────────────────

def test_a_years_budgets_count_the_months_kept(api, household):
    type_id, _ = category(api.db, "expense", 0)
    response = api.post("/api/budgets/", json={
        "type_id": type_id, "amount": 200.0, "period": "monthly", "start_date": "2025-01-01"})
    assert response.status_code == 200, response.text
    budgets = get_review(api, year=2025)["budgets"]
    assert budgets["kind"] == "year" and budgets["finished_months"] == 12
    # 145 + 3 × month spent a month: kept, except March (+50 net of the
    # refund) and June (+650 furniture).
    shop = budgets["budgets"][0]
    assert (shop["months"], shop["months_kept"], shop["months_over"]) == \
        (12, 10, ["March", "June"])
    assert shop["budget"] == pytest.approx(2400)


def test_a_month_shows_each_budget(api, household):
    type_id, _ = category(api.db, "expense", 1)
    api.post("/api/budgets/", json={
        "type_id": type_id, "amount": 1000.0, "period": "monthly", "start_date": "2025-01-01"})
    budgets = get_review(api, year=2025, month=5)["budgets"]
    assert budgets["kind"] == "month"
    assert budgets["budgets"][0]["spent"] == pytest.approx(900)
    assert budgets["budgets"][0]["kept"] is True


def test_loans_repaid_in_the_period(api, household):
    debt = add_debt(api.db, household["mine"], principal=5000.0, rate=0.0)
    assert pay(api, debt, 400.0, date="2025-04-01").status_code == 200
    assert pay(api, debt, 400.0, date="2026-01-01").status_code == 200
    loans = get_review(api, year=2025)["loans"]
    assert loans == [{"name": "Car loan", "payments": 1, "capital_repaid": pytest.approx(400),
                      "interest_paid": pytest.approx(0), "owed_today": pytest.approx(4200)}]


def test_savings_goals_put_in_during_the_period(api, household):
    db = api.db
    goal = db.add_envelope({"name": "Holidays", "target_amount": 2000.0})
    db.add_envelope_transaction({"envelope_id": goal, "transaction_date": "2025-02-01",
                                 "amount": 300.0, "account_id": household["mine"]})
    db.add_envelope_transaction({"envelope_id": goal, "transaction_date": "2026-02-01",
                                 "amount": 100.0, "account_id": household["mine"]})
    goals = get_review(api, year=2025)["savings_goals"]
    assert goals == [{"kind": "save", "name": "Holidays", "put_in": 300.0, "saved": 400.0, "target": 2000.0,
                      "percent": 20.0, "deadline": None}]


def test_net_worth_is_net_worth_history(api, household):
    data = get_review(api, year=2025)
    change = api.get("/api/reports/net-worth/change", params={
        "start_date": "2024-12-31", "end_date": "2025-12-31"}).json()
    assert data["net_worth"]["start"] == pytest.approx(change["start_net_worth"], abs=0.01)
    assert data["net_worth"]["end"] == pytest.approx(change["end_net_worth"], abs=0.01)
    assert data["investments"] is None


def test_the_first_year_has_nothing_to_compare_with(api, household):
    data = get_review(api, year=2025)
    assert data["compared"]["last_year"]["lines"] == 0
    assert (data["changes"]["up"], data["changes"]["down"]) == ([], [])


@pytest.fixture
def bought_before_tracking(api, household):
    """Tracking starts in January 2025; shares bought in November and December
    2024 were entered with their real dates."""
    broker = add_broker(api.db, household["mine"])
    buy_shares(api, broker, "OLD", date_="2024-11-15")
    buy_shares(api, broker, "OLDER", date_="2024-12-10")
    assert api.db.get_transactions({"start_date": "2024-11-01", "end_date": "2024-12-31"})
    return household


def test_a_month_with_only_purchases_was_not_tracked(api, bought_before_tracking):
    data = get_review(api, year=2025, month=11)
    assert data["compared"]["last_year"]["lines"] == 0
    assert data["compared"]["previous"]["lines"] > 0


def test_a_year_with_only_purchases_has_nothing_to_compare_with(api, bought_before_tracking):
    data = get_review(api, year=2025)
    assert data["compared"]["last_year"]["lines"] == 0
    assert (data["changes"]["up"], data["changes"]["down"]) == ([], [])


def test_the_usual_month_counts_tracked_months_only(api, bought_before_tracking):
    # January 2025 has November and December 2024 before it: purchases only.
    assert get_review(api, year=2025, month=1)["changes"]["months"] == 0
    assert get_review(api, year=2025, month=3)["changes"]["months"] == 2
