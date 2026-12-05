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

Two kinds (2.45.0): 'save' (above) and 'invest', a monthly investment: it
follows the buys on one investment account (`account_id`) against its monthly
amount, with no entries of its own and nothing to reach. A 'save' goal with a
target of 0 has no target: it keeps going at its monthly amount.

`projection()`: what the goals that keep going (monthly investments and goals
with no target) could be worth year by year, at each goal's expected yearly
growth (`expected_return`, %), compounded monthly, the monthly amount added at
the end of each month. In today's money, not adjusted for rising prices.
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


def _month_bounds(today: date):
    """This month: its first day, and the first of the next (excluded)."""
    start = today.replace(day=1)
    end = date(today.year + (today.month == 12), today.month % 12 + 1, 1)
    return start.isoformat(), end.isoformat()


def invested_on(db, account_id: Optional[int], start: str, end: str,
                rates=None) -> float:
    """What went into an investment account from `start` to before `end`, in
    its currency: its buys (fees and tax included), or, for an account with no
    holdings (gold), the transfers into it from outside investments: the same
    money as Monthly Invested (portfolio.investment_activity)."""
    if not account_id:
        return 0.0
    rates = rates or db.get_rate_book()
    with db.db_connection(commit=False) as conn:
        account = conn.execute("SELECT currency FROM accounts WHERE id = ?",
                               (account_id,)).fetchone()
        if not account:
            return 0.0
        currency = account['currency']
        total = 0.0
        for row in conn.execute("""
                SELECT it.total_amount, it.fees, it.tax, it.currency, it.transaction_date
                  FROM investment_transactions it
                  JOIN investment_holdings h ON h.id = it.holding_id
                 WHERE h.account_id = ? AND it.transaction_type = 'buy'
                   AND it.transaction_date >= ? AND it.transaction_date < ?""",
                                (account_id, start, end)):
            amount = (row['total_amount'] or 0) + (row['fees'] or 0) + (row['tax'] or 0)
            total += rates.convert(amount, row['currency'], currency, row['transaction_date'])
        for row in conn.execute("""
                SELECT t.amount, t.transaction_date, a.currency
                  FROM transactions t
                  JOIN accounts a ON a.id = t.account_id
                  JOIN transaction_types tt ON tt.id = t.type_id
                 WHERE t.transfer_account_id = ? AND t.amount < 0
                   AND tt.category = 'transfer'
                   AND a.account_type != 'investment'
                   AND NOT EXISTS (SELECT 1 FROM investment_holdings h WHERE h.account_id = ?)
                   AND t.transaction_date >= ? AND t.transaction_date < ?""",
                                (account_id, account_id, start, end)):
            total += rates.convert(abs(row['amount']), row['currency'], currency,
                                   row['transaction_date'])
    return round(total, 2)


def account_value(db, account_id: Optional[int]) -> float:
    """What an account is worth today (an investment account: its holdings,
    statement values included, as everywhere)."""
    account = db.get_account(account_id) if account_id else None
    return round((account or {}).get('balance') or 0.0, 2)


def invest_plan(goal: Dict[str, Any], invested_this_month: float, value: float,
                invested_total: float) -> Dict[str, Any]:
    """A monthly investment: what went in this month against its amount."""
    monthly = round(goal.get('monthly_amount') or 0, 2)
    this_month = round(invested_this_month, 2)
    if not goal.get('account_id'):
        status = 'no_plan'
    elif this_month >= monthly - 0.005:
        status = 'done'
    else:
        status = 'to_do'
    return {
        'saved': value,
        'value': value,
        'invested_total': round(invested_total, 2),
        'left': 0.0,
        'percent': None,
        'monthly': monthly,
        'this_month': this_month,
        'this_month_left': round(max(0.0, monthly - this_month), 2),
        'months_left': None,
        'status': status,
    }


def plan(goal: Dict[str, Any], entries: List[Dict[str, Any]], today: Optional[date] = None) -> Dict[str, Any]:
    """Where a savings goal stands and what this month asks of it."""
    today = today or date.today()
    saved = round(sum(e['amount'] for e in entries), 2)
    target = round(goal.get('target_amount') or 0, 2)
    left = round(max(0.0, target - saved), 2)
    month = today.isoformat()[:7]
    # Money put in this month: deposits, not a starting amount or spending.
    this_month = round(sum(e['amount'] for e in entries
                           if (e.get('transaction_date') or '')[:7] == month
                           and e['amount'] > 0 and e.get('kind') in ('manual', 'auto')), 2)
    # A goal with no target keeps going: a date changes nothing.
    months = _months_left(today, goal.get('deadline')) if target else None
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


def goal_plan(db, goal: Dict[str, Any], today: Optional[date] = None, rates=None,
              entries: Optional[List[Dict[str, Any]]] = None) -> Dict[str, Any]:
    """The plan of a goal of either kind."""
    today = today or date.today()
    if goal.get('kind') == 'invest':
        start, end = _month_bounds(today)
        since = (goal.get('created_at') or start)[:10]
        rates = rates or db.get_rate_book()
        state = invest_plan(
            goal,
            invested_on(db, goal.get('account_id'), start, end, rates),
            account_value(db, goal.get('account_id')),
            invested_on(db, goal.get('account_id'), since, end, rates))
        # Whether money goes in by buys (holdings) or by transfers (gold):
        # the page's "Add a purchase" opens the matching window.
        with db.db_connection(commit=False) as conn:
            state['has_holdings'] = bool(conn.execute(
                "SELECT 1 FROM investment_holdings WHERE account_id = ? LIMIT 1",
                (goal.get('account_id') or 0,)).fetchone())
        return state
    return plan(goal, entries if entries is not None else _entries(db, goal['id']), today)


def with_plans(db, goals: List[Dict[str, Any]], today: Optional[date] = None) -> List[Dict[str, Any]]:
    """Goals as the API returns them: each with its `plan`."""
    rates = db.get_rate_book()
    return [{**goal, 'plan': goal_plan(db, goal, today, rates),
             # Where its money is kept, per account (2.43.1); none for a
             # monthly investment, whose money is in its account's holdings.
             'by_account': [] if goal.get('kind') == 'invest' else db.goal_by_account(goal['id'])}
            for goal in goals]


def _grow(start: float, monthly: float, yearly_pct: float, years: int) -> List[Dict[str, float]]:
    """Year by year: what is put in, and what it could be worth."""
    rate = (1 + yearly_pct / 100) ** (1 / 12) - 1
    value, put_in = start, start
    points = [{'year': 0, 'value': round(value, 2), 'put_in': round(put_in, 2)}]
    for year in range(1, years + 1):
        for _ in range(12):
            value = value * (1 + rate) + monthly
            put_in += monthly
        points.append({'year': year, 'value': round(value, 2), 'put_in': round(put_in, 2)})
    return points


def projection(db, years: int = 20, today: Optional[date] = None) -> Dict[str, Any]:
    """What the goals that keep going could be worth in `years` years: each
    in its currency, the total in the display currency at today's rates."""
    today = today or date.today()
    currency = db.get_preference('display_currency', 'EUR')
    rates = db.get_rate_book()
    goals, left_out = [], []
    for goal in db.get_envelopes():
        keeps_going = goal.get('kind') == 'invest' or not (goal.get('target_amount') or 0)
        if not keeps_going:
            left_out.append(goal['name'])
            continue
        monthly = goal.get('monthly_amount') or 0
        if goal.get('kind') == 'invest':
            start = account_value(db, goal.get('account_id'))
        else:
            start = round(goal.get('current_amount') or 0, 2)
        if monthly <= 0 and start <= 0:
            continue
        growth = goal.get('expected_return') or 0.0
        goals.append({
            'id': goal['id'], 'name': goal['name'], 'kind': goal.get('kind') or 'save',
            'currency': goal.get('currency') or currency, 'color': goal.get('color'),
            'start': start, 'monthly': round(monthly, 2), 'expected_return': growth,
            'points': _grow(start, monthly, growth, years),
        })
    total = [{'year': year,
              'value': round(sum(rates.convert(g['points'][year]['value'], g['currency'], currency)
                                 for g in goals), 2),
              'put_in': round(sum(rates.convert(g['points'][year]['put_in'], g['currency'], currency)
                                  for g in goals), 2)}
             for year in range(years + 1)]
    return {'years': years, 'currency': currency, 'goals': goals, 'total': total,
            # Goals with an amount to reach stop there: not projected.
            'left_out': left_out}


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
    rates = None
    for goal in db.get_envelopes():
        currency = goal.get('currency') or 'EUR'
        if goal.get('kind') == 'invest':
            # Only a reminder: the buys are what count.
            if not goal.get('reminder') or today.day < (goal.get('day') or 1):
                continue
            rates = rates or db.get_rate_book()
            state = goal_plan(db, goal, today, rates)
            if state['status'] == 'to_do' and _notify_once(
                    db, f"remind-{goal['id']}-{month}",
                    f"{goal['name']}: {_money(state['this_month_left'], currency)} to invest",
                    f"The plan is {_money(state['monthly'], currency)} a month; "
                    f"{_money(state['this_month'], currency)} is invested so far this month."):
                done['reminders'] += 1
            continue
        entries = _entries(db, goal['id'])
        state = plan(goal, entries, today)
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
            # Never beyond the target; a goal with none takes the month's amount.
            amount = round(min(state['monthly'], state['left']) if goal.get('target_amount')
                           else state['monthly'], 2)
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
