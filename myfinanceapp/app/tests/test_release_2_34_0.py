"""
2.34.0: bills coming up.

The bills still to come, found as the forecast finds them (a recipient paid
every month, quarter or year for a steady amount): the next 30 days, then the
quarterly and yearly ones later in the year. A monthly bill already paid this
month is next due next month; one whose day passed unpaid is "late". Shopping
(several times a month) is never a bill. Nothing is written.

Run:
  cd app && JWT_SECRET_KEY=test PYTHONPATH=$PWD \
    $VENV/bin/python -m pytest tests/test_release_2_34_0.py -v
"""
from datetime import date

from predictions import SpendingPredictor
from tests.test_spending_prediction import MONTHS, household, tx

TODAY = date(2026, 9, 25)


def upcoming(rows, today=TODAY):
    return SpendingPredictor(rows, today=today).upcoming_bills()


def by_payee(entries):
    return {b["payee"]: b for b in entries}


def test_unpaid_monthly_bills_are_late_and_the_yearly_one_is_soon():
    result = upcoming(household())
    soon = by_payee(result["soon"])
    assert set(soon) == {"Landlord", "Stadtwerke", "Allianz"}   # Lidl is shopping
    assert (soon["Landlord"]["due_date"], soon["Landlord"]["late"]) == ("2026-09-01", True)
    assert (soon["Allianz"]["due_date"], soon["Allianz"]["kind"]) == ("2026-10-15", "yearly")
    assert soon["Allianz"]["late"] is False
    assert result["soon_total"] == round(900 + 45 + 480, 2)


def test_a_bill_paid_this_month_is_next_due_next_month():
    rows = household() + [tx("2026-09-01", -900.0, "Landlord", "Housing")]
    landlord = by_payee(upcoming(rows)["soon"])["Landlord"]
    assert (landlord["due_date"], landlord["late"]) == ("2026-10-01", False)


def test_a_yearly_bill_beyond_thirty_days_is_later():
    rows = [r for r in household(MONTHS[:-1]) if r["transaction_date"] < "2026-08"]
    result = upcoming(rows, today=date(2026, 8, 10))
    assert "Allianz" not in by_payee(result["soon"])
    assert by_payee(result["later"])["Allianz"]["due_date"] == "2026-10-15"


def test_no_history_no_bills():
    assert SpendingPredictor([], today=TODAY).upcoming_bills() == {"soon": [], "later": [], "soon_total": 0.0}


def test_the_route_answers_on_an_empty_ledger(api):
    response = api.get("/api/reports/upcoming-bills")
    assert response.status_code == 200
    assert response.json()["soon"] == [] and response.json()["currency"] == "EUR"
