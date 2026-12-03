"""Reports › Review (2.39.0): a month or a year on one page, for the
household's monthly and yearly reviews.

Every figure comes from the same rules as the other Reports tabs, so the two
always agree:

- income, spending and savings as on Overview (`/income-vs-expenses`) and
  Money Flow (`/year-by-year`): every line of the period, by the kind of its
  category (utils.income_and_expense), converted at the line's own date;
- net worth at a date as Net Worth History (`get_net_worth_at`);
- investments as Reports › Investments (`portfolio.investment_report`);
- budgets as the Budgets page (`get_budget_vs_actual`), month by month;
- regular bills as "Bills coming up" (`SpendingPredictor`).

A period still in progress is compared with the same dates of the other
period (1 January to 3 December against 1 January to 3 December), never with
a whole one.
"""
import calendar
from datetime import date, timedelta
from statistics import median
from typing import Any, Dict, List, Optional, Tuple

import pandas as pd
from dateutil.relativedelta import relativedelta

import portfolio
from predictions import SpendingPredictor
from utils import income_and_expense

#: Lines shown in "Biggest expenses" and at most in "Unusual purchases".
BIGGEST = 5
UNUSUAL = 10
#: Categories shown going up and going down.
CHANGES = 5
#: An unusual purchase is bigger than this share of the past year's purchases…
UNUSUAL_QUANTILE = 0.9
#: …counted over this many purchases at least, or the threshold means nothing…
UNUSUAL_MIN_LINES = 20
#: …and at least this many times the usual purchase of its category (the
#: median), over this many lines at least, else of all purchases.
UNUSUAL_TIMES = 3
UNUSUAL_CATEGORY_LINES = 5
#: Months before a month that make "the usual month".
USUAL_MONTHS = 12


def _iso(day: date) -> str:
    return day.isoformat()


def _shift(day: date, months: int) -> date:
    """The same day `months` later (or earlier), the 31st becoming the last day."""
    return day + relativedelta(months=months)


def periods(year: int, month: Optional[int], today: date) -> Dict[str, Any]:
    """The period reviewed and what it is compared with.

    A month is compared with the month before and with the same month last
    year; a year with the year before. A period still running stops today, and
    so do the ones it is compared with, at the same dates.
    """
    if month:
        start = date(year, month, 1)
        end = date(year, month, calendar.monthrange(year, month)[1])
    else:
        start, end = date(year, 1, 1), date(year, 12, 31)
    if start > today:
        raise ValueError("This period has not started yet")
    partial = end > today
    if partial:
        end = today

    def moved(months: int) -> Tuple[date, date]:
        other_start = _shift(start, months)
        # The same number of days in, never past the other month's end.
        other_end = min(other_start + (end - start),
                        _shift(start, months + (1 if month else 12)) - timedelta(days=1))
        return other_start, other_end

    comparisons = []
    if month:
        prev_start, prev_end = moved(-1)
        comparisons.append({'key': 'previous', 'label': prev_start.strftime('%B %Y'),
                            'start_date': _iso(prev_start), 'end_date': _iso(prev_end)})
    ly_start, ly_end = moved(-12)
    comparisons.append({'key': 'last_year',
                        'label': ly_start.strftime('%B %Y') if month else str(ly_start.year),
                        'start_date': _iso(ly_start), 'end_date': _iso(ly_end)})
    return {
        'kind': 'month' if month else 'year',
        'label': start.strftime('%B %Y') if month else str(year),
        'start_date': _iso(start),
        'end_date': _iso(end),
        'partial': partial,
        'comparisons': comparisons,
    }


class _Lines:
    """The period's lines and their totals, in the display currency."""

    def __init__(self, db, start: str, end: str, owner_id: Optional[int], rates, currency: str):
        filters: Dict[str, Any] = {'start_date': start, 'end_date': end}
        if owner_id:
            filters['owner_id'] = owner_id
        self.rows = db.get_transactions(filters)
        self.income = self.expenses = 0.0
        # Lines of income or spending. A period without any was not tracked:
        # investment purchases entered for an earlier year are neither, and
        # must not make that year look like one with nothing spent (2.39.1).
        self.tracked = 0
        # Category name -> {'id', 'amount'}: spending by category, refunds deducted.
        self.by_category: Dict[str, Dict[str, Any]] = {}
        for t in self.rows:
            inc, exp = income_and_expense(t.get('category'), t['amount'])
            if not (inc or exp):
                continue
            self.tracked += 1
            on = t.get('transaction_date')
            source = t.get('account_currency') or 'EUR'
            t['_value'] = rates.convert(t['amount'], source, currency, on)
            self.income += rates.convert(inc, source, currency, on)
            spent = rates.convert(exp, source, currency, on)
            self.expenses += spent
            if t.get('category') == 'expense':
                name = t.get('type_name') or 'Uncategorized'
                entry = self.by_category.setdefault(name, {'id': t.get('type_id'), 'amount': 0.0})
                entry['amount'] += spent

    def totals(self) -> Dict[str, Any]:
        savings = self.income - self.expenses
        return {
            # No income or spending line: not tracked, nothing to compare with.
            'lines': self.tracked,
            'income': round(self.income, 2),
            'expenses': round(self.expenses, 2),
            'savings': round(savings, 2),
            'savings_rate': round(savings / self.income * 100, 1) if self.income > 0.005 else None,
        }

    def expense_lines(self) -> List[Dict[str, Any]]:
        """Money that went out on an expense category, biggest first (a refund
        is not one)."""
        lines = [t for t in self.rows if t.get('category') == 'expense' and t['amount'] < 0]
        return sorted(lines, key=lambda t: t['_value'])


def _line(t: Dict[str, Any]) -> Dict[str, Any]:
    return {
        'id': t['id'],
        'date': t['transaction_date'],
        'recipient': (t.get('destinataire') or '').strip(),
        'description': t.get('description') or '',
        'category': t.get('type_name'),
        'subcategory': t.get('subtype_name'),
        'account': t.get('account_name'),
        'owner': t.get('owner_name'),
        'amount': round(-t['_value'], 2),
    }


def _changes(current: Dict[str, Dict[str, Any]],
             usual: Dict[str, float]) -> Dict[str, List[Dict[str, Any]]]:
    """Categories whose spending went up or down most, in money."""
    rows = []
    for name in set(current) | set(usual):
        now = current.get(name, {}).get('amount', 0.0)
        before = usual.get(name, 0.0)
        difference = now - before
        if abs(difference) < 0.5:
            continue
        rows.append({
            'category': name,
            'type_id': current.get(name, {}).get('id'),
            'now': round(now, 2),
            'before': round(before, 2),
            'difference': round(difference, 2),
            'difference_percent': round(difference / before * 100, 1) if before > 0.005 else None,
        })
    up = sorted((r for r in rows if r['difference'] > 0), key=lambda r: -r['difference'])
    down = sorted((r for r in rows if r['difference'] < 0), key=lambda r: r['difference'])
    return {'up': up[:CHANGES], 'down': down[:CHANGES]}


def _usual_month(db, start: date, owner_id, rates, currency) -> Tuple[Dict[str, float], int]:
    """Spending by category in the usual month: the median of the months before
    `start` (up to 12, only tracked ones), so one holiday or yearly bill does
    not move it. Also returns how many months it is made of."""
    months = []
    for k in range(USUAL_MONTHS, 0, -1):
        month_start = _shift(start, -k)
        month_end = _shift(month_start, 1) - timedelta(days=1)
        months.append(_Lines(db, _iso(month_start), _iso(month_end), owner_id, rates, currency))
    # Months not tracked (before the app, or only investment purchases
    # entered for them) would count as months with nothing spent.
    months = [m for m in months if m.tracked]
    names = {name for m in months for name in m.by_category}
    usual = {name: float(median(m.by_category.get(name, {}).get('amount', 0.0) for m in months))
             for name in names}
    return usual, len(months)


def _bills(db, start: date, end: date) -> set:
    """(recipient, category) of the bills recognised during the period."""
    history = db.get_transactions_for_prediction(months=0, confirmed_only=True)
    predictor = SpendingPredictor(transactions=history, today=end)
    return predictor.bills_during(pd.Period(start, freq='M'), pd.Period(end, freq='M'))


def _unusual(db, lines: _Lines, start: date, end: date, owner_id, rates, currency) -> Dict[str, Any]:
    """Purchases that stand out: not a regular bill, bigger than 9 in 10 of
    the purchases of the year up to the period's end, and at least 3 times the
    usual purchase of their category. Bills are left out of the year too: the
    rent would otherwise set the bar. Without the category rule, the top tenth
    of a year of similar purchases would always be "unusual"."""
    year_start = _shift(end, -12) + timedelta(days=1)
    bills = _bills(db, min(start, year_start), end)

    def purchases(rows: _Lines) -> List[Dict[str, Any]]:
        return [t for t in rows.expense_lines() if not t.get('origin')
                and ((t.get('destinataire') or '').strip() or '(unspecified)',
                     t.get('type_name') or 'Other') not in bills]

    year = purchases(_Lines(db, _iso(year_start), _iso(end), owner_id, rates, currency))
    amounts = [-t['_value'] for t in year]
    if len(amounts) < UNUSUAL_MIN_LINES:
        return {'threshold': None, 'lines': [], 'enough_history': False, 'more': 0}
    threshold = float(pd.Series(amounts).quantile(UNUSUAL_QUANTILE))
    overall = float(median(amounts))
    by_category: Dict[str, List[float]] = {}
    for t in year:
        by_category.setdefault(t.get('type_name') or 'Other', []).append(-t['_value'])

    def usual(name: str) -> float:
        values = by_category.get(name, [])
        return float(median(values)) if len(values) >= UNUSUAL_CATEGORY_LINES else overall

    found = [_line(t) for t in purchases(lines)
             if -t['_value'] > threshold
             and -t['_value'] >= UNUSUAL_TIMES * usual(t.get('type_name') or 'Other')]
    return {'threshold': round(threshold, 2), 'lines': found[:UNUSUAL], 'enough_history': True,
            'more': max(0, len(found) - UNUSUAL)}


def _budgets(db, period: Dict[str, Any], owner_id: Optional[int], today: date) -> Dict[str, Any]:
    """How the budgets went: each month's result, or for a year, how many of
    its finished months each budget was kept."""
    start = date.fromisoformat(period['start_date'])
    end = date.fromisoformat(period['end_date'])

    def mine(row: Dict[str, Any]) -> bool:
        # One person's review: their own budgets and the household's.
        return not owner_id or row.get('owner_id') in (None, owner_id)

    if period['kind'] == 'month':
        rows = [r for r in db.get_budget_vs_actual(start.year, start.month)['categories'] if mine(r)]
        return {'kind': 'month', 'in_progress': period['partial'], 'budgets': [{
            'name': r['type_name'], 'owner': r.get('owner_name'), 'period': r['period'],
            'budget': r['budget'], 'spent': r['actual'], 'difference': r['difference'],
            'kept': r['difference'] >= 0,
        } for r in rows]}

    finished = [m for m in range(1, end.month + 1)
                if date(start.year, m, calendar.monthrange(start.year, m)[1]) < today]
    monthly: Dict[int, Dict[str, Any]] = {}
    yearly: Dict[int, Dict[str, Any]] = {}
    for m in range(1, end.month + 1):
        for r in db.get_budget_vs_actual(start.year, m)['categories']:
            if not mine(r):
                continue
            if r['period'] == 'yearly':
                # The last month holds the year so far.
                yearly[r['budget_id']] = {
                    'name': r['type_name'], 'owner': r.get('owner_name'), 'period': 'yearly',
                    'budget': r['budget'], 'spent': r['actual'], 'difference': r['difference'],
                    'kept': r['difference'] >= 0}
                continue
            if m not in finished:
                continue
            entry = monthly.setdefault(r['budget_id'], {
                'name': r['type_name'], 'owner': r.get('owner_name'), 'period': 'monthly',
                'months': 0, 'months_kept': 0, 'months_over': [], 'budget': 0.0, 'spent': 0.0})
            entry['months'] += 1
            entry['budget'] += r['budget']
            entry['spent'] += r['actual']
            if r['difference'] >= 0:
                entry['months_kept'] += 1
            else:
                entry['months_over'].append(calendar.month_name[m])
    for entry in monthly.values():
        entry['budget'] = round(entry['budget'], 2)
        entry['spent'] = round(entry['spent'], 2)
        entry['difference'] = round(entry['budget'] - entry['spent'], 2)
    return {'kind': 'year', 'finished_months': len(finished),
            'budgets': sorted(monthly.values(), key=lambda b: (b['months_kept'] - b['months'], b['name']))
            + list(yearly.values())}


def _loans(db, start: str, end: str, owner_id, rates, currency) -> List[Dict[str, Any]]:
    """Per loan: capital and interest paid in the period, and what is owed today."""
    loans = []
    for debt in db.debts_of_owner(owner_id, include_inactive=True):
        source = debt.get('currency') or 'EUR'
        paid = [p for p in db.get_debt_payments(debt['id']) if start <= p['payment_date'] <= end]
        capital = sum(rates.convert(p['principal_paid'] or 0, source, currency, p['payment_date'])
                      for p in paid)
        interest = sum(rates.convert(p['interest_paid'] or 0, source, currency, p['payment_date'])
                       for p in paid)
        if not paid and not debt.get('is_active'):
            continue
        loans.append({
            'name': debt['name'],
            'payments': len(paid),
            'capital_repaid': round(capital, 2),
            'interest_paid': round(interest, 2),
            'owed_today': round(rates.convert(debt.get('current_balance') or 0, source, currency), 2),
        })
    return loans


def _savings_goals(db, start: str, end: str) -> List[Dict[str, Any]]:
    """Per savings goal: put in during the period, where it stands, its target."""
    with db.db_connection(commit=False) as conn:
        put_in = {row['envelope_id']: row['total'] for row in conn.execute("""
            SELECT envelope_id, SUM(amount) AS total FROM envelope_transactions
             WHERE transaction_date >= ? AND transaction_date <= ?
             GROUP BY envelope_id""", (start, end))}
    goals = []
    for envelope in db.get_envelopes(include_inactive=True):
        added = put_in.get(envelope['id'], 0.0) or 0.0
        if not envelope.get('is_active') and not added:
            continue
        target = envelope.get('target_amount') or 0.0
        saved = envelope.get('current_amount') or 0.0
        goals.append({
            'name': envelope['name'],
            'put_in': round(added, 2),
            'saved': round(saved, 2),
            'target': round(target, 2),
            'percent': round(saved / target * 100, 1) if target > 0 else None,
            'deadline': envelope.get('deadline'),
        })
    return goals


def _investments(db, start: str, end: str, owner_id) -> Optional[Dict[str, Any]]:
    summary = portfolio.investment_report(db, start, end, owner_id)['summary']
    if not any(abs(summary.get(k) or 0) > 0.005
               for k in ('start_value', 'end_value', 'net_contributed', 'dividends')):
        return None
    return {k: summary.get(k) for k in (
        'start_value', 'end_value', 'net_contributed', 'market_gain', 'dividends',
        'realised_gains', 'yearly_return_pct', 'period_return_pct')}


def review(db, year: int, month: Optional[int], owner_id: Optional[int] = None,
           today: Optional[date] = None) -> Dict[str, Any]:
    today = today or date.today()
    currency = db.get_preference('display_currency', 'EUR')
    rates = db.get_rate_book()
    period = periods(year, month, today)
    start = date.fromisoformat(period['start_date'])
    end = date.fromisoformat(period['end_date'])

    lines = _Lines(db, period['start_date'], period['end_date'], owner_id, rates, currency)
    compared = {c['key']: {**c, **_Lines(db, c['start_date'], c['end_date'], owner_id,
                                         rates, currency).totals()}
                for c in period['comparisons']}

    if month:
        usual, usual_months = _usual_month(db, start, owner_id, rates, currency)
        found = _changes(lines.by_category, usual) if usual_months >= 2 else {'up': [], 'down': []}
        changes = {**found, 'against': 'usual_month', 'months': usual_months}
    else:
        last_year = compared['last_year']
        before = _Lines(db, last_year['start_date'], last_year['end_date'], owner_id, rates, currency)
        found = (_changes(lines.by_category, {k: v['amount'] for k, v in before.by_category.items()})
                 if before.tracked else {'up': [], 'down': []})
        changes = {**found, 'against': 'last_year', 'months': None}

    start_worth = db.get_net_worth_at(_iso(start - timedelta(days=1)), owner_id=owner_id)
    end_worth = db.get_net_worth_at(period['end_date'], owner_id=owner_id)

    return {
        'currency': currency,
        # The year pickers offer the years from the first line on.
        'first_year': db.get_first_transaction_year() or year,
        'period': period,
        'owner_id': owner_id,
        'totals': lines.totals(),
        'compared': compared,
        'changes': changes,
        'biggest': [_line(t) for t in lines.expense_lines()[:BIGGEST]],
        'unusual': _unusual(db, lines, start, end, owner_id, rates, currency),
        'budgets': _budgets(db, period, owner_id, today),
        'net_worth': {
            'start': round(start_worth['net_worth'], 2),
            'end': round(end_worth['net_worth'], 2),
            'change': round(end_worth['net_worth'] - start_worth['net_worth'], 2),
        },
        'investments': _investments(db, period['start_date'], period['end_date'], owner_id),
        'loans': _loans(db, period['start_date'], period['end_date'], owner_id, rates, currency),
        'savings_goals': _savings_goals(db, period['start_date'], period['end_date']),
    }
