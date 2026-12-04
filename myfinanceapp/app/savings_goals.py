"""
Savings goals (2.42.0): what each goal needs, and what runs by itself.

A goal ("envelope" in the code and the database) earmarks money that stays on
an account; its saved amount is the sum of its entries (database triggers keep
envelopes.current_amount equal to it).

The plan: put `monthly_amount` aside each month, or, without one, what is left
divided by the months to the deadline (this month included). A month counts as
done once what went in this month reaches that amount.

What runs by itself, from the hourly check (budget_alerts.run_forever) and
when the bell asks for alerts:
- the automatic put-aside: on the goal's day, once a month, its monthly amount
  goes in on its account (never more than what is left to reach the target);
- a reminder under the bell (and on Signal) on the goal's day, once a month,
  when that month's amount is not in yet;
- "goal reached", once.
"""
import logging
from datetime import date
from typing import Any, Dict, List, Optional

logger = logging.getLogger(__name__)

KIND = 'goal'


def _months_left(today: date, deadline: Optional[str]) -> Optional[int]:
    """Months to the deadline, this one included; 0 once it has passed."""
    if not deadline:
        return None
    end = date.fromisoformat(deadline[:10])
    if end < today:
        return 0
    return (end.year - today.year) * 12 + end.month - today.month + 1


def plan(goal: Dict[str, Any], entries: List[Dict[str, Any]], today: Optional[date] = None) -> Dict[str, Any]:
    """Where a goal stands and what this month asks of it."""
    today = today or date.today()
    saved = round(sum(e['amount'] for e in entries), 2)
    target = round(goal.get('target_amount') or 0, 2)
    left = round(max(0.0, target - saved), 2)
    month = today.isoformat()[:7]
    # Money put in this month: deposits, not a starting amount or spending.
    this_month = round(sum(e['amount'] for e in entries
                           if (e.get('transaction_date') or '')[:7] == month
                           and e['amount'] > 0 and e.get('kind') in ('manual', 'auto')), 2)
    months = _months_left(today, goal.get('deadline'))
    if goal.get('monthly_amount'):
        monthly = round(goal['monthly_amount'], 2)
    elif months:
        # What is left now, plus what went in this month, spread from this month on.
        monthly = round((left + this_month) / months, 2)
    else:
        monthly = None
    if target and saved >= target - 0.005:
        status = 'reached'
    elif months == 0:
        status = 'late'
    elif monthly is None:
        status = 'no_plan'
    elif this_month >= monthly - 0.005:
        status = 'done'
    else:
        status = 'to_do'
    return {
        'saved': saved,
        'left': left,
        'percent': round(saved / target * 100, 1) if target else None,
        'monthly': monthly,
        'this_month': this_month,
        'this_month_left': round(max(0.0, (monthly or 0) - this_month), 2),
        'months_left': months,
        'status': status,
    }


def _entries(db, goal_id: int) -> List[Dict[str, Any]]:
    with db.db_connection(commit=False) as conn:
        return [dict(r) for r in conn.execute(
            "SELECT * FROM envelope_transactions WHERE envelope_id = ?", (goal_id,)).fetchall()]


def with_plans(db, goals: List[Dict[str, Any]], today: Optional[date] = None) -> List[Dict[str, Any]]:
    """Goals as the API returns them: each with its `plan`."""
    return [{**goal, 'plan': plan(goal, _entries(db, goal['id']), today),
             # Where its money is kept, per account (2.43.1).
             'by_account': db.goal_by_account(goal['id'])} for goal in goals]


def _money(amount: float, currency: str) -> str:
    return f"{amount:,.2f} {currency}"


def _notify_once(db, key: str, title: str, message: str) -> Optional[int]:
    """An alert under the bell (and on Signal), once per key."""
    with db.db_connection(commit=True) as conn:
        if conn.execute("SELECT 1 FROM notifications WHERE kind = ? AND period_key = ?",
                        (KIND, key)).fetchone():
            return None
        cursor = conn.execute("""
            INSERT INTO notifications (kind, budget_id, period_key, level, title, message, link)
            VALUES (?, NULL, ?, 0, ?, ?, '/envelopes')
        """, (KIND, key, title, message))
        return cursor.lastrowid


def check(db, today: Optional[date] = None) -> Dict[str, int]:
    """Automatic put-asides, reminders and "goal reached" that are due."""
    today = today or date.today()
    month = today.isoformat()[:7]
    done = {'put_aside': 0, 'reminders': 0, 'reached': 0}
    for goal in db.get_envelopes():
        entries = _entries(db, goal['id'])
        state = plan(goal, entries, today)
        currency = goal.get('currency') or 'EUR'
        if state['status'] == 'reached':
            if _notify_once(db, f"reached-{goal['id']}", f"{goal['name']}: goal reached",
                            f"{_money(state['saved'], currency)} saved of "
                            f"{_money(goal['target_amount'], currency)}. Well done!"):
                done['reached'] += 1
            continue
        if today.day < (goal.get('day') or 1) or not state['monthly']:
            continue
        if goal.get('auto_put_aside') and goal.get('account_id'):
            already = any(e.get('kind') == 'auto' and (e.get('transaction_date') or '')[:7] == month
                          for e in entries)
            amount = round(min(state['monthly'], state['left']), 2)
            if not already and amount > 0:
                db.add_envelope_transaction({
                    'envelope_id': goal['id'], 'amount': amount, 'account_id': goal['account_id'],
                    'transaction_date': today.isoformat(), 'description': 'Monthly put-aside',
                    'kind': 'auto'})
                done['put_aside'] += 1
                _notify_once(db, f"auto-{goal['id']}-{month}", f"{goal['name']}: money put aside",
                             f"{_money(amount, currency)} put aside for this month, as planned.")
            continue
        if goal.get('reminder') and state['status'] == 'to_do':
            if _notify_once(db, f"remind-{goal['id']}-{month}",
                            f"{goal['name']}: {_money(state['this_month_left'], currency)} to put aside",
                            f"To stay on track, put {_money(state['monthly'], currency)} aside "
                            f"this month; {_money(state['this_month'], currency)} is in so far."):
                done['reminders'] += 1
    return done
