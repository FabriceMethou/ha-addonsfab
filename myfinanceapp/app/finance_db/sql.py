"""SQL snippets and constants shared by the database methods."""
import logging


#: Schema revision, written to PRAGMA user_version after init_database() runs.
#: Bump it when adding a migration so a database can report what it has applied.
SCHEMA_VERSION = 19
#: What an expense was for when it is not the usual spending (schema 19): the
#: key stored in transactions.occasion, and its label. NULL = usual spending.
#: The web labels are in frontend/src/lib/occasions.ts.
OCCASIONS = {'holiday': 'Holiday', 'family': 'Friends & family'}
#: The oldest schema init_database() still opens. The upgrades from older ones
#: were removed in 2.61.0; such a database is refused rather than half-upgraded.
OLDEST_SCHEMA = 18
OLD_DATABASE = ("This database is from an older MyFinance and can no longer be opened. "
                "Restore a backup made with version 2.48.0 or later.")


#: Ledger rows whose payee the app writes rather than a person: the cash legs of
#: investment trades and both legs of a debt payment. Their "payee" is a holding
#: or creditor name, and recipient management leaves them alone.
_APP_WRITTEN_ROW_IDS = """
    SELECT linked_transaction_id FROM investment_transactions WHERE linked_transaction_id IS NOT NULL
    UNION SELECT gain_transaction_id FROM investment_transactions WHERE gain_transaction_id IS NOT NULL
    UNION SELECT transaction_id FROM debt_payments WHERE transaction_id IS NOT NULL
    UNION SELECT principal_transaction_id FROM debt_payments WHERE principal_transaction_id IS NOT NULL
"""

#: Subcategories only the app files rows under: picking one by hand writes a row
#: with no loan payment or trade behind it. The Debt category itself stays open,
#: because bank fees and credit cards live there next to each loan's subcategory.
#: The ledger rows of loan payments: the interest row and the capital row.
_LOAN_PAYMENT_ROW_IDS = """SELECT transaction_id FROM debt_payments WHERE transaction_id IS NOT NULL
    UNION SELECT principal_transaction_id FROM debt_payments
           WHERE principal_transaction_id IS NOT NULL"""

_APP_OWNED_SUBTYPE_IDS = """
    SELECT ts.id FROM transaction_subtypes ts
      JOIN transaction_types tt ON tt.id = ts.type_id
     WHERE tt.name IN ('Debt Interest', 'Debt Principal')
        OR (tt.name = 'Investments' AND ts.name IN ('Securities Purchase', 'Securities Sale'))
        OR (tt.name = 'Investment Income'
            AND ts.name IN ('Dividends', 'Realised Gain', 'Sale Proceeds'))
        OR (tt.name = 'Debt' AND (ts.name IN (SELECT name FROM debts)
                                  OR ts.name IN (SELECT name || ' (extra)' FROM debts)))
"""

#: Categories the app looks up by name: renaming or deleting one would make it
#: create a new one at its next use, leaving the old rows under the renamed
#: copy. "Transfer" is the one whose rows go between two of your accounts.
_APP_MANAGED_TYPE_NAMES = ('Investments', 'Investment Income', 'Debt Interest',
                           'Debt Principal', 'Transfer')

#: Seeded by older versions and never written by the app any more; removed at
#: start while nothing uses them. (category, subcategory)
_RETIRED_SUBTYPES = (
    ('Investments', 'Investment Fees'),       # trade fees are part of the trade
    ('Investments', 'Trading Costs'),
    ('Investment Income', 'Sale Proceeds'),   # sales before the gain split
    ('Investment Income', 'Rental Income'),
    ('Envelope', 'Savings Goal'),             # envelopes write no transactions
    ('Debt', 'Mortgage'),                     # a loan payment reduces its loan:
    ('Debt', 'Loan Payment'),                 # the Loan payment entry does that
)

#: What only the loan payment or trade behind a ledger row may change. These
#: columns decide the cash and the category, so editing them on the row alone
#: moves the money without moving the loan or the position.
_LOCKED_ROW_COLUMNS = {
    'account_id', 'transaction_date', 'amount', 'currency', 'type_id', 'subtype_id',
    'confirmed', 'is_historical', 'is_transfer', 'transfer_account_id',
    'transfer_amount', 'linked_transfer_id', 'refund_of_id',
}

#: Refunds saved with no owner, on an account of someone other than the owner of
#: the expense. Refunds used not to inherit that owner, so they lowered the wrong
#: person's spending. A refund with an owner of its own was chosen, and stays out.
REFUNDS_MISSING_OWNER = """
    SELECT r.id, r.transaction_date, r.amount, r.destinataire,
           COALESCE(e.owner_id, ea.owner_id) AS expense_owner_id, o.name AS expense_owner
      FROM transactions r
      JOIN transactions e ON e.id = r.refund_of_id
      JOIN accounts ea ON ea.id = e.account_id
      JOIN accounts ra ON ra.id = r.account_id
      JOIN owners o ON o.id = COALESCE(e.owner_id, ea.owner_id)
     WHERE r.owner_id IS NULL
       AND COALESCE(e.owner_id, ea.owner_id) != ra.owner_id
     ORDER BY r.transaction_date, r.id
"""

_CATEGORY_OF_T = "(SELECT category FROM transaction_types WHERE id = t.type_id)"

#: Investment accounts with no holdings, such as a gold account fed by
#: transfers. There is no portfolio to price, so their balance is their ledger.
#: How many transactions are in an account `a`, its own rows and the old
#: single-row transfers into it, plus its holdings: what its currency is fixed by.
_ACCOUNT_USE = """(
    (SELECT COUNT(*) FROM transactions t WHERE t.account_id = a.id OR t.transfer_account_id = a.id)
    + (SELECT COUNT(*) FROM investment_holdings h WHERE h.account_id = a.id))"""

_HOLDINGLESS_INVESTMENT_ACCOUNTS = """
    SELECT a.id FROM accounts a
     WHERE a.account_type = 'investment'
       AND NOT EXISTS (SELECT 1 FROM investment_holdings h WHERE h.account_id = a.id)
"""

#: The cash leg of each buy recorded on the Investments page.
_INVESTED_BUY = """t.id IN (SELECT linked_transaction_id FROM investment_transactions
                             WHERE transaction_type = 'buy'
                               AND linked_transaction_id IS NOT NULL)"""

#: Money moved from outside into an investment account without holdings. Such
#: an account records no buys, so the transfer is the investment. Accounts with
#: holdings are left out: their buys are counted, and the transfer that funded
#: them would count the same money twice.
#: The IS NOT NULL keeps it false rather than NULL for a row with no transfer
#: account, so that NOT (...) around it still holds.
_INVESTED_TRANSFER = f"""(t.transfer_account_id IS NOT NULL
    AND t.amount < 0
    AND {_CATEGORY_OF_T} = 'transfer'
    AND t.transfer_account_id IN ({_HOLDINGLESS_INVESTMENT_ACCOUNTS})
    AND t.account_id NOT IN (SELECT id FROM accounts WHERE account_type = 'investment'))"""

#: What Monthly Invested adds up.
_INVESTED = f"({_INVESTED_BUY}) OR {_INVESTED_TRANSFER}"

#: The reverse of _INVESTED_TRANSFER: money moved out of an investment account
#: without holdings to an account outside investments, e.g. gold sold back.
_DIVESTED_TRANSFER = f"""(t.transfer_account_id IS NOT NULL
    AND t.amount < 0
    AND {_CATEGORY_OF_T} = 'transfer'
    AND t.account_id IN ({_HOLDINGLESS_INVESTMENT_ACCOUNTS})
    AND t.transfer_account_id NOT IN (SELECT id FROM accounts WHERE account_type = 'investment'))"""

#: Which transactions `t` each dashboard card counts, so a click on a card can
#: list exactly them. Income and expenses go by category, as every total in the
#: app (utils.income_and_expense): a refund is listed with the expenses it
#: lowers, and investing is never an expense.
#: Ledger rows written by investment trades: the cash leg and a sale's gain row.
#: Add " AND holding_id = ?" for one holding's.
_TRADE_ROW_IDS = """SELECT row_id FROM (
        SELECT linked_transaction_id AS row_id, holding_id FROM investment_transactions
        UNION ALL
        SELECT gain_transaction_id, holding_id FROM investment_transactions)
    WHERE row_id IS NOT NULL"""

FLOW_CLAUSES = {
    'income': f"{_CATEGORY_OF_T} = 'income'",
    'expense': f"{_CATEGORY_OF_T} = 'expense'",
    # Savings are income minus expenses. Investing is one use of what was
    # saved, not something taken out of it: it leaves net worth unchanged.
    'savings': f"{_CATEGORY_OF_T} IN ('income', 'expense')",
    'invested': _INVESTED,
    # Taken back out of investments; with sales, what makes investing net.
    'divested': _DIVESTED_TRANSFER,
    # Money sent towards investments that Monthly Invested does not count:
    # transfers into an investment account with holdings or its cash account,
    # and anything filed under the Investments category by hand. Trade legs are
    # left out.
    'investment_transfers': f"""t.amount < 0
        AND {_CATEGORY_OF_T} = 'transfer'
        AND NOT ({_INVESTED_TRANSFER})
        AND t.id NOT IN (SELECT linked_transaction_id FROM investment_transactions
                          WHERE linked_transaction_id IS NOT NULL
                         UNION SELECT gain_transaction_id FROM investment_transactions
                          WHERE gain_transaction_id IS NOT NULL)
        AND (t.transfer_account_id IN (SELECT id FROM accounts WHERE account_type = 'investment')
             OR t.transfer_account_id IN (SELECT linked_account_id FROM accounts
                                           WHERE account_type = 'investment'
                                             AND linked_account_id IS NOT NULL)
             OR (SELECT name FROM transaction_types WHERE id = t.type_id) = 'Investments')""",
    # What was paid back on loans (2.43.0): the capital rows of loan payments,
    # which leave the accounts without being spent.
    'loan_repaid': f"""t.amount < 0
        AND {_CATEGORY_OF_T} = 'transfer'
        AND t.id IN (SELECT principal_transaction_id FROM debt_payments
                      WHERE principal_transaction_id IS NOT NULL
                     UNION SELECT transaction_id FROM debt_payments
                      WHERE transaction_id IS NOT NULL)""",
}

#: The price per share of holding `h`'s latest purchase, on or before {on}.
#: A holding with no market price (a fund Yahoo does not cover, life
#: insurance) is valued at it: each buy records the units bought and at what
#: price, so the latest one is the most recent real price. It used to be the
#: average cost of every buy, which always showed no gain at all.
#: Used by every valuation: the account balance, get_investment_holdings
#: (Investments page, summary), the net worth trend; portfolio.py does the
#: same in Python.
_LAST_BUY_PRICE = """(SELECT lb.price_per_share FROM investment_transactions lb
     WHERE lb.holding_id = h.id AND lb.transaction_type = 'buy'
       AND lb.price_per_share > 0 AND lb.transaction_date <= {on}
     ORDER BY lb.transaction_date DESC, lb.id DESC LIMIT 1)"""
_LAST_BUY_DATE = _LAST_BUY_PRICE.replace("SELECT lb.price_per_share", "SELECT lb.transaction_date")
#: Today's valuation takes every purchase, whatever its date.
_LATEST_BUY_PRICE = _LAST_BUY_PRICE.format(on="'9999-12-31'")
_LATEST_BUY_DATE = _LAST_BUY_DATE.format(on="'9999-12-31'")
#: Except a bond (in practice a fonds euros or similar line entered as
#: "1 bond = the amount paid" per payment): its purchases have no common unit
#: price, so it is worth what was paid for what is held, fees included. 2.20.0
#: valued it at the latest payment times the number of payments.
_BOND_COST_PRICE = """(SUM(CASE WHEN {t}.transaction_type = 'buy'
                              THEN {t}.total_amount + COALESCE({t}.fees, 0) ELSE 0 END)
     / NULLIF(SUM(CASE WHEN {t}.transaction_type = 'buy' THEN {t}.shares ELSE 0 END), 0))"""

#: Balance of account `a` from its own ledger, as recalculate_all_balances()
#: would rebuild it: opening balance plus confirmed transactions since the
#: opening date, plus legacy single-entry transfers into it.
_LEDGER_BALANCE = """ROUND(COALESCE(a.opening_balance, 0)
      + COALESCE((
    SELECT SUM(t.amount)
    FROM transactions t
    WHERE t.account_id = a.id
      AND t.confirmed = 1
      AND (a.opening_date IS NULL
           OR t.transaction_date >= a.opening_date)
), 0)
      + COALESCE((
    -- Legacy single-entry transfers: one row debits the
    -- source and is expected to credit the destination,
    -- with no mirror row of its own. recalculate_all_balances()
    -- applies that credit, so the check must too — otherwise
    -- every pre-double-entry transfer looks like drift.
    SELECT SUM(ABS(t.amount))
    FROM transactions t
    WHERE t.transfer_account_id = a.id
      AND t.is_transfer = 1
      AND t.confirmed = 1
      AND t.linked_transfer_id IS NULL
      AND COALESCE(t.is_historical, 0) = 0
      AND (a.opening_date IS NULL
           OR t.transaction_date >= a.opening_date)
), 0), 2)"""

#: The ledger balance at the end of a day: both sums stop at that day, given
#: twice as a parameter (bank statement checks).
_LEDGER_BALANCE_ON = _LEDGER_BALANCE.replace("""           OR t.transaction_date >= a.opening_date)
)""", """           OR t.transaction_date >= a.opening_date)
      AND t.transaction_date <= ?
)""")
assert _LEDGER_BALANCE_ON.count("t.transaction_date <= ?") == 2

#: The ledger balance as a rebuild leaves it: rows flagged historical do not count.
_REBUILT_BALANCE = _LEDGER_BALANCE.replace("""    WHERE t.account_id = a.id
      AND t.confirmed = 1
""", """    WHERE t.account_id = a.id
      AND t.confirmed = 1
      AND COALESCE(t.is_historical, 0) = 0
""")

#: A transaction `t` whose payee is a recipient someone typed. Transfers are out
#: too: their payee is one of your own account names.
_PAYEE_ROW = f"""(
    TRIM(COALESCE(t.destinataire, '')) != ''
    AND COALESCE(t.is_transfer, 0) = 0
    AND t.transfer_account_id IS NULL
    AND t.linked_transfer_id IS NULL
    AND t.id NOT IN ({_APP_WRITTEN_ROW_IDS})
)"""

# Suppress yfinance error logging for 404s (symbol not found).
# These are expected errors when symbols don't exist and are handled gracefully.
# Configuring the logger by name does not import yfinance.
yf_logger = logging.getLogger('yfinance')
yf_logger.setLevel(logging.CRITICAL)
