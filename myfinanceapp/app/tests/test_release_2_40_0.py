"""
2.40.0: charts on Reports › Review. Each one adds up to the figures already
on the page:

- Month by month: the year's months add up to the year's totals; a month
  review shows the 12 months up to it, untracked ones left out.
- Where the money went: every category's spending adds up to money out.
- Spending through the month (or year): the line ends at money out; the
  usual pace is the median of the earlier months day by day.
- Budgets: each month's square says kept, over, running or not in place.
- What you own over time: the line starts and ends at the page's figures.

Run:
  cd app && JWT_SECRET_KEY=test PYTHONPATH=$PWD \
    $VENV/bin/python -m pytest tests/test_release_2_40_0.py -v
"""
from datetime import date

import pytest

import review
from tests.test_release_2_39_0 import (  # noqa: F401 (fixtures)
    bought_before_tracking, category, get_review, household, line)


def test_the_years_months_add_up_to_its_totals(api, household):
    data = get_review(api, year=2025)
    months = data["monthly"]
    assert [m["month"] for m in months] == [f"2025-{m:02d}" for m in range(1, 13)]
    assert sum(m["income"] for m in months) == pytest.approx(data["totals"]["income"])
    assert sum(m["expenses"] for m in months) == pytest.approx(data["totals"]["expenses"])
    assert all(m["savings"] == pytest.approx(m["income"] - m["expenses"]) for m in months)
    # 2024 was not tracked: no line for last year.
    assert {m["last_year_savings"] for m in months} == {None}


def test_a_month_review_shows_the_12_months_up_to_it(api, household):
    months = get_review(api, year=2025, month=6)["monthly"]
    # Only January to June 2025 were tracked.
    assert [m["month"] for m in months] == [f"2025-{m:02d}" for m in range(1, 7)]
    assert [m["reviewed"] for m in months] == [False] * 5 + [True]


def test_untracked_months_are_left_out(api, bought_before_tracking):
    months = get_review(api, year=2025, month=2)["monthly"]
    assert [m["month"] for m in months] == ["2025-01", "2025-02"]


def test_last_years_savings_beside_each_month(api, household):
    line(api.db, household["mine"], 1000.0, "2026-03-25", kind="income")
    months = review.review(api.db, 2026, None, today=date(2026, 12, 3))["monthly"]
    # 2026 has one line, in March: the other months were not tracked.
    assert [m["month"] for m in months] == ["2026-03"]
    assert months[0]["last_year_savings"] == pytest.approx(3000 - 3 * 43 - 25 - 900 - 50)


def test_the_categories_add_up_to_money_out(api, household):
    data = get_review(api, year=2025, month=6)
    by_category = data["by_category"]
    assert sum(c["amount"] for c in by_category) == pytest.approx(data["totals"]["expenses"])
    assert by_category == sorted(by_category, key=lambda c: -c["amount"])
    # The rent first; the shop's category against the usual month (median
    # of January to May).
    assert by_category[0]["amount"] == pytest.approx(900)
    shop = next(c for c in by_category if c["type_id"] == category(api.db, "expense", 0)[0])
    assert (shop["amount"], shop["compared"]) == (pytest.approx(813), pytest.approx(157))


def test_the_pace_ends_at_money_out(api, household):
    data = get_review(api, year=2025, month=6)
    points = data["pace"]["points"]
    assert data["pace"]["kind"] == "day" and len(points) == 30
    assert points[-1]["spent"] == pytest.approx(data["totals"]["expenses"])
    # The usual month: rent on the 2nd, the partner's shop on the 8th, three
    # shops; by the end, the usual month's whole spending.
    assert points[1]["compared"] == pytest.approx(900)
    assert points[-1]["compared"] == pytest.approx(157 + 900)


def test_a_running_month_stops_today():
    lines = type("L", (), {"daily": {"2026-12-02": 50.0}})()
    pace = review._month_pace(lines, date(2026, 12, 1), date(2026, 12, 3), [])
    spent = [p["spent"] for p in pace["points"]]
    assert spent[:3] == [0.0, 50.0, 50.0] and set(spent[3:]) == {None}
    assert {p["compared"] for p in pace["points"]} == {None}


def test_the_year_pace_ends_at_money_out(api, household):
    data = get_review(api, year=2025)
    points = data["pace"]["points"]
    assert data["pace"]["kind"] == "month" and len(points) == 12
    assert points[-1]["spent"] == pytest.approx(data["totals"]["expenses"])
    assert {p["compared"] for p in points} == {None}     # 2024 not tracked


def test_each_budget_month_has_its_square(api, household):
    type_id, _ = category(api.db, "expense", 0)
    api.post("/api/budgets/", json={
        "type_id": type_id, "amount": 200.0, "period": "monthly", "start_date": "2025-03-01"})
    shop = get_review(api, year=2025)["budgets"]["budgets"][0]
    assert shop["by_month"] == ["none", "none", "over", "kept", "kept", "over",
                                "kept", "kept", "kept", "kept", "kept", "kept"]
    running = review.review(api.db, 2026, None, today=date(2026, 3, 10))["budgets"]["budgets"][0]
    assert running["by_month"][:3] == ["kept", "kept", "running"]
    assert running["by_month"][3:] == ["future"] * 9


def test_the_net_worth_line_starts_and_ends_at_the_figures(api, household):
    data = get_review(api, year=2025)
    series = data["net_worth"]["series"]
    assert [p["date"] for p in series] == ["2024-12-31"] + [
        date(2025, m, 28).replace(day=__import__("calendar").monthrange(2025, m)[1]).isoformat()
        for m in range(1, 13)]
    assert series[0]["net_worth"] == pytest.approx(data["net_worth"]["start"])
    assert series[-1]["net_worth"] == pytest.approx(data["net_worth"]["end"])


def test_the_net_worth_line_starts_when_tracking_began(api, household):
    series = get_review(api, year=2025, month=6)["net_worth"]["series"]
    # From the day before the first tracked month: the value tracking began with.
    assert [p["date"] for p in series] == [
        "2024-12-31", "2025-01-31", "2025-02-28", "2025-03-31", "2025-04-30", "2025-05-31", "2025-06-30"]
