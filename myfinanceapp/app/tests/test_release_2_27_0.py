"""
2.27.0: budget alerts in the app, under the bell.

- Every budget alerts at the default warning level (90%) and at 100%, plus
  any levels of its own ("Extra alerts" in the budget dialog).
- Each level once per budget and period; when several are crossed at once,
  only the highest is sent, and the lower ones never come afterwards.
- A monthly budget starts over each month; a yearly one is compared with the
  spending since 1 January, against its whole amount, and starts over each year.
- Read or unread is per login.

Run:
  cd app && JWT_SECRET_KEY=test PYTHONPATH=$PWD \
    $VENV/bin/python -m pytest tests/test_release_2_27_0.py -v
"""
from datetime import date

import pytest

import budget_alerts
from database import FinanceDatabase
from tests.test_release_2_11_1 import add_account

NOV = date(2026, 11, 20)


@pytest.fixture
def home(api):
    db = api.db
    owners = [o["id"] for o in db.get_owners()]
    account = add_account(db, balance=0.0, owner=owners[0])
    with db.db_connection(commit=False) as conn:
        food = tuple(conn.execute(
            "SELECT tt.id, ts.id FROM transaction_types tt "
            "JOIN transaction_subtypes ts ON ts.type_id = tt.id "
            "WHERE tt.name = 'Food' LIMIT 1").fetchone())
    return {"db": db, "account": account, "food": food, "owners": owners}


def spend(home, amount, day, owner=None):
    home["db"].add_transaction({
        "account_id": home["account"], "amount": -amount, "transaction_date": day,
        "currency": "EUR", "type_id": home["food"][0], "subtype_id": home["food"][1],
        "description": "groceries", "destinataire": "Lidl", "owner_id": owner,
        "confirmed": True})


def budget(home, amount=300.0, period="monthly", owner=None, levels=None):
    return home["db"].add_budget({
        "type_id": home["food"][0], "amount": amount, "currency": "EUR", "period": period,
        "start_date": "2026-01-01", "owner_id": owner, "alert_levels": levels})


def check(home, today=NOV):
    return budget_alerts.check_budgets(home["db"], today=today, default_level=90)


def alerts(home):
    return home["db"].get_notifications("fabrice", 50)


def test_90_then_100_each_once(home):
    budget(home, 300.0)
    spend(home, 200.0, "2026-11-02")
    assert check(home) == []                              # 67%

    spend(home, 75.0, "2026-11-05")                       # 92%
    assert len(check(home)) == 1
    assert check(home) == []                              # not twice
    assert alerts(home)[0]["title"] == "Food: 90% used"
    assert alerts(home)[0]["message"] == "€275.00 of €300.00, €25.00 left (November 2026)"

    spend(home, 50.0, "2026-11-08")                       # 108%
    assert len(check(home)) == 1
    assert check(home) == []
    assert alerts(home)[0]["title"] == "Food: budget exceeded"
    assert "over by €25.00" in alerts(home)[0]["message"]


def test_one_alert_when_several_levels_are_crossed_at_once(home):
    budget(home, 300.0, levels=[50, 75])
    spend(home, 320.0, "2026-11-02")                      # 0 -> 107%
    assert len(check(home)) == 1
    assert [a["level"] for a in alerts(home)] == [100]

    # A refund brings it back to 80%: 90% is lower than what was sent, so nothing.
    spend(home, -60.0, "2026-11-03")
    assert check(home) == []


def one_budget(api, budget_id):
    """A budget as the Budgets page lists it."""
    return next(b for b in api.get("/api/budgets/").json()["budgets"] if b["id"] == budget_id)


def test_extra_levels_from_the_api(api, home):
    response = api.post("/api/budgets/", json={
        "type_id": home["food"][0], "amount": 400.0, "currency": "EUR",
        "period": "monthly", "start_date": "2026-01-01", "alert_levels": [75, 50, 50]})
    assert response.status_code == 200, response.text
    budget_id = response.json()["budget_id"]
    assert one_budget(api, budget_id)["alert_levels"] == [50, 75]

    spend(home, 210.0, "2026-11-02")                      # 52%
    assert len(check(home)) == 1
    spend(home, 100.0, "2026-11-03")                      # 77%
    assert len(check(home)) == 1
    assert [a["level"] for a in alerts(home)] == [75, 50]

    # Cleared, and a bad level refused
    api.put(f"/api/budgets/{budget_id}", json={"alert_levels": []})
    assert one_budget(api, budget_id)["alert_levels"] == []
    assert api.post("/api/budgets/", json={
        "type_id": home["food"][0], "amount": 1.0, "start_date": "2026-01-01",
        "alert_levels": [0]}).status_code == 422


def test_editing_the_currency_is_saved(api, home):
    budget_id = budget(home)
    api.put(f"/api/budgets/{budget_id}", json={"currency": "SEK"})
    assert one_budget(api, budget_id)["currency"] == "SEK"


def test_a_monthly_budget_starts_over_each_month(home):
    budget(home, 100.0)
    spend(home, 95.0, "2026-11-02")
    assert len(check(home)) == 1
    spend(home, 95.0, "2026-12-02")
    assert len(check(home, today=date(2026, 12, 5))) == 1
    assert [a["period_key"] for a in alerts(home)] == ["2026-12", "2026-11"]


def test_a_yearly_budget_counts_the_year_so_far(home):
    budget(home, 1200.0, period="yearly")
    spend(home, 500.0, "2026-03-10")
    spend(home, 400.0, "2026-07-10")
    spend(home, 100.0, "2026-11-10")
    spend(home, 999.0, "2025-12-31")                      # last year: not counted

    item = home["db"].get_budget_vs_actual(2026, 11)["categories"][0]
    assert item["period"] == "yearly"
    assert item["period_key"] == "2026"
    assert item["budget"] == 1200.0                       # not 100 a month
    assert item["actual"] == 1000.0

    assert check(home) == []                              # 83%
    spend(home, 90.0, "2026-11-12")                       # 91%
    assert len(check(home)) == 1
    assert alerts(home)[0]["message"].endswith("(2026)")
    assert check(home, today=date(2026, 12, 3)) == []     # same year: not again


def test_a_monthly_budget_still_counts_only_the_month(home):
    budget(home, 300.0)
    spend(home, 500.0, "2026-10-10")
    spend(home, 50.0, "2026-11-10")
    item = home["db"].get_budget_vs_actual(2026, 11)["categories"][0]
    assert (item["period"], item["actual"]) == ("monthly", 50.0)


def test_two_people_with_a_budget_on_the_same_category(home):
    me, her = home["owners"][:2]
    budget(home, 100.0, owner=me)
    budget(home, 100.0, owner=her)
    spend(home, 95.0, "2026-11-02", owner=her)
    assert len(check(home)) == 1
    names = {o["id"]: o["name"] for o in home["db"].get_owners()}
    assert alerts(home)[0]["title"] == f"Food ({names[her]}): 90% used"


def test_no_repeat_after_a_restart(home):
    budget(home, 100.0)
    spend(home, 95.0, "2026-11-02")
    assert len(check(home)) == 1
    reopened = FinanceDatabase(db_path=home["db"].db_path)
    assert budget_alerts.check_budgets(reopened, today=NOV, default_level=90) == []


def test_read_is_per_login(home):
    db = home["db"]
    budget(home, 100.0)
    spend(home, 95.0, "2026-11-02")
    check(home)
    assert db.count_unread_notifications("fabrice") == 1
    assert db.count_unread_notifications("partner") == 1
    db.mark_notifications_read("fabrice")
    assert db.count_unread_notifications("fabrice") == 0
    assert db.count_unread_notifications("partner") == 1
    assert db.get_notifications("partner")[0]["is_read"] is False


def test_the_bell_checks_and_marks_read(api, home, monkeypatch):
    monkeypatch.setattr(budget_alerts, "default_warning_level", lambda: 90)
    budget(home, 100.0)
    spend(home, 120.0, date.today().isoformat())          # however it got in
    body = api.get("/api/notifications/").json()
    assert body["unread"] == 1
    assert body["notifications"][0]["link"] == "/budgets"
    note = body["notifications"][0]["id"]
    assert api.post("/api/notifications/read", json={"ids": [note]}).json()["unread"] == 0
    assert api.get("/api/notifications/").json()["notifications"][0]["is_read"] is True
