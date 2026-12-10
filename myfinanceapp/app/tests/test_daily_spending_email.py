"""
The daily spending e-mail (alerts.check_daily_spending_email).

Since 2.59.0 it runs from the hourly check, not when a line is saved, and goes
out at most once a day: the day is kept in the database, so a restart does not
send it again, and a failed send is tried again at the next check.
"""
from datetime import date

import alerts
from tests.test_release_2_46_0 import add_cash, expense


class FakeManager:
    def __init__(self, works=True):
        self.config = {'email': {'enabled': True}, 'thresholds': {'daily_spending': 50}}
        self.works = works
        self.sent = 0

    check_daily_spending = alerts.AlertManager.check_daily_spending

    def send_alert_notification(self, alert):
        self.sent += 1
        return self.works


def test_daily_email_goes_once_a_day_and_survives_a_restart(api):
    db = api.db
    expense(db, add_cash(db), -80.0, date.today().isoformat(), 'Shop')

    first = FakeManager()
    assert alerts.check_daily_spending_email(db, first)['amount'] == 80.0
    assert alerts.check_daily_spending_email(db, first)
    assert first.sent == 1
    # A new manager is what a restart gives: the database still knows.
    after_restart = FakeManager()
    alerts.check_daily_spending_email(db, after_restart)
    assert after_restart.sent == 0


def test_a_failed_daily_email_is_tried_again(api):
    db = api.db
    expense(db, add_cash(db), -80.0, date.today().isoformat(), 'Shop')

    broken = FakeManager(works=False)
    alerts.check_daily_spending_email(db, broken)
    working = FakeManager()
    alerts.check_daily_spending_email(db, working)
    assert (broken.sent, working.sent) == (1, 1)


def test_no_daily_email_under_the_threshold(api):
    db = api.db
    expense(db, add_cash(db), -20.0, date.today().isoformat(), 'Shop')
    manager = FakeManager()
    assert alerts.check_daily_spending_email(db, manager) is None
    assert manager.sent == 0
