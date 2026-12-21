"""
2.26.0: the hourly rate of Work Hours from the salary lines.

A work profile can take its salary from the Salary lines recorded instead of
a typed figure: the average pay received per month over the last N months
(12 by default), for the person who owns the lines, converted to the
profile's currency at each payment's date. Bonus and overtime count; the
reimbursements filed under Salary do not; a month with no pay is not a zero.
The hours per month stay typed. Profiles typed by hand work as before.

Run:
  cd app && JWT_SECRET_KEY=test PYTHONPATH=$PWD \
    $VENV/bin/python -m pytest tests/test_release_2_26_0.py -v
"""
from datetime import date, timedelta

import pytest

from tests.test_release_2_11_1 import add_account


def days_ago(n):
    return (date.today() - timedelta(days=n)).isoformat()


def salary_line(api, account, amount, when, sub_name="Monthly Salary", owner=None):
    db = api.db
    salary = next(c for c in api.get("/api/categories/hierarchy").json()["categories"]
                  if c["name"] == "Salary")
    sub = next((s["id"] for s in salary["subtypes"] if s["name"] == sub_name), None) or \
        api.post("/api/categories/subtypes", json={
            "type_id": salary["id"], "name": sub_name}).json()["subtype_id"]
    return db.add_transaction({
        "account_id": account, "amount": amount, "transaction_date": when, "currency": "EUR",
        "type_id": salary["id"], "subtype_id": sub, "description": "", "destinataire": "Employer",
        "owner_id": owner, "confirmed": True})


@pytest.fixture
def me(api):
    db = api.db
    owner = db.get_owners()[0]["id"]
    account = add_account(db, balance=0.0, owner=owner)
    salary_line(api, account, 3000.0, days_ago(70))
    salary_line(api, account, 3000.0, days_ago(40))
    salary_line(api, account, 600.0, days_ago(40), sub_name="Bonus")         # same month
    salary_line(api, account, 400.0, days_ago(41), sub_name="Reimbursement Audit")
    salary_line(api, account, 3500.0, days_ago(400))                         # too old
    return {"owner": owner, "account": account}


def profile(api, owner):
    return next(p for p in api.get("/api/work-profiles/").json()["work_profiles"] if p["owner_id"] == owner)


def test_the_salary_comes_from_the_lines(api, me):
    response = api.post("/api/work-profiles/", json={
        "owner_id": me["owner"], "salary_source": "lines", "salary_months": 12,
        "working_hours_per_month": 150, "currency": "EUR"})
    assert response.status_code == 200, response.text

    p = profile(api, me["owner"])
    months = len({days_ago(70)[:7], days_ago(40)[:7]})
    assert p["salary_info"]["payments"] == 3                  # 2 salaries + the bonus
    assert p["monthly_salary"] == pytest.approx(6600 / months)
    assert p["hourly_rate"] == pytest.approx(6600 / months / 150)


def test_the_calculator_uses_it(api, me):
    api.post("/api/work-profiles/", json={
        "owner_id": me["owner"], "salary_source": "lines", "working_hours_per_month": 150,
        "currency": "EUR"})
    rate = profile(api, me["owner"])["hourly_rate"]
    result = api.post("/api/work-profiles/calculate",
                      params={"amount": 100, "owner_id": me["owner"]}).json()
    assert result["work_hours"] == pytest.approx(100 / rate)


def test_someone_else_s_salary_does_not_count(api, me):
    db = api.db
    other = db.add_owner("Other")
    salary_line(api, me["account"], 9000.0, days_ago(20), owner=other)
    api.post("/api/work-profiles/", json={
        "owner_id": me["owner"], "salary_source": "lines", "working_hours_per_month": 150,
        "currency": "EUR"})
    assert profile(api, me["owner"])["salary_info"]["payments"] == 3


def test_without_salary_lines_the_calculator_says_so(api):
    owner = api.db.get_owners()[0]["id"]
    api.post("/api/work-profiles/", json={
        "owner_id": owner, "salary_source": "lines", "working_hours_per_month": 150})
    result = api.post("/api/work-profiles/calculate", params={"amount": 100, "owner_id": owner})
    assert result.status_code == 400 and "salary lines" in result.json()["detail"]


def test_a_typed_salary_works_as_before(api):
    owner = api.db.get_owners()[0]["id"]
    assert api.post("/api/work-profiles/", json={
        "owner_id": owner, "working_hours_per_month": 160}).status_code == 400
    api.post("/api/work-profiles/", json={
        "owner_id": owner, "monthly_salary": 3200, "working_hours_per_month": 160})
    assert profile(api, owner)["hourly_rate"] == pytest.approx(20)
