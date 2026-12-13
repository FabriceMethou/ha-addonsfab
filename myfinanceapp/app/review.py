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
import savings_goals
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
        self.db = db
        self.start, self.end = start, end
        self.rows = db.get_transactions(filters)
        # Loan payments, both rows (2.42.1): the interest (spending) and the
        # part that pays the loan back (not spending). Shown under "Debt" in the
        # category views, like the Debt budget counts them (2.41.0).
        self.loan_paid = self.loan_interest = 0.0
        self.income = self.expenses = 0.0
        # Spending per day (ISO date), refunds deducted: the pace chart.
        self.daily: Dict[str, float] = {}
        # Lines of income or spending. A period without any was not tracked:
        # investment purchases entered for an earlier year are neither, and
        # must not make that year look like one with nothing spent (2.39.1).
        self.tracked = 0
        # Category name -> {'id', 'amount'}: spending by category, refunds deducted.
        self.by_category: Dict[str, Dict[str, Any]] = {}
        # Occasion key -> spending marked as such (holiday, friends & family):
        # counted in the spending above, shown apart from the usual (2.67.0).
        self.by_occasion: Dict[str, float] = {}
        for t in self.rows:
            if t.get('origin') == 'loan_payment' and t.get('type_name') != 'Debt':
                paid = rates.convert(-t['amount'], t.get('account_currency') or 'EUR', currency,
                                     t.get('transaction_date'))
                self.loan_paid += paid
                if t.get('category') == 'expense':
                    self.loan_interest += paid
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
            if exp:
                self.daily[on] = self.daily.get(on, 0.0) + spent
                if t.get('occasion'):
                    self.by_occasion[t['occasion']] = self.by_occasion.get(t['occasion'], 0.0) + spent
            if t.get('category') == 'expense':
                name = t.get('type_name') or 'Uncategorized'
                entry = self.by_category.setdefault(name, {'id': t.get('type_id'), 'amount': 0.0})
                entry['amount'] += spent

    def categories(self) -> Dict[str, Dict[str, Any]]:
        """Spending by category, with every loan payment under "Debt" (its
        interest moved there from Debt Interest): what Debt cost in the
        period, as the Debt budget sees it. Not spending: this adds up to
        money out plus what was paid back on loans."""
        out = {name: dict(entry) for name, entry in self.by_category.items()}
        if self.loan_paid < 0.005:
            return out
        if self.loan_interest and 'Debt Interest' in out:
            out['Debt Interest']['amount'] -= self.loan_interest
            if abs(out['Debt Interest']['amount']) < 0.005:
                del out['Debt Interest']
        if 'Debt' not in out:
            with self.db.db_connection(commit=False) as conn:
                row = conn.execute("SELECT id FROM transaction_types WHERE name = 'Debt' "
                                   "AND category = 'expense'").fetchone()
            out['Debt'] = {'id': row['id'] if row else None, 'amount': 0.0}
        out['Debt']['amount'] += self.loan_paid
        out['Debt']['with_loans'] = True
        return out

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


def _usual_month(db, start: date, owner_id, rates, currency) -> Tuple[Dict[str, float], List['_Lines']]:
    """Spending by category in the usual month: the median of the months before
    `start` (up to 12, only tracked ones), so one holiday or yearly bill does
    not move it. Also returns the months it is made of."""
    months = []
    for k in range(USUAL_MONTHS, 0, -1):
        month_start = _shift(start, -k)
        month_end = _shift(month_start, 1) - timedelta(days=1)
        months.append(_Lines(db, _iso(month_start), _iso(month_end), owner_id, rates, currency))
    # Months not tracked (before the app, or only investment purchases
    # entered for them) would count as months with nothing spent.
    months = [m for m in months if m.tracked]
    by_month = [m.categories() for m in months]
    names = {name for m in by_month for name in m}
    usual = {name: float(median(m.get(name, {}).get('amount', 0.0) for m in by_month))
             for name in names}
    return usual, months


def _bills(db, start: date, end: date) -> set:
    """(recipient, category) of the bills recognised during the period."""
    history = db.get_transactions_for_prediction(months=0, confirmed_only=True)
    predictor = SpendingPredictor(transactions=history, today=end, not_bills=db.get_not_bills())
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
    # Per monthly budget, January to December: kept, over, running (the month
    # is not over), none (the budget was not in place) or future.
    statuses: Dict[int, List[str]] = {}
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
            entry = monthly.setdefault(r['budget_id'], {
                'name': r['type_name'], 'owner': r.get('owner_name'), 'period': 'monthly',
                'months': 0, 'months_kept': 0, 'months_over': [], 'budget': 0.0, 'spent': 0.0})
            row = statuses.setdefault(r['budget_id'],
                                      ['none'] * end.month + ['future'] * (12 - end.month))
            if m not in finished:
                row[m - 1] = 'running'
                continue
            row[m - 1] = 'kept' if r['difference'] >= 0 else 'over'
            entry['months'] += 1
            entry['budget'] += r['budget']
            entry['spent'] += r['actual']
            if r['difference'] >= 0:
                entry['months_kept'] += 1
            else:
                entry['months_over'].append(calendar.month_name[m])
    for budget_id, entry in monthly.items():
        entry['by_month'] = statuses[budget_id]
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
        # An extra payment goes whole to the capital, in extra_payment.
        capital = sum(rates.convert((p['principal_paid'] or 0) + (p['extra_payment'] or 0),
                                    source, currency, p['payment_date'])
                      for p in paid)
        interest = sum(rates.convert(p['interest_paid'] or 0, source, currency, p['payment_date'])
                       for p in paid)
        if not paid and not debt.get('is_active'):
            continue
        # Deleted with money still on it: no longer owed, as in net worth.
        deleted = not debt.get('is_active') and (debt.get('current_balance') or 0) > 0.005
        loans.append({
            'name': debt['name'],
            'payments': len(paid),
            'capital_repaid': round(capital, 2),
            'interest_paid': round(interest, 2),
            'owed_today': None if deleted else round(
                rates.convert(debt.get('current_balance') or 0, source, currency), 2),
        })
    return loans


def _savings_goals(db, start: str, end: str, owner_id=None, rates=None,
                   currency: str = 'EUR') -> List[Dict[str, Any]]:
    """Per savings goal: put in during the period, where it stands, its target,
    in the display currency. One person's review shows their goals and the
    shared ones."""
    with db.db_connection(commit=False) as conn:
        put_in = {row['envelope_id']: row['total'] for row in conn.execute("""
            SELECT envelope_id, SUM(amount) AS total FROM envelope_transactions
             WHERE transaction_date >= ? AND transaction_date <= ?
               AND kind IN ('manual', 'auto') AND amount > 0
             GROUP BY envelope_id""", (start, end))}
    goals = []
    for envelope in db.get_envelopes(include_inactive=True):
        if owner_id and envelope.get('owner_id') not in (None, owner_id):
            continue
        source = envelope.get('currency') or currency

        def show(amount):
            amount = amount or 0.0
            return round(rates.convert(amount, source, currency) if rates else amount, 2)

        invest = envelope.get('kind') == 'invest'
        if invest:
            # A monthly investment (2.45.0): its account's buys in the period
            # (`end` is included), and what the account is worth today.
            next_day = (date.fromisoformat(end[:10]) + timedelta(days=1)).isoformat()
            added = savings_goals.invested_on(db, envelope.get('account_id'), start, next_day)
            saved = savings_goals.account_value(db, envelope.get('account_id'))
        else:
            added = put_in.get(envelope['id'], 0.0) or 0.0
            saved = envelope.get('current_amount') or 0.0
        if not envelope.get('is_active') and not added:
            continue
        target = 0.0 if invest else (envelope.get('target_amount') or 0.0)
        goals.append({
            'kind': 'invest' if invest else 'save',
            'name': envelope['name'],
            'put_in': show(added),
            'saved': show(saved),
            'target': show(target),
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


def _first_tracked(db, owner_id: Optional[int]) -> Optional[str]:
    """Date of the first income or spending line: tracking began then."""
    query = """SELECT MIN(t.transaction_date) FROM transactions t
                 JOIN transaction_types tt ON tt.id = t.type_id
                 JOIN accounts a ON a.id = t.account_id
                WHERE tt.category IN ('income', 'expense')"""
    params: List[Any] = []
    if owner_id:
        query += " AND COALESCE(t.owner_id, a.owner_id) = ?"
        params.append(owner_id)
    with db.db_connection(commit=False) as conn:
        return conn.execute(query, params).fetchone()[0]


def _months_of(period: Dict[str, Any]) -> List[Tuple[date, date]]:
    """The months the "Month by month" chart shows, each clipped to the period's
    end: the year's, or the 12 up to the month reviewed."""
    start = date.fromisoformat(period['start_date'])
    end = date.fromisoformat(period['end_date'])
    if period['kind'] == 'year':
        firsts = [date(start.year, m, 1) for m in range(1, end.month + 1)]
    else:
        firsts = [_shift(start, -k) for k in range(11, -1, -1)]
    return [(first, min(_shift(first, 1) - timedelta(days=1), end)) for first in firsts]


def _monthly(db, period: Dict[str, Any], owner_id, rates, currency) -> List[Dict[str, Any]]:
    """Money in, out and saved per month; for a year, also what was saved in
    the same month last year when it was tracked. Months not tracked are left
    out, except the one reviewed."""
    end = date.fromisoformat(period['end_date'])
    reviewed = period['start_date'][:7]
    points = []
    for first, last in _months_of(period):
        month = _Lines(db, _iso(first), _iso(last), owner_id, rates, currency)
        key = _iso(first)[:7]
        if not month.tracked and not (period['kind'] == 'month' and key == reviewed):
            continue
        point = {
            'month': key,
            'income': round(month.income, 2),
            'expenses': round(month.expenses, 2),
            'savings': round(month.income - month.expenses, 2),
            'partial': last < _shift(first, 1) - timedelta(days=1) and last == end,
            'reviewed': period['kind'] == 'month' and key == reviewed,
            'last_year_savings': None,
        }
        if period['kind'] == 'year':
            before = _Lines(db, _iso(_shift(first, -12)), _iso(_shift(last, -12)),
                            owner_id, rates, currency)
            if before.tracked:
                point['last_year_savings'] = round(before.income - before.expenses, 2)
        points.append(point)
    return points


def _by_category(lines: _Lines, reference: Optional[Dict[str, float]]) -> List[Dict[str, Any]]:
    """Spending per category in the period, biggest first, with the usual month
    (or last year) beside it when there is one."""
    rows = [{'category': name, 'type_id': entry['id'], 'amount': round(entry['amount'], 2),
             'compared': round(reference.get(name, 0.0), 2) if reference is not None else None,
             'with_loans': bool(entry.get('with_loans'))}
            for name, entry in lines.categories().items() if entry['amount'] > 0.005]
    return sorted(rows, key=lambda r: -r['amount'])


def _cumulative(daily: Dict[str, float], first: date, days: int) -> List[float]:
    """Spending added up day by day, from `first`, over `days` days."""
    total, out = 0.0, []
    for d in range(days):
        total += daily.get(_iso(first + timedelta(days=d)), 0.0)
        out.append(total)
    return out


def _month_pace(lines: _Lines, start: date, end: date, usual: List[_Lines]) -> Dict[str, Any]:
    """Spending added up through the month, day by day, against the pace of a
    usual month: on each day, the median of what the earlier months had spent
    by then."""
    days = calendar.monthrange(start.year, start.month)[1]
    spent = _cumulative(lines.daily, start, (end - start).days + 1)
    earlier = []
    for month in usual:
        first = date.fromisoformat(month.start)
        length = calendar.monthrange(first.year, first.month)[1]
        running = _cumulative(month.daily, first, length)
        # A shorter month has spent its total by the 29th, 30th or 31st.
        earlier.append(running + [running[-1]] * (days - length))
    return {'kind': 'day', 'points': [{
        'at': day + 1,
        'spent': round(spent[day], 2) if day < len(spent) else None,
        'compared': round(float(median(m[day] for m in earlier)), 2) if earlier else None,
    } for day in range(days)]}


def _year_pace(lines: _Lines, end: date, before: Optional[_Lines]) -> Dict[str, Any]:
    """Spending added up through the year, month by month, against last year
    (up to the same dates) when it was tracked."""
    def by_month(daily: Dict[str, float]) -> List[float]:
        totals = [0.0] * 12
        for day, amount in daily.items():
            totals[int(day[5:7]) - 1] += amount
        running, out = 0.0, []
        for amount in totals:
            running += amount
            out.append(running)
        return out

    spent = by_month(lines.daily)
    last = by_month(before.daily) if before else None
    return {'kind': 'month', 'points': [{
        'at': m + 1,
        'spent': round(spent[m], 2) if m < end.month else None,
        'compared': round(last[m], 2) if last and m < end.month else None,
    } for m in range(12)]}


def _net_worth_series(db, period: Dict[str, Any], owner_id) -> List[Dict[str, Any]]:
    """Net worth at each month's end: through the year from the day before it
    starts, or over the 12 months up to the one reviewed. Nothing before
    tracking began."""
    start = date.fromisoformat(period['start_date'])
    end = date.fromisoformat(period['end_date'])
    dates = [first - timedelta(days=1) for first, _ in _months_of(period)[:1]] if period['kind'] == 'year' else []
    dates += [last for _, last in _months_of(period)]
    began = _first_tracked(db, owner_id)
    if began:
        floor = date.fromisoformat(began[:8] + '01') - timedelta(days=1)
        dates = [d for d in dates if d >= floor]
    return [{'date': _iso(d), 'net_worth': round(db.get_net_worth_at(_iso(d), owner_id=owner_id)['net_worth'], 2)}
            for d in dates if d <= end]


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
        usual, usual_lines = _usual_month(db, start, owner_id, rates, currency)
        usual_months = len(usual_lines)
        found = _changes(lines.categories(), usual) if usual_months >= 2 else {'up': [], 'down': []}
        changes = {**found, 'against': 'usual_month', 'months': usual_months}
        reference = usual if usual_months >= 2 else None
        debt_with_loans = lines.loan_paid > 0.005 or any(m.loan_paid > 0.005 for m in usual_lines)
        pace = _month_pace(lines, start, end, usual_lines if usual_months >= 2 else [])
    else:
        last_year = compared['last_year']
        before = _Lines(db, last_year['start_date'], last_year['end_date'], owner_id, rates, currency)
        last = {k: v['amount'] for k, v in before.categories().items()}
        found = _changes(lines.categories(), last) if before.tracked else {'up': [], 'down': []}
        changes = {**found, 'against': 'last_year', 'months': None}
        reference = last if before.tracked else None
        debt_with_loans = lines.loan_paid > 0.005 or before.loan_paid > 0.005
        pace = _year_pace(lines, end, before if before.tracked else None)

    loans = _loans(db, period['start_date'], period['end_date'], owner_id, rates, currency)
    loan_repaid = round(sum(loan['capital_repaid'] for loan in loans), 2)
    invested = round(portfolio.investment_activity(
        db, period['start_date'], period['end_date'], owner_id)['net_invested'], 2)
    saved = lines.income - lines.expenses
    start_worth = db.get_net_worth_at(_iso(start - timedelta(days=1)), owner_id=owner_id)
    end_worth = db.get_net_worth_at(period['end_date'], owner_id=owner_id)

    return {
        'currency': currency,
        # The year pickers offer the years from the first line on.
        'first_year': db.get_first_transaction_year() or year,
        'period': period,
        'owner_id': owner_id,
        'totals': lines.totals(),
        # Of the spending, what went on holidays or on friends & family; the
        # rest is the usual spending.
        'exceptional': {
            'total': round(sum(lines.by_occasion.values()), 2),
            'by_occasion': {k: round(v, 2) for k, v in lines.by_occasion.items()},
            'usual': round(lines.expenses - sum(lines.by_occasion.values()), 2),
        },
        'compared': compared,
        'changes': changes,
        # Charts (2.40.0)
        'monthly': _monthly(db, period, owner_id, rates, currency),
        'by_category': _by_category(lines, reference),
        'pace': pace,
        'biggest': [_line(t) for t in lines.expense_lines()[:BIGGEST]],
        'unusual': _unusual(db, lines, start, end, owner_id, rates, currency),
        'budgets': _budgets(db, period, owner_id, today),
        'net_worth': {
            'start': round(start_worth['net_worth'], 2),
            'end': round(end_worth['net_worth'], 2),
            'change': round(end_worth['net_worth'] - start_worth['net_worth'], 2),
            'series': _net_worth_series(db, period, owner_id),
        },
        'investments': _investments(db, period['start_date'], period['end_date'], owner_id),
        'loans': loans,
        # Money that left the accounts to pay loans back: not spending (what
        # the loan paid for was, when it was bought), shown beside Money out.
        'loan_repaid': loan_repaid,
        # What came in became (2.42.1): spent, invested, paid back on loans,
        # or kept in cash (negative: taken from cash). As Monthly Summary
        # and Money Flow split it.
        'where_money_went': {
            'spent': round(lines.expenses, 2),
            'invested': invested,
            'loan_repaid': loan_repaid,
            'kept': round(saved - invested - loan_repaid, 2),
        },
        # "Debt" in the category views counts loan payments, both rows.
        'debt_with_loans': debt_with_loans,
        'savings_goals': _savings_goals(db, period['start_date'], period['end_date'],
                                        owner_id, rates, currency),
    }
