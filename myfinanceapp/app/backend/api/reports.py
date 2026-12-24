"""
Reports API endpoints
"""
import re
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from typing import Any, Dict, List, Optional
from datetime import date, datetime, timedelta
from dateutil.relativedelta import relativedelta
import sys, os
sys.path.append(os.path.dirname(os.path.dirname(os.path.dirname(__file__))))

from deps import lazy_db
from utils import income_and_expense, income_and_expense_totals
from api.auth import get_current_user, User
import portfolio
import review
from predictions import SpendingPredictor

router = APIRouter()

# Resolved centrally so every module reads and writes the same database.
# These used to recompute it from __file__ + DATABASE_PATH, which ignored
# DATA_DIR and could point auth at a different file from everything else.
from deps import DB_PATH
db = lazy_db   # built on first use; see backend/deps.py

UNCATEGORIZED = 'Uncategorized'
NO_SUBCATEGORY = 'Other'


def _resolve_period(months_back: int, start_date: Optional[str], end_date: Optional[str]):
    """Resolve a report period to (range_start, range_end) datetimes.

    An explicit start/end pair always wins — that is how the "Custom Range"
    option on the Reports page is expressed. Otherwise the range runs from the
    first day of the month `months_back` months ago up to now.
    """
    if start_date and end_date:
        return (datetime.strptime(start_date, '%Y-%m-%d'),
                datetime.strptime(end_date, '%Y-%m-%d'))

    range_end = datetime.now()
    return (range_end - relativedelta(months=months_back)).replace(day=1), range_end


def _month_windows(range_start: datetime, range_end: datetime):
    """Split a range into per-month windows clipped to the range.

    Returns (calendar_month_start, window_start, window_end) tuples so labels
    read as whole calendar months while queries stay inside the requested range
    — a custom range starting mid-month must not pull in the earlier days.
    """
    windows = []
    cursor = range_start.replace(day=1)
    while cursor <= range_end:
        month_end = cursor + relativedelta(months=1) - timedelta(days=1)
        windows.append((cursor, max(cursor, range_start), min(month_end, range_end)))
        cursor += relativedelta(months=1)
    return windows


def _accumulate_category(breakdown: Dict[str, Any], transaction: Dict[str, Any], amount: float) -> None:
    """Add an amount to a category -> subcategory breakdown map.

    Reports aggregate on the full category hierarchy: the main category
    (transaction_types.name) and the subcategory (transaction_subtypes.name).
    """
    category = transaction.get('type_name') or UNCATEGORIZED
    subcategory = transaction.get('subtype_name') or NO_SUBCATEGORY

    entry = breakdown.setdefault(category, {'total': 0, 'subcategories': {}})
    entry['total'] += amount
    if transaction.get('with_loans'):
        entry['with_loans'] = True
    entry['subcategories'][subcategory] = entry['subcategories'].get(subcategory, 0) + amount


def _debt_view(rows):
    """Rows as the category lists show them (2.75.1): a loan payment, interest,
    repayment and extra, is under "Debt", as in Trends, Review and the budget.
    `loan_capital` marks the part paid back, which no spending total counts.
    For lists only: totals are added up from the rows as they are."""
    debt_id = next((t['id'] for t in db.get_types() if t['name'] == 'Debt'), None)
    return [dict(t, type_name='Debt', type_id=debt_id, category='expense',
                 subtype_name=f"{t.get('subtype_name') or 'Loan'} (paid back)",
                 loan_capital=t.get('category') != 'expense', with_loans=True)
            if t.get('origin') == 'loan_payment' and t.get('type_name') != 'Debt' else t
            for t in rows]


def _loans_listed(rows, convert) -> float:
    """Capital in a category list, which its spending total leaves out."""
    return round(sum(convert(-t['amount'], t.get('account_currency') or 'EUR', t['transaction_date'])
                     for t in _debt_view(rows) if t.get('loan_capital')), 2)


def _format_breakdown(breakdown: Dict[str, Any], amount_key: str = 'total') -> List[Dict[str, Any]]:
    """Format a breakdown map as a list sorted by amount, with nested subcategories."""
    return sorted(
        [
            {
                "category": category,
                "with_loans": entry.get('with_loans', False),
                amount_key: entry['total'],
                "subcategories": sorted(
                    [
                        {"category": subcategory, amount_key: sub_amount}
                        for subcategory, sub_amount in entry['subcategories'].items()
                    ],
                    key=lambda sub: sub[amount_key],
                    reverse=True
                )
            }
            for category, entry in breakdown.items()
        ],
        key=lambda cat: cat[amount_key],
        reverse=True
    )




def _converter(display_currency: str):
    """Converts an amount from a currency into the display currency: at the
    rate of the date `on` (a transaction's), or today's rate when no date is
    given (a balance). The rates are read once, all dates included:
    convert_currency reads them for every amount, one connection each."""
    book = db.get_rate_book()
    return lambda amount, currency, on=None: book.convert(amount, currency, display_currency, on)


def _totals(transactions, display_currency):
    """Income and expenses of a list of transactions, in the display currency,
    by category and signed (see utils.income_and_expense)."""
    return income_and_expense_totals(transactions, _converter(display_currency))


def _where_money_went(start_date: Optional[str], end_date: Optional[str],
                      owner_id: Optional[int], display_currency: str) -> Dict[str, float]:
    """What came in, and where it went: spent, invested, repaid on loans, or kept.

    Kept is what stayed as cash, so it matches how much the accounts really moved.
    """
    filters: Dict[str, Any] = {}
    if start_date:
        filters['start_date'] = start_date
    if end_date:
        filters['end_date'] = end_date
    if owner_id:
        filters['owner_id'] = owner_id
    confirmed = [t for t in db.get_transactions(filters) if t.get('confirmed')]
    income, expenses = _totals(confirmed, display_currency)
    activity = portfolio.investment_activity(db, start_date, end_date, owner_id)
    savings = income - expenses
    return {
        "income": income,
        "expenses": expenses,
        "savings": savings,
        "invested": activity['total_invested'],
        "net_invested": activity['net_invested'],
        "loan_capital_repaid": activity['loan_capital_repaid'],
        "kept": round(savings - activity['net_invested'] - activity['loan_capital_repaid'], 2),
        "realised_gains": activity['realised_gains'],
        "dividends": activity['total_dividends'],
    }


@router.get("/investments")
def investments_report(
    start_date: str,
    end_date: str,
    owner_id: Optional[int] = None,
    account_id: Optional[int] = None,
    current_user: User = Depends(get_current_user)
):
    """What the portfolio did in a period: figures, holdings, value over time."""
    return portfolio.investment_report(db, start_date, end_date, owner_id, account_id)


@router.get("/investments/dividends-ahead")
def investments_dividends_ahead(owner_id: Optional[int] = None,
                                current_user: User = Depends(get_current_user)):
    """Dividends expected over the next 12 months, from the last 12."""
    return portfolio.dividends_ahead(db, owner_id)


@router.get("/investments/yearly-return")
def investments_yearly_return(owner_id: Optional[int] = None,
                              current_user: User = Depends(get_current_user)):
    """Money-weighted return since the first investment ("Growing 6.2% a year")."""
    return portfolio.yearly_return_since_start(db, owner_id)


@router.get("/review")
def review_report(
    year: int,
    month: Optional[int] = None,
    owner_id: Optional[int] = None,
    current_user: User = Depends(get_current_user)
):
    """Reports › Review: a month (or a whole year) on one page, compared with
    the month before and the same period last year (review.py)."""
    if month is not None and not 1 <= month <= 12:
        raise HTTPException(status_code=400, detail="month must be 1 to 12")
    try:
        return review.review(db, year, month, owner_id)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.get("/where-money-went")
def where_money_went(
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    owner_id: Optional[int] = None,
    current_user: User = Depends(get_current_user)
):
    """Income and its uses for a period, in the display currency."""
    display_currency = db.get_preference('display_currency', 'EUR')
    return {**_where_money_went(start_date, end_date, owner_id, display_currency),
            "start_date": start_date, "end_date": end_date, "currency": display_currency}


@router.get("/net-worth")
def net_worth(
    owner_id: Optional[int] = None,
    current_user: User = Depends(get_current_user)
):
    """Net worth today in the display currency.

    The same calculation as the change and the trend (get_net_worth_at), so the
    figure and its change can never disagree."""
    point = db.get_net_worth_at(date.today().isoformat(), owner_id=owner_id)
    return {
        "total_assets": point['assets'],
        "cash": point['cash'],
        "investments": point['investments'],
        "total_debts": point['debts'],
        "net_worth": point['net_worth'],
        "account_count": len(db.get_accounts(owner_id=owner_id)),
        "debt_count": len(db.debts_of_owner(owner_id)),
        "currency": db.get_preference('display_currency', 'EUR'),
        "owner_id": owner_id
    }

@router.get("/spending-by-category")
def spending_by_category(
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    owner_id: Optional[int] = None,
    current_user: User = Depends(get_current_user)
):
    """Get spending breakdown by category in user's preferred currency"""
    # Get user's preferred display currency
    display_currency = db.get_preference('display_currency', 'EUR')

    filters = {}
    if start_date:
        filters['start_date'] = start_date
    if end_date:
        filters['end_date'] = end_date
    if owner_id:
        filters['owner_id'] = owner_id
    transactions = db.get_transactions(filters=filters if filters else None)

    # Group by category and subcategory (exclude transfers)
    convert = _converter(display_currency)
    category_spending = {}
    for t in _debt_view(transactions):
        if t.get('category') == 'expense':  # refunds included: they lower their category
            # Convert transaction amount to display currency
            account_currency = t.get('account_currency', 'EUR')
            spent = income_and_expense('expense', t['amount'])[1]
            converted_amount = convert(spent, account_currency, t['transaction_date'])
            _accumulate_category(category_spending, t, converted_amount)

    return {
        "categories": _format_breakdown(category_spending),
        # Spending, as before: the list can be higher, by the loans paid back.
        "total": (sum(entry['total'] for entry in category_spending.values())
                  - _loans_listed(transactions, convert)),
        "loans_listed": _loans_listed(transactions, convert),
        "currency": display_currency,
        "owner_id": owner_id
    }

@router.get("/income-vs-expenses")
def income_vs_expenses(
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    owner_id: Optional[int] = None,
    current_user: User = Depends(get_current_user)
):
    """Get income vs expenses comparison in user's preferred currency"""
    # Get user's preferred display currency
    display_currency = db.get_preference('display_currency', 'EUR')

    filters = {}
    if start_date:
        filters['start_date'] = start_date
    if end_date:
        filters['end_date'] = end_date
    if owner_id:
        filters['owner_id'] = owner_id
    transactions = db.get_transactions(filters=filters if filters else None)

    # Convert all transactions to display currency
    # Exclude transfers from income/expense calculations
    income, expenses = _totals(transactions, display_currency)

    # Also group income by category and subcategory
    convert = _converter(display_currency)
    income_categories = {}
    for t in transactions:
        if t.get('category') == 'income':
            account_currency = t.get('account_currency', 'EUR')
            converted_amount = convert(t['amount'], account_currency, t['transaction_date'])
            _accumulate_category(income_categories, t, converted_amount)

    return {
        "income": income,
        "expenses": expenses,
        "net": income - expenses,
        "income_categories": _format_breakdown(income_categories),
        "start_date": start_date,
        "end_date": end_date,
        "currency": display_currency,
        "owner_id": owner_id
    }


@router.get("/spending-prediction")
def spending_prediction(
    months_ahead: int = 1,
    review_month: Optional[str] = None,
    current_user: User = Depends(get_current_user)
):
    """Predict spending for upcoming months.

    Bills (monthly, or quarterly/yearly in the month they fall due), variable
    spending per category, the measured accuracy of the method on recent
    months, and a projection for the month in progress. See predictions.py.

    `review_month` (YYYY-MM, a past month) adds how the forecast for that month
    compared with what was actually spent.
    """
    if review_month and not re.fullmatch(r"\d{4}-\d{2}", review_month):
        raise HTTPException(status_code=400, detail="review_month must be YYYY-MM")
    try:
        display_currency = db.get_preference('display_currency', 'EUR')
        exchange_rates = db.get_exchange_rates_map()

        # 36 months: a year of history behind each of the replayed months, and
        # the same month last year for the seasonal adjustment. Pending
        # transactions have not happened and are left out.
        transactions = db.get_transactions_for_prediction(
            months=36, display_currency=display_currency, confirmed_only=True)

        # Normalise budgets to display currency so _compare_with_budgets is accurate
        raw_budgets = db.get_budgets(include_inactive=False)
        budgets = []
        for b in raw_budgets:
            b_copy = dict(b)
            b_currency = b.get('currency', 'EUR')
            if b_currency != display_currency:
                b_copy['amount'] = db.convert_with_rates(
                    b['amount'], b_currency, display_currency, exchange_rates
                )
            budgets.append(b_copy)

        # Create predictor and predict
        predictor = SpendingPredictor(
            transactions=transactions,
            budgets=budgets,
            not_bills=db.get_not_bills()
        )

        prediction = predictor.predict_monthly_spending(months_ahead=months_ahead)
        category_breakdown = predictor.predict_category_spending(months_ahead=months_ahead)

        # Loans (2.43.0): not spending, so not in the forecast, but money a
        # month has to find. This month's still due, and next month's total.
        from datetime import date as date_cls
        today = date_cls.today()
        this_month = today.isoformat()[:7]
        rates_book = db.get_rate_book()
        due = loan_bills(db, display_currency, today, soon_days=62)
        loans = {
            'this_month_remaining': [b for b in due if b['due_date'][:7] == this_month],
            'next_month': round(sum(
                rates_book.convert(min(d.get('monthly_payment') or 0, d.get('current_balance') or 0),
                                   d.get('currency') or 'EUR', display_currency)
                for d in db.get_debts()
                if min(d.get('monthly_payment') or 0, d.get('current_balance') or 0) > 0.005), 2),
        }
        _debt_budget_with_loans(prediction.get('budget_comparison'), today, display_currency,
                                rates_book)
        return {
            "months_ahead": months_ahead,
            "prediction": {**prediction, "category_breakdown": category_breakdown, "loans": loans},
            "review": predictor.review_month(review_month) if review_month else None,
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Prediction failed: {str(e)}")

def _debt_budget_with_loans(comparison: Optional[Dict[str, Any]], today, display_currency: str,
                            rates) -> None:
    """The forecast's budget lines for "Debt", with the loans in (2.43.0).

    The forecast compares budgets with forecast spending, which leaves loan
    payments out; the Debt budget counts them (2.41.0). This month: what the
    budget shows as spent, plus the forecast's spending still to come, plus
    loan payments still due. Next month: the forecast plus the loans' monthly
    payments. Then the totals and flags again.
    """
    if not comparison or not comparison.get('has_budget'):
        return
    debt_lines = [c for c in comparison['categories'] if c['category'] == 'Debt']
    if not debt_lines:
        return
    month = today.isoformat()[:7]
    actual = {(r['type_name'], r.get('owner_id')): r['actual']
              for r in db.get_budget_vs_actual(today.year, today.month)['categories']}
    for line in debt_lines:
        debts = db.debts_of_owner(line.get('owner_id'))
        names = {d['name'] for d in debts}
        due_now = sum(b['amount'] for b in loan_bills(db, display_currency, today, soon_days=31)
                      if b['payee'] in names and b['due_date'][:7] == month)
        monthly = sum(rates.convert(min(d.get('monthly_payment') or 0, d.get('current_balance') or 0),
                                    d.get('currency') or 'EUR', display_currency) for d in debts)
        spent = actual.get(('Debt', line.get('owner_id')), line['this_month_spent'])
        still_to_come = max(0.0, line['this_month_projected'] - line['this_month_spent'])
        line['this_month_spent'] = round(spent, 2)
        line['this_month_projected'] = round(spent + still_to_come + due_now, 2)
        line['this_month_over'] = line['this_month_projected'] > line['budget']
        line['predicted'] = round(line['predicted'] + monthly, 2)
        line['difference'] = line['predicted'] - line['budget']
        line['over'] = line['predicted'] > line['budget']
        line['with_loans'] = True
        line['label'] = line['label'].replace('Debt', 'Debt (with loans paid back)', 1)
    categories = comparison['categories']
    total_budget = sum(c['budget'] for c in categories)
    total_forecast = sum(c['predicted'] for c in categories)
    comparison.update({
        'predicted_budgeted': total_forecast,
        'over_budget': total_forecast > total_budget,
        'difference': total_forecast - total_budget,
        'percentage': total_forecast / total_budget * 100 if total_budget else None,
        'status': 'over' if total_forecast > total_budget else 'under',
        'over_categories': [c['label'] for c in categories if c['over']],
    })


def loan_bills(db, display_currency: str, today=None, soon_days: int = 30) -> List[Dict[str, Any]]:
    """Each active loan's next monthly payment, as a bill (2.43.0).

    A loan paid back without interest files nothing as spending, so the bill
    detection never saw it. The loan knows its monthly payment and day: it is
    due on that day this month, or next month once this month's payment is
    recorded; a day passed without a payment is late. Never more than what is
    still owed.
    """
    import calendar
    from datetime import date as date_cls
    today = today or date_cls.today()
    horizon = today + timedelta(days=soon_days)
    rates = db.get_rate_book()
    bills = []
    for debt in db.get_debts():
        owed = debt.get('current_balance') or 0
        amount = min(debt.get('monthly_payment') or 0, owed)
        if amount <= 0.005:
            continue
        month = today.replace(day=1)
        if any((p.get('payment_date') or '')[:7] == today.isoformat()[:7]
               for p in db.get_debt_payments(debt['id'])):
            month = (month + timedelta(days=32)).replace(day=1)
        day = min(max(int(debt.get('payment_day') or 1), 1),
                  calendar.monthrange(month.year, month.month)[1])
        due = month.replace(day=day)
        if due > horizon:
            continue
        bills.append({
            'payee': debt['name'],
            'category': 'Loan payment',
            'amount': round(rates.convert(amount, debt.get('currency') or 'EUR', display_currency), 2),
            'kind': 'monthly',
            'due_date': due.isoformat(),
            'late': due < today,
            # What "Add it" records (2.79.0), in the loan's currency. Only for a
            # payment due this month: one made earlier would not settle it.
            'add': {'loan_id': debt['id'], 'amount': round(amount, 2),
                    'account_id': debt.get('linked_account_id')}
            if (due.year, due.month) == (today.year, today.month) else None,
        })
    return bills


def _bills_ahead(db, predictor: SpendingPredictor, display_currency: str, soon_days: int) -> Dict[str, Any]:
    """The predictor's upcoming bills with the loans among them, each with what
    "Add it" starts from."""
    bills = predictor.upcoming_bills(soon_days=soon_days)
    # Loans, from what each loan says (2.43.0); their interest lines, which
    # the detection may have found as a bill, give way to the whole payment.
    loans = loan_bills(db, display_currency, predictor.today, soon_days=soon_days)
    names = {b['payee'].strip().lower() for b in loans}
    debt_kinds = ('Debt Interest', 'Debt Principal', 'Debt')
    for key in ('soon', 'later'):
        bills[key] = [b for b in bills[key] if not (
            b['category'] in debt_kinds and b['payee'].strip().lower() in names)]
    this_month = predictor.today.strftime('%Y-%m')
    for b in bills['soon']:
        line_id = (db.last_line_of_bill(b['payee'], b['category'])
                   if b['due_date'].startswith(this_month) else None)
        b['add'] = {'line_id': line_id} if line_id else None
    bills['soon'] = sorted(bills['soon'] + loans, key=lambda b: (b['due_date'], b['payee']))
    bills['soon_total'] = round(sum(b['amount'] for b in bills['soon']), 2)
    return bills


#: A budget goes too fast when the share used is this far ahead of the month:
#: without it, the first shopping of the month would be a warning.
PACE_MARGIN = 0.15


def month_ahead(db, today: Optional[date] = None) -> Dict[str, Any]:
    """The rest of the month in progress (2.80.0): what is left to spend a day,
    the money on the last day, and what the month is on track to save.

    `rest` is what the monthly budgets still allow once the bills that belong
    to them are paid. The last day holds the everyday accounts (bank accounts
    and cash, never savings or investments), plus the income still to come,
    minus every bill and `rest`. A loan payment leaves the accounts but is not
    spending, so what is saved leaves it out. Nothing is written.
    """
    today = today or date.today()
    display_currency = db.get_preference('display_currency', 'EUR')
    rates = db.get_rate_book()
    transactions = db.get_transactions_for_prediction(
        months=36, display_currency=display_currency, confirmed_only=True)
    predictor = SpendingPredictor(transactions=transactions, today=today, not_bills=db.get_not_bills())
    month = today.strftime('%Y-%m')
    month_end = today.replace(day=1) + relativedelta(months=1) - timedelta(days=1)

    bills = [b for b in _bills_ahead(db, predictor, display_currency, 31)['soon']
             if b['due_date'].startswith(month)]
    # A budget can be one person's: whose bill it is, from its latest line.
    owner_of: Dict[Any, Any] = {}
    for t in transactions:
        owner_of.setdefault(((t['destinataire'] or '').strip() or '(unspecified)', t['type_name']), t['owner_id'])

    budgets = [b for b in db.get_budget_vs_actual(today.year, today.month)['categories']
               if b['period'] == 'monthly']

    def belongs(budget, category, owner):
        # The Debt budget counts loan payments (2.41.0).
        category = 'Debt' if category == 'Loan payment' else category
        return budget['type_name'] == category and budget['owner_id'] in (None, owner)

    def owner(bill):
        return owner_of.get((bill['payee'], bill['category']))

    in_budgets = sum(b['amount'] for b in bills
                     if any(belongs(budget, b['category'], owner(b)) for budget in budgets))
    left = sum(b['budget'] - b['actual'] for b in budgets)
    rest = max(0.0, left - in_budgets)
    days_left = (month_end - today).days

    # Too fast: bills aside, more of the budget used than of the month.
    paid = predictor.bills_paid_this_month()
    too_fast = []
    for budget in budgets:
        if budget['type_name'] == 'Debt' or budget['difference'] < 0:
            continue
        bills_paid = sum(p['amount'] for p in paid if belongs(budget, p['category'], p['owner_id']))
        free = budget['budget'] - bills_paid - sum(
            b['amount'] for b in bills if belongs(budget, b['category'], owner(b)))
        if free > 0 and (budget['actual'] - bills_paid) / free > today.day / month_end.day + PACE_MARGIN:
            too_fast.append(budget['budget_id'])

    everyday = [a for a in db.get_accounts() if a['account_type'] in ('checking', 'cash')]
    balance = sum(rates.convert(a['balance'] or 0, a['currency'] or 'EUR', display_currency)
                  for a in everyday)
    names = {o['id']: o['name'] for o in db.get_owners()}
    coming = predictor.income_to_come()
    for entry in coming['income'] + coming['not_counted']:
        entry['owner_name'] = names.get(entry['owner_id'])

    bills_total = sum(b['amount'] for b in bills)
    income_total = sum(i['amount'] for i in coming['income'])
    came_in, spent = income_and_expense_totals(
        db.get_transactions(filters={'start_date': f'{month}-01', 'end_date': month_end.isoformat()}),
        lambda amount, currency, day: rates.convert(amount, currency, display_currency, day))
    spending_bills = sum(b['amount'] for b in bills if b['category'] != 'Loan payment')
    return {
        'month_end': month_end.isoformat(),
        'days_left': days_left,
        'currency': display_currency,
        'has_budgets': bool(budgets),
        # On the last day, all of it is for today.
        'per_day': round(rest / max(1, days_left), 2),
        'rest': round(rest, 2),
        # Bills the budgets cannot cover any more.
        'short': round(max(0.0, in_budgets - left), 2) if left >= 0 else 0.0,
        'too_fast': too_fast,
        'bills': bills,
        'bills_total': round(bills_total, 2),
        **coming,
        'income_total': round(income_total, 2),
        'everyday_balance': round(balance, 2) if everyday else None,
        'end_balance': round(balance + income_total - bills_total - rest, 2) if everyday else None,
        'on_track': round(came_in + income_total - spent - spending_bills - rest, 2),
    }


@router.get("/upcoming-bills")
def upcoming_bills(days: int = 30, current_user: User = Depends(get_current_user)):
    """Bills still to come: the next `days` days, then quarterly and yearly
    ones later in the year (predictions.upcoming_bills). Read-only: found from
    what was paid in past months, nothing is written. `add` is what "Add it"
    starts from (a line to copy, or a loan), for what is due this month."""
    try:
        display_currency = db.get_preference('display_currency', 'EUR')
        transactions = db.get_transactions_for_prediction(
            months=36, display_currency=display_currency, confirmed_only=True)
        not_bills = db.get_not_bills()
        predictor = SpendingPredictor(transactions=transactions, not_bills=not_bills)
        bills = _bills_ahead(db, predictor, display_currency, max(1, min(days, 92)))
        return {**bills, "currency": display_currency,
                "hidden": [{"payee": p, "category": c} for p, c in sorted(not_bills)]}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Upcoming bills failed: {str(e)}")


@router.get("/month-ahead")
def month_ahead_route(current_user: User = Depends(get_current_user)):
    """What the month in progress still holds, for the dashboard."""
    return month_ahead(db)


class NotBill(BaseModel):
    payee: str = Field(min_length=1, max_length=500)
    category: str = Field(min_length=1, max_length=200)
    hidden: bool


@router.post("/upcoming-bills/hidden")
def hide_bill(body: NotBill, current_user: User = Depends(get_current_user)):
    """"Not a bill" and Restore (2.75.0). A loan is not hidden here: its line
    comes from the loan's own settings."""
    if body.category == 'Loan payment':
        raise HTTPException(status_code=400, detail="A loan's payment is changed on the Debts page")
    db.set_not_bill(body.payee, body.category, body.hidden)
    return {"ok": True}


@router.get("/net-worth/trend")
def net_worth_trend(
    months: int = 12,
    owner_id: Optional[int] = None,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    current_user: User = Depends(get_current_user)
):
    """Get net worth trend over time in user's preferred currency.

    Uses the database's get_net_worth_trend method which properly handles:
    - Account opening dates (doesn't show balances before account existed)
    - Opening balances as starting point
    - Forward calculation from opening balance + transactions
    """
    try:
        # An explicit start/end pair (the "Custom Range" option) wins, otherwise
        # the range is the last `months` months up to now.
        if start_date and end_date:
            range_start, range_end = start_date, end_date
        else:
            now = datetime.now()
            range_start = (now - relativedelta(months=months)).strftime('%Y-%m-%d')
            range_end = now.strftime('%Y-%m-%d')

        # Use the database method that properly handles opening dates
        result = db.get_net_worth_trend(
            start_date=range_start,
            end_date=range_end,
            frequency='monthly',
            owner_id=owner_id
        )

        # Transform data to match expected API format (add 'month' display name)
        trends = []
        for item in result['data']:
            date_obj = datetime.strptime(item['date'], '%Y-%m-%d')
            trends.append({
                "date": item['date'],
                "month": date_obj.strftime('%B %Y'),
                "assets": item['assets'],
                "cash": item['cash'],
                "investments": item['investments'],
                "debts": item['debts'],
                "net_worth": item['net_worth']
            })

        # Get current net worth from last item
        current_net_worth = trends[-1]['net_worth'] if trends else 0

        return {
            "months": months,
            "start_date": range_start,
            "end_date": range_end,
            "trend": trends,
            "current_net_worth": current_net_worth,
            "currency": result['currency']
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Trend calculation failed: {str(e)}")


@router.get("/net-worth/change")
def net_worth_change(
    start_date: str,
    end_date: str,
    owner_id: Optional[int] = None,
    current_user: User = Depends(get_current_user)
):
    """Net worth at the end of start_date and of end_date, and the change between.

    The KPI cards used to take the last two points of a two-month trend, which
    are the 1st of this month and today — the same month-to-date figure on
    every page, whatever month or period was on screen.
    """
    try:
        start = datetime.strptime(start_date, '%Y-%m-%d').date()
        end = datetime.strptime(end_date, '%Y-%m-%d').date()
    except ValueError:
        raise HTTPException(status_code=400, detail="Dates must be YYYY-MM-DD")
    if start > end:
        raise HTTPException(status_code=400, detail="start_date must not be after end_date")

    start_point = db.get_net_worth_at(start.isoformat(), owner_id=owner_id)
    end_point = db.get_net_worth_at(end.isoformat(), owner_id=owner_id)
    before, after = start_point['net_worth'], end_point['net_worth']
    change = after - before
    return {
        "start_date": start.isoformat(),
        "end_date": end.isoformat(),
        "start_assets": start_point['assets'],
        "end_assets": end_point['assets'],
        "start_net_worth": before,
        "end_net_worth": after,
        "change": change,
        # Against the magnitude, so going from -1000 to -500 reads as a gain.
        "change_percent": round(change / abs(before) * 100, 1) if before else None,
        "currency": db.get_preference('display_currency', 'EUR'),
    }

@router.get("/monthly-summary")
def monthly_summary(
    year: Optional[int] = None,
    month: Optional[int] = None,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    owner_id: Optional[int] = None,
    current_user: User = Depends(get_current_user)
):
    """Get a comprehensive period summary in the user's preferred currency.

    Accepts either a year/month pair or an explicit start_date/end_date range
    (the "Custom Range" option on the Reports page).
    """
    try:
        # Get user's preferred display currency
        display_currency = db.get_preference('display_currency', 'EUR')

        if start_date and end_date:
            # Budget vs actual is defined per calendar month, so it has no
            # meaning for an arbitrary range.
            period_start, period_end = start_date, end_date
            budget_data = []
        elif year and month:
            period_start = datetime(year, month, 1).strftime('%Y-%m-%d')
            if month == 12:
                period_end = datetime(year + 1, 1, 1) - timedelta(days=1)
            else:
                period_end = datetime(year, month + 1, 1) - timedelta(days=1)
            period_end = period_end.strftime('%Y-%m-%d')
            budget_data = db.get_budget_vs_actual(year, month)
        else:
            raise HTTPException(
                status_code=400,
                detail="Provide either year and month, or start_date and end_date"
            )

        # Get transactions for the period
        filters = {'start_date': period_start, 'end_date': period_end}
        if owner_id:
            filters['owner_id'] = owner_id
        transactions = db.get_transactions(filters=filters)

        # Calculate totals with currency conversion (exclude transfers)
        income, expenses = _totals(transactions, display_currency)

        # Spending by category and subcategory, refunds lowering their category
        convert = _converter(display_currency)
        category_spending = {}
        for t in _debt_view(transactions):
            if t.get('category') == 'expense':
                converted_amount = convert(-t['amount'], t.get('account_currency', 'EUR'), t['transaction_date'])
                _accumulate_category(category_spending, t, converted_amount)

        return {
            "year": year,
            "month": month,
            "start_date": period_start,
            "end_date": period_end,
            "income": income,
            "expenses": expenses,
            "net": income - expenses,
            "transaction_count": len(transactions),
            "where_money_went": _where_money_went(period_start, period_end, owner_id, display_currency),
            "budget_vs_actual": budget_data,
            "spending_by_category": _format_breakdown(category_spending, amount_key='amount'),
            "loans_listed": _loans_listed(transactions, convert),
            "currency": display_currency
        }
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Summary calculation failed: {str(e)}")

@router.get("/tags/{tag}")
def tag_report(
    tag: str,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    current_user: User = Depends(get_current_user)
):
    """Get detailed report for a specific tag in user's preferred currency"""
    try:
        # Get user's preferred display currency
        display_currency = db.get_preference('display_currency', 'EUR')

        # Build filters
        filters = {}
        if start_date:
            filters['start_date'] = start_date
        if end_date:
            filters['end_date'] = end_date

        # Get all transactions
        all_transactions = db.get_transactions(filters=filters if filters else None)

        # Filter transactions by tag
        tagged_transactions = [
            t for t in all_transactions
            if t.get('tags') and tag.lower() in [t.strip().lower() for t in t['tags'].split(',')]
        ]

        if not tagged_transactions:
            return {
                "tag": tag,
                "transaction_count": 0,
                "total_income": 0,
                "total_expenses": 0,
                "net": 0,
                "transactions": [],
                "spending_by_category": [],
                "distribution_by_account": [],
                "monthly_trend": [],
                "currency": display_currency
            }

        # Calculate summary metrics with currency conversion (exclude transfers)
        total_income, total_expenses = _totals(tagged_transactions, display_currency)

        # Spending by category and subcategory, refunds lowering their category
        convert = _converter(display_currency)
        category_spending = {}
        for t in _debt_view(tagged_transactions):
            if t.get('category') == 'expense':
                converted_amount = convert(-t['amount'], t.get('account_currency', 'EUR'), t['transaction_date'])
                _accumulate_category(category_spending, t, converted_amount)

        # Distribution by account with currency conversion
        account_distribution = {}
        for t in tagged_transactions:
            account = t.get('account_name', 'Unknown')
            if account not in account_distribution:
                account_distribution[account] = 0
            converted_amount = convert(abs(t['amount']), t.get('account_currency', 'EUR'), t['transaction_date'])
            account_distribution[account] += converted_amount

        # Monthly trend with currency conversion (exclude transfers)
        from collections import defaultdict
        monthly_data = defaultdict(lambda: {'income': 0, 'expenses': 0})
        for t in tagged_transactions:
            income, expense = income_and_expense(t.get('category'), t['amount'])
            if not (income or expense):
                continue
            month_key = t['transaction_date'][:7]  # YYYY-MM
            currency = t.get('account_currency', 'EUR')
            monthly_data[month_key]['income'] += convert(income, currency, t['transaction_date'])
            monthly_data[month_key]['expenses'] += convert(expense, currency, t['transaction_date'])

        monthly_trend = [
            {
                "month": month,
                "income": data['income'],
                "expenses": data['expenses'],
                "net": data['income'] - data['expenses']
            }
            for month, data in sorted(monthly_data.items())
        ]

        return {
            "tag": tag,
            "transaction_count": len(tagged_transactions),
            "total_income": total_income,
            "total_expenses": total_expenses,
            "net": total_income - total_expenses,
            "transactions": tagged_transactions,
            "spending_by_category": _format_breakdown(category_spending, amount_key='amount'),
            "distribution_by_account": [
                {"account": acc, "amount": amt}
                for acc, amt in sorted(account_distribution.items(), key=lambda x: x[1], reverse=True)
            ],
            "monthly_trend": monthly_trend,
            "loans_listed": _loans_listed(tagged_transactions, convert),
            "currency": display_currency
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Tag report failed: {str(e)}")

# Spending trends: what changed, and whether it is a real change. The last
# complete month is compared with the usual month (the median of the ones
# before it).
TREND_SERIES = 6          # groups drawn in the chart; the rest become "Other"
UNUSUAL_SHARE = 0.20      # last month this far from the usual month...
UNUSUAL_MINIMUM = 10.0    # ...and by at least this much: above/below usual
STREAK_MONTHS = 3         # rising/falling: these months all above/below the ones before


def _median(values: List[float]) -> float:
    """The middle value: one exceptional month does not move it."""
    ordered = sorted(values)
    middle = len(ordered) // 2
    if not ordered:
        return 0.0
    return ordered[middle] if len(ordered) % 2 else (ordered[middle - 1] + ordered[middle]) / 2


def _change_label(monthly: List[float], usual: float, difference: float) -> str:
    """What kind of change a group's last complete month is.

    new        nothing spent in any of the months before
    occasional spent in half of the months or fewer (yearly bills, a bill
               every other month...), so a difference is not a trend
    rising /   the last 3 months all above / below the 3 before them
    falling
    above /    last month more than 20% and 10 away from the usual month
    below
    usual      none of these
    """
    spent_months = sum(1 for v in monthly if v > 0.005)
    if all(v <= 0.005 for v in monthly[:-1]):
        return 'new'
    if spent_months * 2 <= len(monthly):
        return 'occasional'
    if len(monthly) >= 2 * STREAK_MONTHS:
        recent = monthly[-STREAK_MONTHS:]
        before = monthly[-2 * STREAK_MONTHS:-STREAK_MONTHS]
        if min(recent) > max(before):
            return 'rising'
        if max(recent) < min(before):
            return 'falling'
    if abs(difference) >= UNUSUAL_MINIMUM and abs(difference) > UNUSUAL_SHARE * usual:
        return 'above' if difference > 0 else 'below'
    return 'usual'


def _spending_changes(complete: List[Dict[str, float]]) -> Optional[Dict[str, Any]]:
    """Compare the last complete month with the usual month.

    `complete` holds the complete months of the period, oldest first, each
    mapping a group (a category, or a subcategory under a category filter) to
    what was spent. The usual month is the median of the months before the
    last one, so a single holiday or yearly bill does not shift it. Changes are sorted by the size of the difference in money, so
    the moves that matter come first. None below two complete months.
    """
    if len(complete) < 2:
        return None
    totals = [sum(m.values()) for m in complete]
    usual_total = _median(totals[:-1])
    summary = {
        'usual': round(usual_total, 2),
        'usual_months': len(complete) - 1,
        'last': round(totals[-1], 2),
        'difference': round(totals[-1] - usual_total, 2),
        'difference_percent': round((totals[-1] - usual_total) / usual_total * 100, 1)
        if usual_total > 0.005 else None,
    }
    changes = []
    for group in sorted({g for m in complete for g in m}):
        monthly = [m.get(group, 0.0) for m in complete]
        if all(abs(v) <= 0.005 for v in monthly):
            continue
        usual = _median(monthly[:-1])
        difference = monthly[-1] - usual
        changes.append({
            'name': group,
            'usual': round(usual, 2),
            'last': round(monthly[-1], 2),
            'difference': round(difference, 2),
            'difference_percent': round(difference / usual * 100, 1) if usual > 0.005 else None,
            'monthly': [round(v, 2) for v in monthly],
            'label': _change_label(monthly, usual, difference),
        })
    changes.sort(key=lambda c: -abs(c['difference']))
    return {'summary': summary, 'changes': changes}


@router.get("/spending-trends")
def spending_trends(
    months: int = 6,
    category: Optional[str] = None,
    owner_id: Optional[int] = None,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    current_user: User = Depends(get_current_user)
):
    """Spending per month over a period, and what changed in it.

    Covers the last `months` months, or an explicit start_date/end_date range
    (the "Custom Range" option on the Reports page). Spending is grouped by
    category, or by subcategory when `category` is given. Only complete months
    are compared: the month in progress (or one the range cuts) is shown, not
    analysed.
    """
    try:
        display_currency = db.get_preference('display_currency', 'EUR')
        range_start, range_end = _resolve_period(months, start_date, end_date)
        today = datetime.now().date()

        convert = _converter(display_currency)
        loans_seen: List[bool] = []
        # Categories/subcategories seen across the whole period
        categories_set = set()
        subcategories_map = {}

        def build_month(
            month_start: datetime, period_start: datetime, period_end: datetime
        ) -> Dict[str, Any]:
            """Aggregate one month of spending by category and subcategory."""
            filters = {
                'start_date': period_start.strftime('%Y-%m-%d'),
                'end_date': period_end.strftime('%Y-%m-%d')
            }
            if owner_id:
                filters['owner_id'] = owner_id
            transactions = db.get_transactions(filters=filters)

            month_end = month_start + relativedelta(months=1) - timedelta(days=1)
            month_data = {
                "month": month_start.strftime('%B %Y'),
                "date": month_start.strftime('%Y-%m'),
                # The whole calendar month is in the range, and it is over.
                "complete": period_start.date() == month_start.date()
                and period_end.date() >= month_end.date() and month_end.date() < today,
                "loan_repaid": 0,
                "categories": {},
                "subcategories": {},
                "groups": {},
            }

            total_expenses = 0
            total_income = 0
            for t in transactions:
                account_currency = t.get('account_currency', 'EUR')
                # A loan payment, both rows, goes under "Debt" (2.43.0), as the
                # Debt budget and the Review count it: the part that pays the
                # loan back is not spending, but it is what Debt cost.
                if t.get('origin') == 'loan_payment' and t.get('type_name') != 'Debt':
                    loans_seen.append(True)
                    cat, subcat = 'Debt', f"{t.get('subtype_name') or 'Loan'} (paid back)"
                    categories_set.add(cat)
                    subcategories_map.setdefault(cat, set()).add(subcat)
                    paid = convert(-t['amount'], account_currency, t['transaction_date'])
                    if category and cat != category:
                        continue
                    if t.get('category') == 'expense':
                        total_expenses += paid     # the interest is spending
                    else:
                        month_data["loan_repaid"] += paid
                    month_data["categories"][cat] = month_data["categories"].get(cat, 0) + paid
                    month_subcats = month_data["subcategories"].setdefault(cat, {})
                    month_subcats[subcat] = month_subcats.get(subcat, 0) + paid
                    group = subcat if category else cat
                    month_data["groups"][group] = month_data["groups"].get(group, 0) + paid
                    continue
                # Calculate expenses; a refund lowers its category
                if t.get('category') == 'expense':
                    cat = t.get('type_name') or UNCATEGORIZED
                    subcat = t.get('subtype_name') or NO_SUBCATEGORY
                    categories_set.add(cat)
                    subcategories_map.setdefault(cat, set()).add(subcat)

                    # If filtering by category, only include that category
                    if category and cat != category:
                        continue

                    converted_amount = convert(-t['amount'], account_currency, t['transaction_date'])
                    month_data["categories"][cat] = month_data["categories"].get(cat, 0) + converted_amount
                    month_subcats = month_data["subcategories"].setdefault(cat, {})
                    month_subcats[subcat] = month_subcats.get(subcat, 0) + converted_amount
                    group = subcat if category else cat
                    month_data["groups"][group] = month_data["groups"].get(group, 0) + converted_amount
                    total_expenses += converted_amount

                # Calculate income
                elif t.get('category') == 'income':
                    converted_amount = convert(t['amount'], account_currency, t['transaction_date'])
                    total_income += converted_amount

            month_data["total_expenses"] = total_expenses
            month_data["total_income"] = total_income
            return month_data

        trends = [build_month(*window) for window in _month_windows(range_start, range_end)]

        # The chart draws the biggest groups of the period; the rest is "Other".
        totals: Dict[str, float] = {}
        for month in trends:
            for group, amount in month["groups"].items():
                totals[group] = totals.get(group, 0) + amount
        ranked = sorted(totals, key=lambda g: -totals[g])
        series = ranked[:TREND_SERIES]
        other = (f"Other {'subcategories' if category else 'categories'}"
                 if len(ranked) > TREND_SERIES else None)
        for month in trends:
            month["series"] = {g: round(month["groups"].get(g, 0), 2) for g in series}
            if other:
                month["series"][other] = round(sum(
                    v for g, v in month["groups"].items() if g not in series), 2)

        complete = [m for m in trends if m["complete"]]
        analysis = _spending_changes([m["groups"] for m in complete])
        if analysis:
            analysis["summary"]["last_month"] = complete[-1]["month"]
            analysis["summary"]["usual_from"] = complete[0]["month"]
            analysis["summary"]["usual_to"] = complete[-2]["month"]

        return {
            "months": months,
            "start_date": range_start.strftime('%Y-%m-%d'),
            "end_date": range_end.strftime('%Y-%m-%d'),
            "category_filter": category,
            "trends": trends,
            "series": series + ([other] if other else []),
            "all_categories": sorted(list(categories_set)),
            "all_subcategories": {
                cat: sorted(subs) for cat, subs in subcategories_map.items()
            },
            "analysis": analysis,
            # "Debt" counts loan payments (2.43.0): the page says so.
            "debt_with_loans": bool(loans_seen),
            "currency": display_currency
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Spending trends failed: {str(e)}")

@router.get("/category-breakdown")
def category_breakdown(
    type_id: int,
    months: int = 6,
    owner_id: Optional[int] = None,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    current_user: User = Depends(get_current_user)
):
    """Detailed report for a single category: subcategory split and monthly trend.

    Args:
        type_id: The transaction type (main category) to report on
        months: Number of months to cover, ending with the current (partial) month
        owner_id: Optional owner filter
        start_date/end_date: Explicit range, overriding `months`
    """
    try:
        display_currency = db.get_preference('display_currency', 'EUR')

        with db.db_connection(commit=False) as conn:
            cursor = conn.cursor()
            cursor.execute(
                "SELECT id, name, category FROM transaction_types WHERE id = ?",
                (type_id,)
            )
            type_row = cursor.fetchone()

        if not type_row:
            raise HTTPException(status_code=404, detail=f"Category {type_id} not found")

        # Month buckets, oldest first, ending with the current (partial) month
        range_start, range_end = _resolve_period(months - 1, start_date, end_date)
        windows = _month_windows(range_start, range_end)
        month_keys = [month_start.strftime('%Y-%m') for month_start, _, _ in windows]

        filters = {
            'start_date': range_start.strftime('%Y-%m-%d'),
            'end_date': range_end.strftime('%Y-%m-%d'),
            'type_id': type_id
        }
        if owner_id:
            filters['owner_id'] = owner_id
        # Filtering on "Debt" also gives every loan payment, both rows
        # (2.67.0). They show as "<loan> (paid back)" (2.43.0): as the Debt
        # budget, the Review and Spending Trends count them.
        transactions = db.get_transactions(filters=filters)
        loan_rows = [dict(t, subtype_name=f"{t.get('subtype_name') or 'Loan'} (paid back)",
                          category='expense')
                     for t in transactions if t.get('type_id') != type_id]
        with_loans = bool(loan_rows)
        transactions = [t for t in transactions if t.get('type_id') == type_id] + loan_rows

        # Aggregate by subcategory and by month. Income and expense categories
        # both read as a positive magnitude, and a refund lowers its expense
        # category (see utils.income_and_expense).
        subcategory_totals = {}
        monthly = {key: {'total': 0, 'subcategories': {}} for key in month_keys}
        total = 0

        convert = _converter(display_currency)
        for t in transactions:
            income_part, expense_part = income_and_expense(t.get('category'), t['amount'])
            amount = convert(income_part or expense_part or abs(t['amount']),
                             t.get('account_currency', 'EUR'), t['transaction_date'])
            subcategory = t.get('subtype_name') or NO_SUBCATEGORY

            entry = subcategory_totals.setdefault(
                subcategory, {'amount': 0, 'transaction_count': 0}
            )
            entry['amount'] += amount
            entry['transaction_count'] += 1
            total += amount

            month_key = t['transaction_date'][:7]
            if month_key in monthly:
                bucket = monthly[month_key]
                bucket['total'] += amount
                bucket['subcategories'][subcategory] = \
                    bucket['subcategories'].get(subcategory, 0) + amount

        subcategories = sorted(
            [
                {
                    "name": name,
                    "amount": data['amount'],
                    "transaction_count": data['transaction_count'],
                    "percentage": round(data['amount'] / total * 100, 1) if total else 0
                }
                for name, data in subcategory_totals.items()
            ],
            key=lambda s: s['amount'],
            reverse=True
        )

        monthly_trend = [
            {
                "date": key,
                "month": datetime.strptime(key, '%Y-%m').strftime('%b %Y'),
                "total": monthly[key]['total'],
                "subcategories": monthly[key]['subcategories']
            }
            for key in month_keys
        ]

        return {
            "category": {
                "id": type_row['id'],
                "name": type_row['name'],
                "kind": type_row['category']
            },
            "months": len(windows),
            "owner_id": owner_id,
            "start_date": range_start.strftime('%Y-%m-%d'),
            "end_date": range_end.strftime('%Y-%m-%d'),
            "currency": display_currency,
            "summary": {
                "total": total,
                "transaction_count": len(transactions),
                "monthly_average": total / len(windows) if windows else 0,
                "subcategory_count": len(subcategories)
            },
            "subcategories": subcategories,
            "monthly_trend": monthly_trend,
            "with_loans": with_loans,
        }
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Category breakdown failed: {str(e)}")

@router.get("/year-by-year")
def year_by_year_stats(
    year: Optional[int] = None,
    month: Optional[int] = None,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    current_user: User = Depends(get_current_user)
):
    """Get income/expense breakdown by category, entity (destinataire), and tag.

    Args:
        year: The year to get stats for
        month: Optional month (1-12) to filter to a specific month
        start_date/end_date: Explicit range, overriding year/month
            (the "Custom Range" option on the Reports page)
    """
    try:
        display_currency = db.get_preference('display_currency', 'EUR')

        # Get date range from the explicit range, the month, or the whole year
        if start_date and end_date:
            period_start, period_end = start_date, end_date
        elif year and month:
            period_start = f"{year}-{month:02d}-01"
            if month == 12:
                period_end = f"{year}-12-31"
            else:
                # Last day of the selected month
                next_month = datetime(year, month + 1, 1)
                last_day = (next_month - timedelta(days=1)).day
                period_end = f"{year}-{month:02d}-{last_day:02d}"
        elif year:
            period_start = f"{year}-01-01"
            period_end = f"{year}-12-31"
        else:
            raise HTTPException(
                status_code=400,
                detail="Provide either year, or start_date and end_date"
            )

        # Fetch all transactions for the period
        transactions = db.get_transactions({
            'start_date': period_start,
            'end_date': period_end
        })

        # Get year of first transaction
        first_trx_year = db.get_first_transaction_year()

        # Initialize aggregation dictionaries
        income_by_category = {}
        expense_by_category = {}
        income_by_entity = {}
        expense_by_entity = {}
        income_by_tag = {}
        expense_by_tag = {}

        total_income = 0
        total_expenses = 0

        convert = _converter(display_currency)
        loans_listed = 0.0
        for t in _debt_view(transactions):
            # Skip transfers
            if t.get('category') == 'transfer':
                continue

            # Currency conversion. Signed by category: a refund lowers its
            # expense category instead of adding to it.
            account_currency = t.get('account_currency', 'EUR')
            income_part, expense_part = income_and_expense(t.get('category'), t['amount'])
            amount = convert(income_part or expense_part, account_currency, t['transaction_date'])

            category_name = t.get('type_name', 'Uncategorized')
            category_id = t.get('type_id')
            subtype_name = t.get('subtype_name', 'Other')
            subtype_id = t.get('subtype_id')
            entity = t.get('destinataire', '') or 'Unknown'
            tags_str = t.get('tags', '') or ''

            if t['category'] == 'income':
                total_income += amount

                # By category with subcategories
                if category_name not in income_by_category:
                    income_by_category[category_name] = {'id': category_id, 'amount': 0, 'subcategories': {}}
                income_by_category[category_name]['amount'] += amount

                # Track subcategory
                if subtype_name not in income_by_category[category_name]['subcategories']:
                    income_by_category[category_name]['subcategories'][subtype_name] = {'id': subtype_id, 'amount': 0}
                income_by_category[category_name]['subcategories'][subtype_name]['amount'] += amount

                # By entity
                income_by_entity[entity] = income_by_entity.get(entity, 0) + amount

                # By tag
                for tag in [t.strip() for t in tags_str.split(',') if t.strip()]:
                    income_by_tag[tag] = income_by_tag.get(tag, 0) + amount

            elif t['category'] == 'expense':
                if t.get('loan_capital'):
                    loans_listed += amount
                else:
                    total_expenses += amount

                # By category with subcategories
                if category_name not in expense_by_category:
                    expense_by_category[category_name] = {'id': category_id, 'amount': 0, 'subcategories': {}}
                if t.get('with_loans'):
                    expense_by_category[category_name]['with_loans'] = True
                expense_by_category[category_name]['amount'] += amount

                # Track subcategory
                if subtype_name not in expense_by_category[category_name]['subcategories']:
                    expense_by_category[category_name]['subcategories'][subtype_name] = {'id': subtype_id, 'amount': 0}
                expense_by_category[category_name]['subcategories'][subtype_name]['amount'] += amount

                # By entity
                expense_by_entity[entity] = expense_by_entity.get(entity, 0) + amount

                # By tag
                for tag in [t.strip() for t in tags_str.split(',') if t.strip()]:
                    expense_by_tag[tag] = expense_by_tag.get(tag, 0) + amount

        # Format categories with subcategories
        def format_category_with_subcategories(cat_dict):
            return sorted(
                [{
                    "id": v['id'],
                    "name": k,
                    "with_loans": v.get('with_loans', False),
                    "amount": v['amount'],
                    "subcategories": sorted(
                        [{"id": sub['id'], "name": sub_name, "amount": sub['amount']}
                         for sub_name, sub in v['subcategories'].items()],
                        key=lambda x: x['amount'], reverse=True
                    )
                } for k, v in cat_dict.items()],
                key=lambda x: x['amount'], reverse=True
            )

        # Build Sankey diagram data
        # Nodes: Income sources + "Total Income" + Expense categories
        # Links: Income sources -> Total Income -> Expense categories
        sankey_nodes = []
        sankey_links = []
        node_index = {}

        # Add income category nodes
        for cat_name in income_by_category.keys():
            node_index[f"income_{cat_name}"] = len(sankey_nodes)
            sankey_nodes.append({"id": f"income_{cat_name}", "label": cat_name, "type": "income"})

        # Add central "Budget" node
        node_index["budget"] = len(sankey_nodes)
        sankey_nodes.append({"id": "budget", "label": "Budget", "type": "central"})

        # Add expense category nodes (top 10 + "Other")
        expense_items = sorted(expense_by_category.items(), key=lambda x: x[1]['amount'], reverse=True)
        top_expenses = expense_items[:10]
        other_expenses = expense_items[10:]

        for cat_name, cat_data in top_expenses:
            node_index[f"expense_{cat_name}"] = len(sankey_nodes)
            label = f"{cat_name} (with loans paid back)" if cat_data.get('with_loans') else cat_name
            sankey_nodes.append({"id": f"expense_{cat_name}", "label": label, "type": "expense"})

        if other_expenses:
            node_index["expense_Other"] = len(sankey_nodes)
            sankey_nodes.append({"id": "expense_Other", "label": "Other", "type": "expense"})

        # Create links: Income -> Budget
        for cat_name, cat_data in income_by_category.items():
            if cat_data['amount'] > 0:
                sankey_links.append({
                    "source": f"income_{cat_name}",
                    "target": "budget",
                    "value": round(cat_data['amount'], 2)
                })

        # Create links: Budget -> Expenses
        for cat_name, cat_data in top_expenses:
            if cat_data['amount'] > 0:
                sankey_links.append({
                    "source": "budget",
                    "target": f"expense_{cat_name}",
                    "value": round(cat_data['amount'], 2)
                })

        if other_expenses:
            other_total = sum(cat_data['amount'] for _, cat_data in other_expenses)
            if other_total > 0:
                sankey_links.append({
                    "source": "budget",
                    "target": "expense_Other",
                    "value": round(other_total, 2)
                })

        # What the savings became, on the right of the diagram. A use bigger than
        # the money that came in was paid from money already there, on the left.
        where_went = _where_money_went(period_start, period_end, None, display_currency)

        def add_budget_node(node_id, label, node_type, value, into_budget=False):
            sankey_nodes.append({"id": node_id, "label": label, "type": node_type})
            sankey_links.append({"source": node_id, "target": "budget", "value": round(value, 2)}
                                if into_budget else
                                {"source": "budget", "target": node_id, "value": round(value, 2)})

        if where_went['net_invested'] > 0.005:
            add_budget_node("use_invested", "Invested", "allocation", where_went['net_invested'])
        elif where_went['net_invested'] < -0.005:
            add_budget_node("from_investments", "Taken out of investments", "income",
                            -where_went['net_invested'], into_budget=True)
        if where_went['kept'] > 0.005:
            add_budget_node("use_kept", "Kept", "allocation", where_went['kept'])
        elif where_went['kept'] < -0.005:
            add_budget_node("from_cash", "From money you already had", "income",
                            -where_went['kept'], into_budget=True)

        # Format response with sorted lists
        return {
            "where_money_went": where_went,
            # Capital in the expense lists, above the spending total.
            "loans_listed": round(loans_listed, 2),
            "year": year,
            "month": month,
            "start_date": period_start,
            "end_date": period_end,
            "year_of_first_transaction": first_trx_year,
            "currency": display_currency,
            "summary": {
                "total_income": total_income,
                "total_expenses": total_expenses,
                "net": total_income - total_expenses
            },
            "categories": {
                "income": format_category_with_subcategories(income_by_category),
                "expenses": format_category_with_subcategories(expense_by_category)
            },
            "entities": {
                "income": sorted(
                    [{"name": k, "amount": v} for k, v in income_by_entity.items()],
                    key=lambda x: x['amount'], reverse=True
                ),
                "expenses": sorted(
                    [{"name": k, "amount": v} for k, v in expense_by_entity.items()],
                    key=lambda x: x['amount'], reverse=True
                )
            },
            "tags": {
                "income": sorted(
                    [{"name": k, "amount": v} for k, v in income_by_tag.items()],
                    key=lambda x: x['amount'], reverse=True
                ),
                "expenses": sorted(
                    [{"name": k, "amount": v} for k, v in expense_by_tag.items()],
                    key=lambda x: x['amount'], reverse=True
                )
            },
            "sankey": {
                "nodes": sankey_nodes,
                "links": sankey_links
            }
        }
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Year-by-year stats failed: {str(e)}")
