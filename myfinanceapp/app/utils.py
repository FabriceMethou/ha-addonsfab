"""
Utility functions for Finance Tracker
"""

def normalise_recipient(value) -> str:
    """Tidy a payee name for storage.

    Collapses surrounding and repeated whitespace, then capitalises the first
    letter and leaves the rest alone. Deliberately not Title Case: that turns
    SNCF into Sncf and IKEA into Ikea, and bank exports are full of acronyms.

    Matching is handled separately and case-insensitively, so "CARREFOUR" and
    "Carrefour" are found by the same search even though they are stored as
    typed.
    """
    if value is None:
        return ""
    text = " ".join(str(value).split())
    if not text:
        return ""
    return text[0].upper() + text[1:]


def short_number(number: str) -> str:
    """A bank account number kept as its last 4 digits, as banks show it
    (2.69.0). A key that is no number ("revolut-current-EUR") stays."""
    text = str(number or '').replace(' ', '')
    return text[-4:] if text.isdigit() and len(text) > 4 else text


def income_and_expense(category, amount) -> tuple:
    """What a transaction adds to income and to expenses: (income, expense).

    Decided by its category, each signed by its own amount. An income row adds
    to income; an expense row adds to expenses, so a refund (a positive amount
    in an expense category) lowers them in the month it arrives. Likewise a
    negative income row (a realised loss, a salary correction) lowers income.
    Transfers, investment moves and envelopes count as neither.

    Every income/expense total in the app goes through this, so a refund
    reduces spending on every screen at once.
    """
    amount = amount or 0.0
    if category == 'income':
        return amount, 0.0
    if category == 'expense':
        return 0.0, -amount
    return 0.0, 0.0


def income_and_expense_totals(transactions, convert) -> tuple:
    """(income, expenses) of a list of transactions, each converted at its own
    date: `convert(amount, account_currency, on)` is a RateBook converter.

    The one place a list of lines is added up (reports, the transactions
    summary, the daily e-mail); the category lists keep their own loops
    because they add up by category as they go."""
    income = expenses = 0.0
    for t in transactions:
        inc, exp = income_and_expense(t.get('category'), t['amount'])
        if inc or exp:
            currency = t.get('account_currency') or 'EUR'
            day = t.get('transaction_date')
            income += convert(inc, currency, day)
            expenses += convert(exp, currency, day)
    return income, expenses
