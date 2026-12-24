"""
2.80.0: the rest of the month on the dashboard (`reports.month_ahead`).

What is left to spend a day once the bills are paid, the money on the last day
with the salaries still to come, and what the month is on track to save. The
income still to come is found from past months, as the bills are.

Run:
  cd app && JWT_SECRET_KEY=test PYTHONPATH=$PWD \
    $VENV/bin/python -m pytest tests/test_month_ahead.py -v
"""
from calendar import monthrange
from datetime import date, timedelta

import pytest
from dateutil.relativedelta import relativedelta

from tests.test_release_2_11_1 import add_account, add_debt, pay

FIRST = date.today().replace(day=1)
TODAY = FIRST + timedelta(days=10)          # the 11th
DAYS = monthrange(TODAY.year, TODAY.month)[1]


def subtype(db, category, name=None):
    with db.db_connection(commit=False) as conn:
        return tuple(conn.execute(
            "SELECT tt.id, ts.id FROM transaction_types tt JOIN transaction_subtypes ts ON ts.type_id = tt.id"
            " WHERE tt.name = ? AND (? IS NULL OR ts.name = ?) ORDER BY ts.id", (category, name, name)).fetchone())


def line(db, account, amount, day, category, payee="", name=None, **extra):
    type_id, subtype_id = subtype(db, category, name)
    return db.add_transaction({"account_id": account, "amount": amount, "transaction_date": day.isoformat(),
                               "currency": "EUR", "type_id": type_id, "subtype_id": subtype_id,
                               "description": "", "destinataire": payee, "confirmed": True, **extra})


def monthly(db, account, amounts, day, category, payee="", **extra):
    """One line a month, the last amount last month."""
    for back, amount in zip(range(len(amounts), 0, -1), amounts):
        line(db, account, amount, FIRST - relativedelta(months=back) + timedelta(days=day - 1),
             category, payee, **extra)


def budget(db, category, amount, **extra):
    return db.add_budget({"type_id": subtype(db, category)[0], "amount": amount,
                          "start_date": "2020-01-01", **extra})


@pytest.fixture
def db(api):
    return api.db


@pytest.fixture
def ahead(db):
    from api.reports import month_ahead
    return lambda today=TODAY: month_ahead(db, today)


@pytest.fixture
def mine(db):
    return add_account(db, balance=3000.0, opening_date="2020-01-01")


@pytest.fixture
def theirs(db):
    return add_account(db, name="Partner's", owner=db.add_owner("Partner"), balance=1000.0,
                       opening_date="2020-01-01")


def salary(db, account, amounts=(2000.0,) * 4, day=25, **extra):
    monthly(db, account, amounts, day, "Salary", name="Monthly Salary", **extra)


# ── the income still to come ─────────────────────────────────────────────────

def test_two_salaries_without_a_name_are_two_salaries(db, ahead, mine, theirs):
    salary(db, theirs, day=25)
    salary(db, mine, (2500.0,) * 4, day=28)
    income = ahead()["income"]
    assert [(i["owner_name"], i["amount"], i["due_date"][-2:], i["late"]) for i in income] == [
        ("Partner", 2000.0, "25", False), (db.get_owners()[0]["name"], 2500.0, "28", False)]


def test_a_salary_that_came_in_is_not_awaited_whatever_the_name(db, ahead, mine):
    salary(db, mine, payee="ACME")
    line(db, mine, 2050.0, TODAY, "Salary", "Acme GmbH", "Monthly Salary")
    assert ahead()["income"] == [] and ahead()["income_total"] == 0


def test_a_part_of_it_leaves_the_rest(db, ahead, mine):
    salary(db, mine)
    line(db, mine, 500.0, TODAY, "Salary", name="Monthly Salary")
    assert ahead()["income"][0]["amount"] == 1500.0


def test_a_late_salary_stays_and_says_so(db, ahead, mine):
    salary(db, mine, day=5)
    assert ahead()["income"][0]["late"] is True and ahead()["income_total"] == 2000.0


def test_one_bonus_hides_nothing(db, ahead, mine):
    salary(db, mine, (2000.0, 2000.0, 2010.0, 4100.0))
    monthly(db, mine, (900.0,), 25, "Salary", name="Bonus")
    assert [i["amount"] for i in ahead()["income"]] == [2010.0]


def test_a_salary_that_changes_too_much_is_said_not_guessed(db, ahead, mine):
    salary(db, mine, (1000.0, 2000.0, 3000.0))
    result = ahead()
    assert result["income"] == []
    assert [i["category"] for i in result["not_counted"]] == ["Salary"]


@pytest.mark.parametrize("category,name,amounts", [
    ("Investment Income", "Interest", (50.0,) * 4),       # not an everyday income
    ("Other Income", "Gift", (100.0, 900.0, 20.0)),       # irregular: neither counted nor said
    ("Salary", "Monthly Salary", (2000.0, 2000.0)),       # too short a history
])
def test_other_income_is_not_awaited(db, ahead, mine, category, name, amounts):
    monthly(db, mine, amounts, 25, category, name=name)
    result = ahead()
    assert result["income"] == [] and result["not_counted"] == []


def test_a_salary_that_stopped_is_not_awaited(db, ahead, mine):
    for back in (5, 4, 3, 2):
        line(db, mine, 2000.0, FIRST - relativedelta(months=back) + timedelta(days=24), "Salary",
             name="Monthly Salary")
    assert ahead()["income"] == []


# ── the month's figures ──────────────────────────────────────────────────────

def test_the_last_day_adds_up(db, ahead, mine):
    """Accounts + salary - every bill - what the budgets still allow."""
    salary(db, mine)
    monthly(db, mine, (-60.0,) * 4, 20, "Transport", "Power")       # in a budget
    monthly(db, mine, (-100.0,) * 4, 22, "Health", "Clinic")    # in none
    budget(db, "Transport", 100.0)
    budget(db, "Food", 500.0)
    budget(db, "Entertainment", 1200.0, period="yearly")            # not this month's
    line(db, mine, -100.0, TODAY, "Food", "Market")
    r = ahead()
    balance = 3000 + 4 * (2000 - 60 - 100) - 100
    assert r["everyday_balance"] == balance
    assert (r["bills_total"], r["income_total"]) == (160.0, 2000.0)
    assert r["rest"] == 500 + 100 - 100 - 60            # left in the budgets, less their bill
    assert r["days_left"] == DAYS - 11
    assert r["per_day"] == round(r["rest"] / r["days_left"], 2)
    assert r["end_balance"] == balance + 2000 - 160 - r["rest"]
    assert r["on_track"] == 2000 - 100 - 160 - r["rest"]


def test_only_everyday_accounts_count_each_in_its_currency(db, ahead, mine):
    db.set_preference("display_currency", "EUR")
    add_account(db, name="Savings", balance=9000.0, account_type="savings")
    add_account(db, name="Wallet", balance=100.0, account_type="cash")
    add_account(db, name="Kort", balance=1000.0, currency="SEK")
    kronor = db.get_rate_book().convert(1000.0, "SEK", "EUR")
    assert kronor < 500
    assert ahead()["everyday_balance"] == round(3100 + kronor, 2)


def test_without_an_everyday_account_or_budget_nothing_is_invented(ahead):
    r = ahead()
    assert r["everyday_balance"] is None and r["end_balance"] is None
    assert (r["has_budgets"], r["rest"], r["bills"], r["income"]) == (False, 0, [], [])


def test_a_bill_due_next_month_is_not_this_months(db, ahead, mine):
    monthly(db, mine, (-60.0,) * 4, 5, "Transport", "Power")
    assert [b["late"] for b in ahead()["bills"]] == [True]
    line(db, mine, -60.0, TODAY, "Transport", "Power")
    assert ahead()["bills"] == []


def test_a_loan_leaves_the_accounts_but_is_not_spending(db, api, ahead, mine):
    debt = add_debt(db, mine, rate=0.0)
    r = ahead()
    assert (r["bills_total"], r["rest"]) == (100.0, 0)
    assert r["end_balance"] == 2900.0 and r["on_track"] == 0
    # The Debt budget counts loan payments: the bill is in it, once.
    budget(db, "Debt", 100.0)
    r = ahead()
    assert r["rest"] == 0 and r["end_balance"] == 2900.0
    assert pay(api, debt, 100.0, date=TODAY.isoformat()).status_code == 200
    r = ahead()
    assert r["bills"] == [] and r["end_balance"] == 2900.0 and r["too_fast"] == []


def test_a_budget_of_one_person_covers_their_bills_only(db, ahead, mine, theirs):
    monthly(db, theirs, (-60.0,) * 4, 20, "Transport", "Power")
    budget(db, "Transport", 100.0, owner_id=db.get_owners()[0]["id"])
    assert ahead()["rest"] == 100.0
    budget(db, "Transport", 100.0, owner_id=[o for o in db.get_owners() if o["name"] == "Partner"][0]["id"])
    assert ahead()["rest"] == 140.0


def test_bills_larger_than_the_budgets_leave_nothing_to_spend(db, ahead, mine):
    monthly(db, mine, (-150.0,) * 4, 20, "Transport", "Power")
    budget(db, "Transport", 100.0)
    r = ahead()
    assert (r["per_day"], r["short"]) == (0, 50.0)


def test_the_last_day_is_all_for_today(db, ahead, mine):
    budget(db, "Food", 300.0)
    r = ahead(FIRST + timedelta(days=DAYS - 1))
    assert (r["days_left"], r["per_day"]) == (0, 300.0)


# ── too fast ─────────────────────────────────────────────────────────────────

def test_too_fast_leaves_the_bills_aside(db, ahead, mine):
    monthly(db, mine, (-900.0,) * 4, 1, "Housing", "Landlord")
    line(db, mine, -900.0, FIRST, "Housing", "Landlord")
    budget(db, "Housing", 1000.0)                      # 90% used, by the rent
    food = budget(db, "Food", 600.0)
    line(db, mine, -290.0, TODAY, "Food", "Market")    # 48% after a third of the month: close
    assert ahead()["too_fast"] == []
    line(db, mine, -30.0, TODAY, "Food", "Bakery")
    assert ahead()["too_fast"] == [food]
    line(db, mine, -400.0, TODAY, "Food", "Butcher")   # over: said as such, not twice
    assert ahead()["too_fast"] == []


def test_the_route_answers_on_an_empty_ledger(api):
    response = api.get("/api/reports/month-ahead")
    assert response.status_code == 200 and response.json()["bills"] == []
