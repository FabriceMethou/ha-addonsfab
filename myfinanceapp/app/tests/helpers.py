"""Small helpers shared by tests that call the database directly."""
import calendar
from datetime import date


def month_totals(db, year, month):
    """Income and spending of a month as the reports count them (reports._totals).

    Replaces the old FinanceDatabase.get_monthly_summary, which only tests used."""
    from api import reports
    reports.db = db
    start = date(year, month, 1).isoformat()
    end = date(year, month, calendar.monthrange(year, month)[1]).isoformat()
    rows = [t for t in db.get_transactions({"start_date": start, "end_date": end}) if t.get("confirmed")]
    income, expenses = reports._totals(rows, db.get_preference("display_currency", "EUR"))
    return {"total_income": income, "total_expenses": expenses}


def net_worth_now(db):
    """Net worth today in the display currency (the figure the dashboard shows)."""
    return db.get_net_worth_at(date.today().isoformat())
