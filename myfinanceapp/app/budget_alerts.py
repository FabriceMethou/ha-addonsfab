"""
Budget alerts shown in the app, under the bell.

Each budget alerts at the default warning level (90% unless changed on the
Notifications page), at 100%, and at any level of its own. A monthly budget
starts over each month, a yearly one each year.

Each level alerts once per budget and period. When one check finds several
levels crossed at once (one big purchase going from 80% to 105%), only the
highest one is sent, and the lower ones are never sent afterwards: the rule is
"alert when the budget reaches a level above the highest one already sent".

Checks run when the bell asks for its alerts (which the website does after
every change), and every hour in the background.
"""
import logging
import time
from datetime import date
from typing import Callable, Dict, List, Optional

logger = logging.getLogger(__name__)

KIND = 'budget'
DEFAULT_WARNING_LEVEL = 90
CHECK_EVERY_SECONDS = 3600
FIRST_CHECK_AFTER_SECONDS = 90

MONTHS = ["January", "February", "March", "April", "May", "June", "July",
          "August", "September", "October", "November", "December"]


def default_warning_level() -> int:
    """The level set on the Notifications page (Budget Warning Percentage)."""
    try:
        from alerts import AlertManager
        level = AlertManager().config.get('thresholds', {}).get('budget_percentage')
        level = int(level)
        return level if level > 0 else DEFAULT_WARNING_LEVEL
    except Exception:
        return DEFAULT_WARNING_LEVEL


def levels_for(item: Dict, default_level: int) -> List[int]:
    """Every level a budget alerts at, lowest first."""
    return sorted({default_level, 100, *(item.get('alert_levels') or [])})


def _money(amount: float, currency: str, symbols: Dict[str, str]) -> str:
    symbol = symbols.get(currency)
    text = f"{amount:,.2f}"
    return f"{symbol}{text}" if symbol else f"{text} {currency}"


def _period_label(item: Dict) -> str:
    key = item['period_key']
    if item.get('period') == 'yearly':
        return key
    year, month = key.split('-')
    return f"{MONTHS[int(month) - 1]} {year}"


def describe(item: Dict, level: int, symbols: Dict[str, str]) -> Dict[str, str]:
    """Title and message of the alert for a budget reaching `level`."""
    name = item['type_name']
    if item.get('owner_name'):
        name = f"{name} ({item['owner_name']})"
    currency = item.get('budget_currency') or 'EUR'
    spent = item['actual_original']
    limit = item['budget_original']
    period = _period_label(item)
    of_budget = f"{_money(spent, currency, symbols)} of {_money(limit, currency, symbols)}"
    if level >= 100 and spent > limit:
        # 110% and the like say so, or two alerts would read the same.
        title = f"{name}: {level}% used" if level > 100 else f"{name}: budget exceeded"
        message = (f"{of_budget}, over by {_money(spent - limit, currency, symbols)} "
                   f"({period})")
    elif level >= 100:
        title = f"{name}: budget fully used"
        message = f"{of_budget} ({period})"
    else:
        title = f"{name}: {level}% used"
        message = (f"{of_budget}, {_money(limit - spent, currency, symbols)} left "
                   f"({period})")
    return {'title': title, 'message': message}


def check_budgets(db, today: Optional[date] = None,
                  default_level: Optional[int] = None) -> List[int]:
    """Create the alerts that are due. Returns the new alerts' ids."""
    today = today or date.today()
    if default_level is None:
        default_level = default_warning_level()
    items = db.get_budget_vs_actual(today.year, today.month).get('categories', [])
    if not items:
        return []
    sent = db.get_notified_levels(KIND, sorted({i['period_key'] for i in items}))
    symbols = {c['code']: c.get('symbol') or '' for c in db.get_currencies(active_only=False)}

    created = []
    for item in items:
        limit = item.get('budget_original') or 0
        if limit <= 0:
            continue
        used = item['actual_original'] / limit * 100
        reached = [lvl for lvl in levels_for(item, default_level) if used >= lvl]
        if not reached:
            continue
        level = reached[-1]
        if level <= sent.get((item['budget_id'], item['period_key']), 0):
            continue
        text = describe(item, level, symbols)
        new_id = db.add_notification(KIND, item['budget_id'], item['period_key'], level,
                                     text['title'], text['message'], link='/budgets')
        if new_id:
            created.append(new_id)
    return created


def run_forever(db, check: Callable[[], object] = None) -> None:
    """Thread body: an hourly check, so alerts come even when nobody edits."""
    if check is None:
        def check():
            check_budgets(db)
            # Savings goals: the monthly put-aside, reminders, goal reached.
            import savings_goals
            savings_goals.check(db)
            # Month close (2.48.0): the reminder, or the month's review.
            import month_close
            month_close.check(db)
            # Also what waited for the Signal server to come back.
            import signal_notify
            signal_notify.deliver_pending(db)
            # The daily spending e-mail, when e-mail is set up.
            import alerts
            alerts.check_daily_spending_email(db)
    time.sleep(FIRST_CHECK_AFTER_SECONDS)
    while True:
        try:
            check()
        except Exception as e:
            logger.warning("Budget alert check failed: %s", e)
        time.sleep(CHECK_EVERY_SECONDS)
