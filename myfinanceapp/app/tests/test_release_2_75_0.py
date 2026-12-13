"""
2.75.0: "Not a bill". A line hidden from Bills coming up stays out of the list,
the total, the forecast and the review's bills until it is restored.
"""
from datetime import date

from dateutil.relativedelta import relativedelta

import review
from tests.test_release_2_11_1 import add_account
from tests.test_release_2_39_0 import line


def test_hide_and_restore(api):
    account = add_account(api.db, balance=20000.0)
    for back in range(1, 7):
        day = date.today().replace(day=1) - relativedelta(months=back)
        line(api.db, account, -50.0, day.isoformat(), payee="Gym")

    def bills():
        return api.get("/api/reports/upcoming-bills", params={"days": 62}).json()

    def forecast():
        data = api.get("/api/reports/spending-prediction").json()
        return [b["payee"] for b in data["prediction"]["upcoming_bills"]]

    before = bills()
    gym = next(b for b in before["soon"] if b["payee"] == "Gym")
    choice = {"payee": "Gym", "category": gym["category"]}
    assert "Gym" in forecast()
    key, month_start = ("Gym", gym["category"]), date.today().replace(day=1)
    assert key in review._bills(api.db, month_start, date.today())

    url = "/api/reports/upcoming-bills/hidden"
    assert api.post(url, json={**choice, "hidden": True}).status_code == 200
    after = bills()
    assert after["soon"] == [] and after["soon_total"] == 0
    assert after["hidden"] == [choice]
    assert "Gym" not in forecast()
    assert key not in review._bills(api.db, month_start, date.today())

    assert api.post(url, json={**choice, "hidden": False}).status_code == 200
    assert bills() == before


def test_a_loan_is_not_hidden(api):
    response = api.post("/api/reports/upcoming-bills/hidden",
                        json={"payee": "Family loan", "category": "Loan payment", "hidden": True})
    assert response.status_code == 400
