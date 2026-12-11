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
