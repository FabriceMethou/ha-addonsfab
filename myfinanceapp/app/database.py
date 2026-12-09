"""
Finance Tracker - Database Layer
Handles all database operations using SQLite
"""
import sqlite3
import logging
from datetime import datetime
from typing import Optional, List, Dict, Any, Tuple
import json
from pathlib import Path
import time
from bisect import bisect_right

import paths
from utils import normalise_recipient
from contextlib import contextmanager
from functools import wraps

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

#: Schema revision, written to PRAGMA user_version after _init_database() runs.
#: Bump it when adding a migration so a database can report what it has applied.
SCHEMA_VERSION = 18


def parse_alert_levels(raw) -> List[int]:
    """A budget's own alert levels, in percent: sorted, positive, no repeats."""
    if raw is None or raw == '':
        return []
    if isinstance(raw, str):
        try:
            raw = json.loads(raw)
        except ValueError:
            return []
    if not isinstance(raw, (list, tuple)):
        return []
    levels = set()
    for value in raw:
        try:
            level = int(round(float(value)))
        except (TypeError, ValueError):
            continue
        if level > 0:
            levels.add(level)
    return sorted(levels)


def dump_alert_levels(raw) -> Optional[str]:
    """What is stored for a budget's alert levels: a JSON list, or NULL for none."""
    levels = parse_alert_levels(raw)
    return json.dumps(levels) if levels else None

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


# ==================== CUSTOM EXCEPTIONS ====================
class DatabaseError(Exception):
    """Base exception for database operations."""
    pass


class DatabaseConnectionError(DatabaseError):
    """Connection to database failed."""
    pass


class DatabaseIntegrityError(DatabaseError):
    """Database integrity constraint violated."""
    pass


class RecordInUseError(DatabaseError):
    """A record cannot be deleted while other rows still refer to it."""
    pass


# ==================== GENERIC CRUD CLASS ====================
class SimpleCRUD:
    """
    Generic CRUD operations for simple name-based tables.

    This class eliminates code duplication for tables that follow the pattern:
    - Single name column
    - Simple get/add/delete operations
    - Foreign key checks before deletion

    Usage:
        bank_crud = SimpleCRUD(db, 'banks', {'accounts': 'bank_id'})
        banks = bank_crud.get_all()
        bank_id = bank_crud.add('Deutsche Bank')
        success = bank_crud.delete(bank_id)
    """

    def __init__(self, db_instance, table_name: str, foreign_key_checks: Dict[str, str] = None):
        """
        Initialize CRUD helper for a specific table.

        Args:
            db_instance: Reference to FinanceDatabase instance
            table_name: Name of the database table
            foreign_key_checks: Dict of {table: column} to check before delete
                               e.g., {'accounts': 'bank_id'} checks if any accounts reference this bank
        """
        self.db = db_instance
        self.table = table_name
        self.fk_checks = foreign_key_checks or {}

    def get_all(self) -> List[Dict[str, Any]]:
        """Get all records from the table, ordered by name."""
        try:
            with self.db.db_connection(commit=False) as conn:
                cursor = conn.cursor()
                cursor.execute(f"SELECT * FROM {self.table} ORDER BY name")
                rows = cursor.fetchall()
                logger.debug(f"Retrieved {len(rows)} records from {self.table}")
                return [dict(row) for row in rows]
        except DatabaseError as e:
            logger.error(f"Failed to retrieve {self.table}: {e}")
            raise

    def add(self, name: str) -> int:
        """
        Add a new record.

        Args:
            name: Name of the new record

        Returns:
            The ID of the newly created record

        Raises:
            DatabaseIntegrityError: If name already exists
        """
        try:
            with self.db.db_connection(commit=True) as conn:
                cursor = conn.cursor()
                cursor.execute(f"INSERT INTO {self.table} (name) VALUES (?)", (name,))
                item_id = cursor.lastrowid
                logger.info(f"Added {self.table}: {name} (ID: {item_id})")
                return item_id
        except DatabaseIntegrityError as e:
            logger.error(f"{self.table.capitalize()} creation failed - duplicate name: {name}")
            raise DatabaseIntegrityError(f"{self.table.capitalize()} '{name}' already exists") from e
        except DatabaseError as e:
            logger.error(f"Failed to add {self.table}: {e}")
            raise

    def update(self, item_id: int, name: str) -> bool:
        """
        Update a record's name.

        Args:
            item_id: ID of the record to update
            name: New name for the record

        Returns:
            True if updated successfully, False if not found

        Raises:
            DatabaseIntegrityError: If name already exists
        """
        try:
            with self.db.db_connection(commit=True) as conn:
                cursor = conn.cursor()
                cursor.execute(
                    f"UPDATE {self.table} SET name = ? WHERE id = ?",
                    (name, item_id)
                )
                success = cursor.rowcount > 0
                if success:
                    logger.info(f"Updated {self.table} {item_id}: {name}")
                else:
                    logger.warning(f"{self.table.capitalize()} {item_id} not found")
                return success
        except DatabaseIntegrityError as e:
            logger.error(f"{self.table.capitalize()} update failed - duplicate name: {name}")
            raise DatabaseIntegrityError(f"{self.table.capitalize()} '{name}' already exists") from e
        except DatabaseError as e:
            logger.error(f"Failed to update {self.table} {item_id}: {e}")
            raise

    def delete(self, item_id: int) -> bool:
        """
        Delete a record if not referenced by foreign keys.

        Args:
            item_id: ID of the record to delete

        Returns:
            True if deleted, False if record is in use or not found
        """
        try:
            with self.db.db_connection(commit=True) as conn:
                cursor = conn.cursor()

                # Check foreign key constraints
                for check_table, check_column in self.fk_checks.items():
                    cursor.execute(
                        f"SELECT COUNT(*) FROM {check_table} WHERE {check_column} = ?",
                        (item_id,)
                    )
                    if cursor.fetchone()[0] > 0:
                        logger.warning(
                            f"Cannot delete {self.table} {item_id} - "
                            f"has associated records in {check_table}"
                        )
                        return False

                cursor.execute(f"DELETE FROM {self.table} WHERE id = ?", (item_id,))
                success = cursor.rowcount > 0
                if success:
                    logger.info(f"Deleted {self.table} {item_id}")
                else:
                    logger.warning(f"{self.table.capitalize()} {item_id} not found")
                return success
        except DatabaseError as e:
            logger.error(f"Failed to delete {self.table} {item_id}: {e}")
            raise


class RateBook:
    """Converts amounts at the rate of their own date.

    A transaction is converted at the rate of its date: the latest recorded
    on or before it (the ECB publishes nothing on weekends and holidays), the
    oldest one for a date before the history starts, and the currency's
    current rate when it has no history. A balance is converted at today's
    rate: `on=None`. Read once per request (FinanceDatabase.get_rate_book):
    reading the rates for every amount made reports slower with each year.

    A currency with no rate at all is counted 1:1, as it always was, but now
    with a warning in the log: silently, 1,000 NOK were 1,000 EUR.
    """

    def __init__(self, current: Dict[str, float],
                 history: Dict[str, Tuple[List[str], List[float]]]):
        self.current = current
        self.history = history
        self._warned = set()

    def rate(self, code: Optional[str], on: Optional[str] = None) -> float:
        """What one unit of `code` is worth in EUR on the date `on`, or today."""
        if on:
            dates, values = self.history.get(code) or ((), ())
            if dates:
                return values[max(bisect_right(dates, str(on)[:10]) - 1, 0)]
        if code in self.current:
            return self.current[code]
        if code not in self._warned:
            self._warned.add(code)
            logger.warning(f"No exchange rate for {code!r}: its amounts are counted 1:1")
        return 1.0

    def convert(self, amount: float, from_currency: Optional[str], to_currency: str,
                on: Optional[str] = None) -> float:
        if from_currency == to_currency or not amount:
            return amount
        return amount * self.rate(from_currency, on) / self.rate(to_currency, on)


class FinanceDatabase:
    """Handle all database operations for Finance Tracker."""

    def __init__(self, db_path: str = None):
        """Initialize database connection.

        db_path defaults to the absolute path from paths.py — never a
        cwd-relative one, which would put the database wherever the process
        happened to be started.
        """
        if db_path is None:
            db_path = str(paths.DB_PATH)

        # Ensure data directory exists
        Path(db_path).parent.mkdir(parents=True, exist_ok=True)

        self.db_path = db_path
        self._init_database()

        # Initialize CRUD helpers for simple tables
        self._bank_crud = SimpleCRUD(self, 'banks', {'accounts': 'bank_id'})
        self._owner_crud = SimpleCRUD(self, 'owners', {'accounts': 'owner_id'})

        logger.info(f"Database initialized at {db_path}")

    def _check_table_exists(self, cursor, table_name: str) -> bool:
        """Check if a table exists."""
        cursor.execute(
            "SELECT name FROM sqlite_master WHERE type='table' AND name=?",
            (table_name,)
        )
        return cursor.fetchone() is not None

    def _get_connection(self):
        """Get database connection."""
        conn = sqlite3.connect(self.db_path, timeout=30.0)  # Increased timeout for concurrent access
        conn.row_factory = sqlite3.Row
        # Enable WAL mode and set busy timeout for better concurrency
        conn.execute("PRAGMA journal_mode=WAL")
        conn.execute("PRAGMA busy_timeout=30000")  # 30 second timeout
        # SQLite ignores every FOREIGN KEY and ON DELETE CASCADE in the schema
        # unless this is set, per connection, before any transaction starts.
        conn.execute("PRAGMA foreign_keys=ON")
        return conn

    @contextmanager
    def db_connection(self, commit: bool = True):
        """
        Context manager for database connections with automatic cleanup and error handling.

        Usage:
            with self.db_connection() as conn:
                cursor = conn.cursor()
                cursor.execute("SELECT * FROM accounts")
                return [dict(row) for row in cursor.fetchall()]

        Args:
            commit: Whether to commit changes on success (default True)

        Yields:
            sqlite3.Connection: Database connection

        Raises:
            DatabaseConnectionError: If connection fails
            DatabaseError: If query execution fails
        """
        conn = None
        try:
            conn = self._get_connection()
            yield conn
            if commit:
                conn.commit()
        except sqlite3.OperationalError as e:
            if conn:
                conn.rollback()
            logger.error(f"Database operational error: {e}")
            raise DatabaseConnectionError(f"Database connection failed: {e}") from e
        except sqlite3.IntegrityError as e:
            if conn:
                conn.rollback()
            logger.error(f"Database integrity error: {e}")
            raise DatabaseIntegrityError(f"Data integrity violation: {e}") from e
        except sqlite3.Error as e:
            if conn:
                conn.rollback()
            logger.error(f"Database error: {e}")
            raise DatabaseError(f"Database operation failed: {e}") from e
        except Exception:
            # Not a database failure — application-level errors such as the
            # ValueError raised for an unknown transaction type. Roll back, but
            # let the original exception through: the API routers catch
            # ValueError to answer 400, and wrapping it would turn those into 500.
            if conn:
                conn.rollback()
            raise
        finally:
            if conn:
                conn.close()

    def _safe_update(
        self,
        table: str,
        item_id: int,
        updates: Dict[str, Any],
        allowed_columns: set,
        id_column: str = 'id'
    ) -> bool:
        """
        Perform a safe update with column whitelisting to prevent SQL injection.

        Args:
            table: Name of the table to update
            item_id: ID of the record to update
            updates: Dictionary of column names and new values
            allowed_columns: Set of allowed column names
            id_column: Name of the ID column (default: 'id')

        Returns:
            True if update succeeded, False otherwise

        Raises:
            ValueError: If invalid column names are provided
            DatabaseError: If update fails
        """
        # Validate all keys are allowed
        invalid_keys = set(updates.keys()) - allowed_columns
        if invalid_keys:
            raise ValueError(f"Invalid columns for {table} update: {invalid_keys}")

        if not updates:
            raise ValueError(f"No valid updates provided for {table}")

        try:
            with self.db_connection(commit=True) as conn:
                cursor = conn.cursor()
                set_clause = ", ".join([f"{key} = ?" for key in updates.keys()])
                values = list(updates.values()) + [item_id]

                cursor.execute(
                    f"UPDATE {table} SET {set_clause} WHERE {id_column} = ?",
                    values
                )

                success = cursor.rowcount > 0
                if success:
                    logger.info(f"Updated {table} {item_id}: {list(updates.keys())}")
                else:
                    logger.warning(f"{table.capitalize()} {item_id} not found for update")
                return success
        except DatabaseError as e:
            logger.error(f"Failed to update {table} {item_id}: {e}")
            raise

    def _init_database(self):
        """Create database tables if they don't exist."""
        conn = self._get_connection()
        try:
            cursor = conn.cursor()

            # Enable WAL mode for better concurrency
            cursor.execute("PRAGMA journal_mode=WAL")
            cursor.execute("PRAGMA busy_timeout=30000")  # 30 second timeout

            # Banks table
            cursor.execute("""
                CREATE TABLE IF NOT EXISTS banks (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    name TEXT NOT NULL UNIQUE,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                )
            """)

            # Owners table
            cursor.execute("""
                CREATE TABLE IF NOT EXISTS owners (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    name TEXT NOT NULL UNIQUE,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                )
            """)

            # Currencies table
            cursor.execute("""
                CREATE TABLE IF NOT EXISTS currencies (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    code TEXT NOT NULL UNIQUE,
                    name TEXT NOT NULL,
                    symbol TEXT,
                    exchange_rate_to_eur REAL NOT NULL DEFAULT 1.0,
                    is_active BOOLEAN DEFAULT 1,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                )
            """)

            # Insert default currencies if table is empty
            cursor.execute("SELECT COUNT(*) as count FROM currencies")
            if cursor.fetchone()['count'] == 0:
                default_currencies = [
                    ('EUR', 'Euro', '€', 1.0, 1),
                    ('SEK', 'Swedish Krona', 'kr', 0.088, 1),  # ~11.4 SEK = 1 EUR
                    ('DKK', 'Danish Krone', 'kr', 0.134, 1),  # ~7.5 DKK = 1 EUR
                ]
                cursor.executemany("""
                    INSERT INTO currencies (code, name, symbol, exchange_rate_to_eur, is_active)
                    VALUES (?, ?, ?, ?, ?)
                """, default_currencies)

            # Bank statement import profiles.
            # The CSV parser only knew two layouts, hard-coded and detected from
            # their header row. A profile records, once per bank, which of its
            # columns hold the date, amount and description — so any bank's
            # export can be imported without touching the code.
            cursor.execute("""
                CREATE TABLE IF NOT EXISTS import_profiles (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    name TEXT NOT NULL UNIQUE,
                    -- Sorted, joined header row: how a returning file is recognised.
                    header_signature TEXT NOT NULL,
                    -- JSON {our_field: their_column}
                    column_map TEXT NOT NULL,
                    -- 'european' (1.234,56) or 'us' (1,234.56)
                    amount_format TEXT NOT NULL DEFAULT 'european',
                    -- strptime pattern, or NULL to try the known formats
                    date_format TEXT,
                    -- Some banks export outgoing amounts unsigned.
                    invert_amount BOOLEAN DEFAULT 0,
                    -- Optional JSON {column: [accepted values]} row filter
                    row_filter TEXT,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                )
            """)

            # Exchange rate history.
            # currencies.exchange_rate_to_eur holds a single current rate, so
            # every report converted last year's transactions at today's rate.
            # Each row here is the rate that took effect on a given date.
            cursor.execute("""
                CREATE TABLE IF NOT EXISTS exchange_rate_history (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    code TEXT NOT NULL,
                    rate_to_eur REAL NOT NULL,
                    effective_date DATE NOT NULL,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    FOREIGN KEY (code) REFERENCES currencies(code),
                    UNIQUE(code, effective_date)
                )
            """)

            # Accounts table
            cursor.execute("""
                CREATE TABLE IF NOT EXISTS accounts (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    bank_id INTEGER,
                    name TEXT NOT NULL,
                    account_type TEXT NOT NULL CHECK(account_type IN ('cash', 'investment', 'savings', 'checking')),
                    currency TEXT NOT NULL,
                    owner_id INTEGER NOT NULL,
                    opening_date DATE,
                    balance REAL DEFAULT 0,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    FOREIGN KEY (bank_id) REFERENCES banks(id),
                    FOREIGN KEY (owner_id) REFERENCES owners(id),
                    FOREIGN KEY (currency) REFERENCES currencies(code)
                )
            """)

            # Transaction types
            cursor.execute("""
                CREATE TABLE IF NOT EXISTS transaction_types (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    name TEXT NOT NULL UNIQUE,
                    category TEXT NOT NULL CHECK(category IN ('income', 'expense', 'transfer')),
                    icon TEXT,
                    color TEXT,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                )
            """)

            # Transaction subtypes
            cursor.execute("""
                CREATE TABLE IF NOT EXISTS transaction_subtypes (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    type_id INTEGER NOT NULL,
                    name TEXT NOT NULL,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    FOREIGN KEY (type_id) REFERENCES transaction_types(id) ON DELETE CASCADE,
                    UNIQUE(type_id, name)
                )
            """)

            # Transactions table
            cursor.execute("""
                CREATE TABLE IF NOT EXISTS transactions (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    account_id INTEGER NOT NULL,
                    transaction_date DATE NOT NULL,
                    due_date DATE,
                    amount REAL NOT NULL,
                    currency TEXT NOT NULL,
                    description TEXT,
                    destinataire TEXT NOT NULL,
                    type_id INTEGER NOT NULL,
                    subtype_id INTEGER NOT NULL,
                    tags TEXT,
                    transfer_account_id INTEGER,
                    is_transfer BOOLEAN DEFAULT 0,
                    linked_transfer_id INTEGER,
                    is_duplicate_flag BOOLEAN DEFAULT 0,
                    recurring_template_id INTEGER,
                    confirmed BOOLEAN DEFAULT 1,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    transfer_amount REAL,
                    FOREIGN KEY (account_id) REFERENCES accounts(id),
                    FOREIGN KEY (type_id) REFERENCES transaction_types(id),
                    FOREIGN KEY (subtype_id) REFERENCES transaction_subtypes(id),
                    FOREIGN KEY (transfer_account_id) REFERENCES accounts(id),
                    FOREIGN KEY (linked_transfer_id) REFERENCES transactions(id)
                )
            """)


            # Envelopes (Savings Goals)
            cursor.execute("""   
                CREATE TABLE IF NOT EXISTS envelopes (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    name TEXT NOT NULL,
                    description TEXT,
                    target_amount REAL NOT NULL,
                    current_amount REAL DEFAULT 0,
                    deadline DATE,
                    color TEXT DEFAULT '#4ECDC4',
                    is_active BOOLEAN DEFAULT 1,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                )
            """)

            # Envelope Transactions (Money Allocations)
            cursor.execute("""
                CREATE TABLE IF NOT EXISTS envelope_transactions (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    envelope_id INTEGER NOT NULL,
                    transaction_date DATE NOT NULL,
                    amount REAL NOT NULL,
                    account_id INTEGER,
                    description TEXT,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    FOREIGN KEY (envelope_id) REFERENCES envelopes(id) ON DELETE CASCADE,
                    FOREIGN KEY (account_id) REFERENCES accounts(id)
                )
            """)

            # Migration: add transaction_id to envelope_transactions.
            # Guarded like every other migration below rather than wrapped in a
            # bare except: swallowing all exceptions made "column already exists"
            # indistinguishable from a full disk or a locked database.
            cursor.execute("PRAGMA table_info(envelope_transactions)")
            columns = [col[1] for col in cursor.fetchall()]
            if 'transaction_id' not in columns:
                cursor.execute("ALTER TABLE envelope_transactions ADD COLUMN transaction_id INTEGER REFERENCES transactions(id)")
                logger.info("Added transaction_id column to envelope_transactions table")

            # Savings goals (2.42.0, schema 14). A goal's entries:
            # kind = start (what it held before entries were kept), manual,
            # auto (the monthly put-aside) or spent (a purchase paid from it).
            if 'kind' not in columns:
                cursor.execute("ALTER TABLE envelope_transactions ADD COLUMN kind TEXT NOT NULL DEFAULT 'manual'")
            # A move between accounts (2.43.1, schema 15) is two entries of kind
            # 'move', out of one account and into another, each naming the other.
            if 'moved_with' not in columns:
                cursor.execute("ALTER TABLE envelope_transactions ADD COLUMN moved_with INTEGER")
            cursor.execute("PRAGMA table_info(envelopes)")
            goal_columns = [col[1] for col in cursor.fetchall()]
            for column, definition in (
                # Whose goal (NULL: both); its currency, that of the accounts
                # it is kept on.
                ('owner_id', "INTEGER REFERENCES owners(id) ON DELETE SET NULL"),
                ('currency', "TEXT NOT NULL DEFAULT 'EUR'"),
                # The plan: put this much aside each month (NULL: what the
                # deadline needs), by hand or automatically on `day`, on
                # `account_id`; a reminder on `day` when it was not done.
                ('monthly_amount', "REAL"),
                ('auto_put_aside', "INTEGER NOT NULL DEFAULT 0"),
                ('reminder', "INTEGER NOT NULL DEFAULT 0"),
                ('day', "INTEGER NOT NULL DEFAULT 1"),
                ('account_id', "INTEGER REFERENCES accounts(id) ON DELETE SET NULL"),
                # 2.45.0 (schema 17): 'save' earmarks money on an account;
                # 'invest' follows the buys on one investment account
                # (`account_id`) against `monthly_amount`, with no entries.
                # `expected_return`: a yearly % for the projection.
                # A target_amount of 0 means "no target, keep going".
                ('kind', "TEXT NOT NULL DEFAULT 'save'"),
                ('expected_return', "REAL"),
            ):
                if column not in goal_columns:
                    cursor.execute(f"ALTER TABLE envelopes ADD COLUMN {column} {definition}")
            # current_amount used to be a counter of its own, which an edit
            # could set apart from the entries. What it held beyond them
            # becomes a "Starting amount" entry, so nothing is lost and the
            # triggers below keep the two equal from now on.
            cursor.execute("""
                INSERT INTO envelope_transactions
                    (envelope_id, transaction_date, amount, account_id, description, kind)
                SELECT e.id, DATE(COALESCE(e.created_at, CURRENT_TIMESTAMP)),
                       ROUND(e.current_amount - COALESCE(s.total, 0), 2), NULL,
                       'Starting amount', 'start'
                  FROM envelopes e
                  LEFT JOIN (SELECT envelope_id, SUM(amount) AS total
                               FROM envelope_transactions GROUP BY envelope_id) s
                         ON s.envelope_id = e.id
                 WHERE ABS(COALESCE(e.current_amount, 0) - COALESCE(s.total, 0)) > 0.005
            """)
            if cursor.rowcount:
                logger.info(f"Kept {cursor.rowcount} savings goal amount(s) as a starting amount")
            # The saved amount is the sum of the entries, whatever writes them.
            for event, row in (('INSERT', 'NEW'), ('UPDATE', 'NEW'), ('DELETE', 'OLD')):
                cursor.execute(f"""
                    CREATE TRIGGER IF NOT EXISTS goal_saved_after_{event.lower()}
                    AFTER {event} ON envelope_transactions
                    BEGIN
                        UPDATE envelopes
                           SET current_amount = ROUND(COALESCE((
                                   SELECT SUM(amount) FROM envelope_transactions
                                    WHERE envelope_id = {row}.envelope_id), 0), 2)
                         WHERE id = {row}.envelope_id;
                    END
                """)
            cursor.execute("""
                CREATE TRIGGER IF NOT EXISTS goal_saved_after_move
                AFTER UPDATE OF envelope_id ON envelope_transactions
                BEGIN
                    UPDATE envelopes
                       SET current_amount = ROUND(COALESCE((
                               SELECT SUM(amount) FROM envelope_transactions
                                WHERE envelope_id = OLD.envelope_id), 0), 2)
                     WHERE id = OLD.envelope_id;
                END
            """)
            # A deleted transaction takes the goal entries linked to it along
            # (deleting a line a goal pointed at used to fail on the foreign
            # key); a deleted account leaves its goal entries without one.
            cursor.execute("""
                CREATE TRIGGER IF NOT EXISTS goal_entries_follow_transaction
                BEFORE DELETE ON transactions
                BEGIN
                    DELETE FROM envelope_transactions WHERE transaction_id = OLD.id;
                END
            """)
            # A purchase paid from a goal: changing its amount changes what it
            # took from the goal.
            cursor.execute("""
                CREATE TRIGGER IF NOT EXISTS goal_spent_follows_amount
                AFTER UPDATE OF amount ON transactions
                BEGIN
                    UPDATE envelope_transactions SET amount = NEW.amount
                     WHERE transaction_id = NEW.id AND kind = 'spent';
                END
            """)
            cursor.execute("""
                CREATE TRIGGER IF NOT EXISTS goal_entries_leave_account
                BEFORE DELETE ON accounts
                BEGIN
                    UPDATE envelope_transactions SET account_id = NULL WHERE account_id = OLD.id;
                    UPDATE envelopes SET account_id = NULL WHERE account_id = OLD.id;
                END
            """)



            # Debt tracking table
            cursor.execute("""
                CREATE TABLE IF NOT EXISTS debts (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    name TEXT NOT NULL,
                    principal_amount REAL NOT NULL,
                    current_balance REAL NOT NULL,
                    interest_rate REAL NOT NULL,
                    interest_type TEXT NOT NULL CHECK(interest_type IN ('simple', 'compound')),
                    monthly_payment REAL NOT NULL,
                    payment_day INTEGER NOT NULL,
                    start_date DATE NOT NULL,
                    linked_account_id INTEGER,
                    currency TEXT NOT NULL DEFAULT 'EUR',
                    is_active BOOLEAN DEFAULT 1,
                    notes TEXT,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    FOREIGN KEY (linked_account_id) REFERENCES accounts(id),
                    FOREIGN KEY (currency) REFERENCES currencies(code)
                )
            """)

            # Debt payments tracking
            cursor.execute("""
                CREATE TABLE IF NOT EXISTS debt_payments (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    debt_id INTEGER NOT NULL,
                    transaction_id INTEGER,
                    payment_date DATE NOT NULL,
                    amount REAL NOT NULL,
                    principal_paid REAL NOT NULL,
                    interest_paid REAL NOT NULL,
                    extra_payment REAL DEFAULT 0,
                    notes TEXT,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    FOREIGN KEY (debt_id) REFERENCES debts(id) ON DELETE CASCADE,
                    FOREIGN KEY (transaction_id) REFERENCES transactions(id)
                )
            """)

            # Budget table
            cursor.execute("""
                CREATE TABLE IF NOT EXISTS budgets (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    type_id INTEGER NOT NULL,
                    owner_id INTEGER,
                    amount REAL NOT NULL,
                    currency TEXT NOT NULL DEFAULT 'EUR',
                    period TEXT DEFAULT 'monthly' CHECK(period IN ('monthly', 'yearly')),
                    start_date DATE NOT NULL,
                    end_date DATE,
                    is_active BOOLEAN DEFAULT 1,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    FOREIGN KEY (type_id) REFERENCES transaction_types(id),
                    FOREIGN KEY (owner_id) REFERENCES owners(id)
                )
            """)

            # Migration: Add currency column to existing budgets table if it doesn't exist
            cursor.execute("PRAGMA table_info(budgets)")
            columns = [col[1] for col in cursor.fetchall()]
            if 'currency' not in columns:
                cursor.execute("ALTER TABLE budgets ADD COLUMN currency TEXT NOT NULL DEFAULT 'EUR'")
            if 'owner_id' not in columns:
                cursor.execute("ALTER TABLE budgets ADD COLUMN owner_id INTEGER REFERENCES owners(id)")
                logger.info("Added owner_id column to budgets table")
            # The budget's own alert levels in percent, as a JSON list, on top
            # of the default warning level and 100%. NULL means none.
            if 'alert_levels' not in columns:
                cursor.execute("ALTER TABLE budgets ADD COLUMN alert_levels TEXT")

            # In-app alerts. One row per budget, period and level reached: the
            # unique key is what stops the same alert coming twice, restarts
            # included. Read state is per login.
            cursor.execute("""
                CREATE TABLE IF NOT EXISTS notifications (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    kind TEXT NOT NULL,
                    budget_id INTEGER REFERENCES budgets(id) ON DELETE CASCADE,
                    period_key TEXT NOT NULL,
                    level INTEGER NOT NULL,
                    title TEXT NOT NULL,
                    message TEXT NOT NULL,
                    link TEXT,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    UNIQUE (kind, budget_id, period_key, level)
                )
            """)
            # When the alert went to Signal (signal_notify.py); NULL = not yet.
            cursor.execute("PRAGMA table_info(notifications)")
            if 'signal_sent_at' not in [col[1] for col in cursor.fetchall()]:
                cursor.execute("ALTER TABLE notifications ADD COLUMN signal_sent_at TIMESTAMP")
            # Notifications the phone app saw from payment apps (Google and
            # Samsung Wallet, Trade Republic), stored as they came. Collected
            # first, to learn their wording before reading them into lines.
            cursor.execute("""
                CREATE TABLE IF NOT EXISTS captured_notifications (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    username TEXT NOT NULL,
                    device_key_id INTEGER,
                    package TEXT NOT NULL,
                    title TEXT,
                    text TEXT,
                    big_text TEXT,
                    sub_text TEXT,
                    posted_at TIMESTAMP NOT NULL,
                    phone_key TEXT NOT NULL,
                    received_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    UNIQUE (username, phone_key)
                )
            """)
            # What each collected notification proposes (2.44.0, schema 16):
            # a line waiting for review, then added, skipped, already entered,
            # dropped (a security check, not a payment) or merged into another
            # app's report of the same payment. phone_payments.py.
            cursor.execute("""
                CREATE TABLE IF NOT EXISTS phone_proposals (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    notification_id INTEGER NOT NULL UNIQUE
                        REFERENCES captured_notifications(id) ON DELETE CASCADE,
                    username TEXT NOT NULL,
                    package TEXT NOT NULL,
                    kind TEXT NOT NULL,
                    status TEXT NOT NULL DEFAULT 'new',
                    amount REAL,
                    original TEXT,
                    payee TEXT,
                    card TEXT,
                    last4 TEXT,
                    security TEXT,
                    posted_at TIMESTAMP NOT NULL,
                    merged_into INTEGER REFERENCES phone_proposals(id) ON DELETE SET NULL,
                    result TEXT,
                    decided_by TEXT,
                    decided_at TIMESTAMP
                )
            """)
            cursor.execute("CREATE INDEX IF NOT EXISTS idx_phone_proposals_status ON phone_proposals(status)")
            # What the review taught: a card, a person or an app's account.
            # what = cash | invest (key "<user>|<app>"), card (last 4 digits),
            # transfer_to / transfer_from / loan_to (the person's name, lower case).
            cursor.execute("""
                CREATE TABLE IF NOT EXISTS phone_links (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    what TEXT NOT NULL,
                    key TEXT NOT NULL,
                    account_id INTEGER REFERENCES accounts(id) ON DELETE CASCADE,
                    debt_id INTEGER REFERENCES debts(id) ON DELETE CASCADE,
                    UNIQUE (what, key)
                )
            """)
            cursor.execute("""
                CREATE TABLE IF NOT EXISTS notification_reads (
                    notification_id INTEGER NOT NULL
                        REFERENCES notifications(id) ON DELETE CASCADE,
                    username TEXT NOT NULL,
                    read_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    PRIMARY KEY (notification_id, username)
                )
            """)

            # Securities master table
            cursor.execute("""
                CREATE TABLE IF NOT EXISTS securities (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    symbol TEXT NOT NULL UNIQUE,
                    name TEXT NOT NULL,
                    investment_type TEXT NOT NULL CHECK(investment_type IN ('stock', 'etf', 'mutual_fund', 'bond', 'crypto')),
                    isin TEXT UNIQUE,
                    exchange TEXT,
                    currency TEXT NOT NULL,
                    sector TEXT,
                    country TEXT,
                    notes TEXT,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                )
            """)

            # Investment holdings table
            cursor.execute("""
                CREATE TABLE IF NOT EXISTS investment_holdings (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    account_id INTEGER NOT NULL,
                    security_id INTEGER NOT NULL,
                    quantity REAL DEFAULT 0,
                    average_cost REAL DEFAULT 0,
                    currency TEXT NOT NULL,
                    current_price REAL DEFAULT 0,
                    last_price_update TIMESTAMP,
                    notes TEXT,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    FOREIGN KEY (account_id) REFERENCES accounts(id),
                    FOREIGN KEY (security_id) REFERENCES securities(id),
                    UNIQUE(account_id, security_id)
                )
            """)

            # Migration: Add notes column to investment_holdings if it doesn't exist
            cursor.execute("PRAGMA table_info(investment_holdings)")
            columns = [col[1] for col in cursor.fetchall()]
            if 'notes' not in columns:
                cursor.execute("ALTER TABLE investment_holdings ADD COLUMN notes TEXT")
                logger.info("Added notes column to investment_holdings table")

            # Migration: Add linked_account_id column to accounts if it doesn't exist
            cursor.execute("PRAGMA table_info(accounts)")
            columns = [col[1] for col in cursor.fetchall()]
            if 'linked_account_id' not in columns:
                cursor.execute("ALTER TABLE accounts ADD COLUMN linked_account_id INTEGER REFERENCES accounts(id)")
                logger.info("Added linked_account_id column to accounts table")

            # Migration: Add opening_balance column to accounts if it doesn't exist
            cursor.execute("PRAGMA table_info(accounts)")
            columns = [col[1] for col in cursor.fetchall()]
            if 'opening_balance' not in columns:
                cursor.execute("ALTER TABLE accounts ADD COLUMN opening_balance REAL")
                # For existing accounts, set opening_balance to current balance
                cursor.execute("UPDATE accounts SET opening_balance = balance WHERE opening_balance IS NULL")
                conn.commit()
                logger.info("Added opening_balance column to accounts table and populated with current balances")

            # Migration: Add is_historical column to transactions if it doesn't exist
            cursor.execute("PRAGMA table_info(transactions)")
            columns = [col[1] for col in cursor.fetchall()]
            if 'is_historical' not in columns:
                cursor.execute("ALTER TABLE transactions ADD COLUMN is_historical BOOLEAN DEFAULT 0")
                logger.info("Added is_historical column to transactions table")

            # Migration: Add transfer_amount column to transactions if it doesn't exist
            cursor.execute("PRAGMA table_info(transactions)")
            columns = [col[1] for col in cursor.fetchall()]
            if 'transfer_amount' not in columns:
                cursor.execute("ALTER TABLE transactions ADD COLUMN transfer_amount REAL")
                logger.info("Added transfer_amount column to transactions table")

            # Migration: Make debt_payments.transaction_id nullable (was NOT NULL in older schema)
            cursor.execute("PRAGMA table_info(debt_payments)")
            dp_cols = cursor.fetchall()
            txn_col = next((c for c in dp_cols if c[1] == 'transaction_id'), None)
            if txn_col and txn_col[3] == 1:  # notnull == 1
                cursor.execute("ALTER TABLE debt_payments RENAME TO debt_payments_old")
                cursor.execute("""
                    CREATE TABLE debt_payments (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        debt_id INTEGER NOT NULL,
                        transaction_id INTEGER,
                        payment_date DATE NOT NULL,
                        amount REAL NOT NULL,
                        principal_paid REAL NOT NULL,
                        interest_paid REAL NOT NULL,
                        extra_payment REAL DEFAULT 0,
                        notes TEXT,
                        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                        FOREIGN KEY (debt_id) REFERENCES debts(id) ON DELETE CASCADE,
                        FOREIGN KEY (transaction_id) REFERENCES transactions(id)
                    )
                """)
                cursor.execute("INSERT INTO debt_payments SELECT * FROM debt_payments_old")
                cursor.execute("DROP TABLE debt_payments_old")
                conn.commit()
                logger.info("Migrated debt_payments: made transaction_id nullable")

            # Migration: Add linked_transfer_id column for double-entry transfers
            cursor.execute("PRAGMA table_info(transactions)")
            columns = [col[1] for col in cursor.fetchall()]
            if 'linked_transfer_id' not in columns:
                cursor.execute("ALTER TABLE transactions ADD COLUMN linked_transfer_id INTEGER REFERENCES transactions(id)")
                conn.commit()
                logger.info("Added linked_transfer_id column to transactions table")

            # Migration: Add ISIN column if it doesn't exist (for existing databases)
            cursor.execute("PRAGMA table_info(investment_holdings)")
            columns = [col[1] for col in cursor.fetchall()]
            if 'isin' not in columns:
                cursor.execute("ALTER TABLE investment_holdings ADD COLUMN isin TEXT")
                logger.info("Added ISIN column to investment_holdings table")

            # Migration: Check if we need to migrate from old investment_holdings schema to new one with securities
            cursor.execute("PRAGMA table_info(investment_holdings)")
            columns = [col[1] for col in cursor.fetchall()]

            # If the table has 'symbol' and 'name' columns but no 'security_id', we need to migrate
            if 'symbol' in columns and 'name' in columns and 'security_id' not in columns:
                logger.info("Migrating investment_holdings to use securities table...")

                # Create a backup of the old table
                cursor.execute("ALTER TABLE investment_holdings RENAME TO investment_holdings_old")

                # Create the new table structure
                cursor.execute("""
                    CREATE TABLE IF NOT EXISTS investment_holdings (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        account_id INTEGER NOT NULL,
                        security_id INTEGER NOT NULL,
                        quantity REAL DEFAULT 0,
                        average_cost REAL DEFAULT 0,
                        currency TEXT NOT NULL,
                        current_price REAL DEFAULT 0,
                        last_price_update TIMESTAMP,
                        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                        FOREIGN KEY (account_id) REFERENCES accounts(id),
                        FOREIGN KEY (security_id) REFERENCES securities(id),
                        UNIQUE(account_id, security_id)
                    )
                """)

                # Migrate data from old table to new structure
                cursor.execute("SELECT * FROM investment_holdings_old")
                old_holdings = cursor.fetchall()

                for holding in old_holdings:
                    # Create security entry
                    cursor.execute("""
                        INSERT OR IGNORE INTO securities 
                        (symbol, name, investment_type, isin, currency, notes)
                        VALUES (?, ?, ?, ?, ?, ?)
                    """, (
                        holding['symbol'],
                        holding['name'],
                        holding['investment_type'],
                        holding['isin'] if 'isin' in holding.keys() else None,
                        holding['currency'],
                        ''
                    ))

                    # Get the security ID
                    cursor.execute("SELECT id FROM securities WHERE symbol = ?", (holding['symbol'],))
                    security_row = cursor.fetchone()
                    security_id = security_row['id']

                    # Insert into new holdings table
                    cursor.execute("""
                        INSERT INTO investment_holdings 
                        (id, account_id, security_id, quantity, average_cost, currency, current_price, last_price_update, created_at)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """, (
                        holding['id'],
                        holding['account_id'],
                        security_id,
                        0,  # quantity will be calculated from transactions
                        0,  # average_cost will be calculated from transactions
                        holding['currency'],
                        holding['current_price'],
                        holding['last_price_update'],
                        holding['created_at']
                    ))

                # Drop the old table
                cursor.execute("DROP TABLE investment_holdings_old")

                conn.commit()
                logger.info("Successfully migrated investment_holdings to use securities table")

            # Investment transactions table
            cursor.execute("""
                CREATE TABLE IF NOT EXISTS investment_transactions (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    holding_id INTEGER NOT NULL,
                    transaction_type TEXT NOT NULL CHECK(transaction_type IN ('buy', 'sell', 'dividend')),
                    transaction_date DATE NOT NULL,
                    shares REAL,
                    price_per_share REAL,
                    total_amount REAL NOT NULL,
                    fees REAL DEFAULT 0,
                    tax REAL DEFAULT 0,
                    currency TEXT NOT NULL,
                    notes TEXT,
                    linked_transaction_id INTEGER,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    FOREIGN KEY (holding_id) REFERENCES investment_holdings(id) ON DELETE CASCADE,
                    FOREIGN KEY (linked_transaction_id) REFERENCES transactions(id)
                )
            """)

            #User mode preference
            cursor.execute("""
                CREATE TABLE IF NOT EXISTS user_preferences (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    key TEXT NOT NULL UNIQUE,
                    value TEXT NOT NULL,
                    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                )
            """)

            # Balance validations table - for monthly account reconciliation
            cursor.execute("""
                CREATE TABLE IF NOT EXISTS balance_validations (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    account_id INTEGER NOT NULL,
                    validation_date DATE NOT NULL,
                    system_balance REAL NOT NULL,
                    actual_balance REAL NOT NULL,
                    difference REAL NOT NULL,
                    is_match BOOLEAN NOT NULL,
                    notes TEXT,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
                )
            """)

            # Work profiles table - for work hours calculator
            cursor.execute("""
                CREATE TABLE IF NOT EXISTS work_profiles (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    owner_id INTEGER NOT NULL UNIQUE,
                    monthly_salary REAL NOT NULL,
                    working_hours_per_month REAL NOT NULL,
                    hourly_rate REAL NOT NULL,
                    currency TEXT NOT NULL DEFAULT 'EUR',
                    tax_rate REAL DEFAULT 0,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    FOREIGN KEY (owner_id) REFERENCES owners(id) ON DELETE CASCADE
                )
            """)

            # Create indexes
            cursor.execute("CREATE INDEX IF NOT EXISTS idx_transactions_date ON transactions(transaction_date)")
            cursor.execute("CREATE INDEX IF NOT EXISTS idx_transactions_account ON transactions(account_id)")
            cursor.execute("CREATE INDEX IF NOT EXISTS idx_transactions_type ON transactions(type_id)")
            cursor.execute("CREATE INDEX IF NOT EXISTS idx_envelope_transactions_envelope ON envelope_transactions(envelope_id)")
            cursor.execute("CREATE INDEX IF NOT EXISTS idx_envelope_transactions_date ON envelope_transactions(transaction_date)")
            cursor.execute("CREATE INDEX IF NOT EXISTS idx_debt_payments_debt ON debt_payments(debt_id)")
            cursor.execute("CREATE INDEX IF NOT EXISTS idx_debt_payments_date ON debt_payments(payment_date)")
            cursor.execute("CREATE INDEX IF NOT EXISTS idx_budgets_type ON budgets(type_id)")
            cursor.execute("CREATE INDEX IF NOT EXISTS idx_budgets_active ON budgets(is_active)")
            cursor.execute("CREATE INDEX IF NOT EXISTS idx_investment_holdings_account ON investment_holdings(account_id)")
            cursor.execute("CREATE INDEX IF NOT EXISTS idx_investment_holdings_security ON investment_holdings(security_id)")
            cursor.execute("CREATE INDEX IF NOT EXISTS idx_securities_symbol ON securities(symbol)")
            cursor.execute("CREATE INDEX IF NOT EXISTS idx_securities_isin ON securities(isin)")
            cursor.execute("CREATE INDEX IF NOT EXISTS idx_investment_transactions_holding ON investment_transactions(holding_id)")
            cursor.execute("CREATE INDEX IF NOT EXISTS idx_investment_transactions_date ON investment_transactions(transaction_date)")
            cursor.execute("CREATE INDEX IF NOT EXISTS idx_balance_validations_account ON balance_validations(account_id)")
            cursor.execute("CREATE INDEX IF NOT EXISTS idx_balance_validations_date ON balance_validations(validation_date)")
            cursor.execute("CREATE INDEX IF NOT EXISTS idx_work_profiles_owner ON work_profiles(owner_id)")
            cursor.execute("CREATE INDEX IF NOT EXISTS idx_exchange_rate_history_lookup ON exchange_rate_history(code, effective_date)")
            cursor.execute("CREATE INDEX IF NOT EXISTS idx_import_profiles_signature ON import_profiles(header_signature)")

            # A debt payment writes two ledger rows too: the interest, which is a
            # real cost, and the principal, which just moves wealth around.
            cursor.execute("PRAGMA table_info(debt_payments)")
            dp_cols = [c[1] for c in cursor.fetchall()]
            if 'principal_transaction_id' not in dp_cols:
                cursor.execute("ALTER TABLE debt_payments "
                               "ADD COLUMN principal_transaction_id INTEGER REFERENCES transactions(id)")
                logger.info("Added principal_transaction_id column to debt_payments")

            # A sale writes two ledger rows: the capital returned and the gain.
            # linked_transaction_id holds the first, this one the second.
            cursor.execute("PRAGMA table_info(investment_transactions)")
            it_columns = [c[1] for c in cursor.fetchall()]
            if 'gain_transaction_id' not in it_columns:
                cursor.execute("ALTER TABLE investment_transactions "
                               "ADD COLUMN gain_transaction_id INTEGER REFERENCES transactions(id)")
                logger.info("Added gain_transaction_id column to investment_transactions")

            # Schema migrations - Add tags column to envelopes if it doesn't exist
            cursor.execute("PRAGMA table_info(envelopes)")
            columns = [col[1] for col in cursor.fetchall()]
            if 'tags' not in columns:
                cursor.execute("ALTER TABLE envelopes ADD COLUMN tags TEXT")
                logger.info("Added tags column to envelopes table")

            # Migration: Add tax column to investment_transactions if it doesn't exist
            cursor.execute("PRAGMA table_info(investment_transactions)")
            columns = [col[1] for col in cursor.fetchall()]
            if 'tax' not in columns:
                cursor.execute("ALTER TABLE investment_transactions ADD COLUMN tax REAL DEFAULT 0")
                logger.info("Added tax column to investment_transactions table")

            # Migration: Add tax_rate column to work_profiles if it doesn't exist
            cursor.execute("PRAGMA table_info(work_profiles)")
            columns = [col[1] for col in cursor.fetchall()]
            if 'tax_rate' not in columns:
                cursor.execute("ALTER TABLE work_profiles ADD COLUMN tax_rate REAL DEFAULT 0")
                logger.info("Added tax_rate column to work_profiles table")

            # Migration: Add notes column to debt_payments if missing
            cursor.execute("PRAGMA table_info(debt_payments)")
            dp_columns = [col[1] for col in cursor.fetchall()]
            if 'notes' not in dp_columns:
                cursor.execute("ALTER TABLE debt_payments ADD COLUMN notes TEXT")
                logger.info("Added notes column to debt_payments table")

            # Migration: Add owner_id column to transactions if missing
            # Nullable — NULL means the transaction inherits the owner of its account
            cursor.execute("PRAGMA table_info(transactions)")
            t_columns = [col[1] for col in cursor.fetchall()]
            if 'owner_id' not in t_columns:
                cursor.execute("ALTER TABLE transactions ADD COLUMN owner_id INTEGER REFERENCES owners(id)")
                logger.info("Added owner_id column to transactions table")

            # Schema 4: a refund points at the expense it pays back. It is a
            # positive amount in that expense's category, so it lowers spending
            # in the month it arrives.
            if 'refund_of_id' not in t_columns:
                cursor.execute("ALTER TABLE transactions ADD COLUMN refund_of_id INTEGER REFERENCES transactions(id)")
                logger.info("Added refund_of_id column to transactions table")
            cursor.execute("CREATE INDEX IF NOT EXISTS idx_transactions_refund_of ON transactions(refund_of_id)")

            # Migration: Reclassify 'Investments' transaction type from 'expense' to 'transfer'.
            # Investment purchases are wealth conversion (cash → securities), not consumption.
            # This prevents buy transactions from inflating Monthly Expenses on the dashboard.
            cursor.execute(
                "UPDATE transaction_types SET category = 'transfer' WHERE name = 'Investments' AND category = 'expense'"
            )
            if cursor.rowcount:
                logger.info("Migrated 'Investments' transaction type: expense → transfer")

            # The recurring-transactions feature was removed. The DROPs stay so
            # databases created before the removal are cleaned up; the CREATEs
            # are gone, since creating these tables only to drop them 400 lines
            # later ran on every single startup.
            cursor.execute("DROP TABLE IF EXISTS pending_transactions")
            cursor.execute("DROP TABLE IF EXISTS recurring_templates")

            # Schema 3: a holding with trades takes its quantity and average
            # cost from them. Editing a holding used to store both, and the
            # stored values then overrode every later trade. Holdings without
            # trades keep theirs: it is all they have.
            cursor.execute("""
                UPDATE investment_holdings SET quantity = 0, average_cost = 0
                 WHERE (quantity > 0 OR average_cost > 0)
                   AND id IN (SELECT holding_id FROM investment_transactions)
            """)
            if cursor.rowcount:
                logger.info(f"Cleared stored quantity/cost on {cursor.rowcount} holding(s) with trades")

            # Schema 6: prices by date, so a past date is valued at its own price
            # rather than today's. Every trade already recorded a real price, and
            # the current quote is known, so history starts with those.
            history_exists = cursor.execute(
                "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'price_history'"
            ).fetchone()
            cursor.execute("""
                CREATE TABLE IF NOT EXISTS price_history (
                    holding_id INTEGER NOT NULL,
                    price_date DATE NOT NULL,
                    price REAL NOT NULL,
                    source TEXT NOT NULL DEFAULT 'quote',
                    PRIMARY KEY (holding_id, price_date),
                    FOREIGN KEY (holding_id) REFERENCES investment_holdings(id) ON DELETE CASCADE
                )
            """)
            if not history_exists:
                cursor.execute("""
                    INSERT OR IGNORE INTO price_history (holding_id, price_date, price, source)
                    SELECT it.holding_id, it.transaction_date, it.price_per_share, 'trade'
                      FROM investment_transactions it
                      JOIN investment_holdings h ON h.id = it.holding_id
                     WHERE it.transaction_type IN ('buy', 'sell') AND it.price_per_share > 0
                     ORDER BY it.transaction_date, it.id
                """)
                cursor.execute("""
                    INSERT OR REPLACE INTO price_history (holding_id, price_date, price, source)
                    SELECT id, DATE(COALESCE(last_price_update, 'now')), current_price, 'quote'
                      FROM investment_holdings WHERE current_price > 0
                """)
                logger.info(f"Started price history with {cursor.rowcount} current quote(s)")

            # Schema 7: where a recorded rate came from. 'ecb' rows are written
            # by the daily refresh (exchange_rates.py) and replace the others
            # for the dates they cover; 'manual' is a rate typed in Settings, or
            # the copy of the current rate taken when a currency had no history.
            history_columns = [c[1] for c in cursor.execute(
                "PRAGMA table_info(exchange_rate_history)").fetchall()]
            if 'source' not in history_columns:
                cursor.execute("ALTER TABLE exchange_rate_history "
                               "ADD COLUMN source TEXT NOT NULL DEFAULT 'manual'")

            # Schema 5: an extra payment was stored with an amount of 0 and an
            # interest worked out on the balance, though none was charged. That
            # false interest showed in the loan's totals. Amount 0 with an extra
            # part is only ever such a row, and the update cannot match it twice.
            cursor.execute("""
                UPDATE debt_payments SET interest_paid = 0, amount = extra_payment
                 WHERE amount = 0 AND extra_payment > 0
            """)
            if cursor.rowcount:
                logger.info(f"Cleared false interest on {cursor.rowcount} extra debt payment(s)")

            # Work profiles (schema 9): the salary can come from the salary lines
            # recorded (average of the last N months) instead of a typed figure.
            cursor.execute("PRAGMA table_info(work_profiles)")
            columns = [col[1] for col in cursor.fetchall()]
            if 'salary_source' not in columns:
                cursor.execute("ALTER TABLE work_profiles ADD COLUMN salary_source TEXT NOT NULL DEFAULT 'manual'")
                cursor.execute("ALTER TABLE work_profiles ADD COLUMN salary_months INTEGER NOT NULL DEFAULT 12")
                logger.info("Added salary_source and salary_months to work_profiles")

            # Retired subcategories (2.23.0), removed while unused; an emptied
            # category goes with them. Rows filed under one keep it until moved.
            for type_name, sub_name in _RETIRED_SUBTYPES:
                try:
                    cursor.execute("""
                        DELETE FROM transaction_subtypes
                         WHERE name = ? AND type_id = (SELECT id FROM transaction_types WHERE name = ?)
                           AND id NOT IN (SELECT subtype_id FROM transactions)
                    """, (sub_name, type_name))
                except sqlite3.IntegrityError as e:
                    logger.info(f"Kept {type_name} › {sub_name}: still referenced ({e})")
            try:
                cursor.execute("""
                    DELETE FROM transaction_types
                     WHERE name = 'Envelope'
                       AND id NOT IN (SELECT type_id FROM transaction_subtypes)
                       AND id NOT IN (SELECT type_id FROM transactions)
                       AND id NOT IN (SELECT type_id FROM budgets)
                """)
            except sqlite3.IntegrityError as e:
                logger.info(f"Kept the Envelope category: still referenced ({e})")

            # Statement values (schema 8): a savings contract (fonds euros, a gold
            # savings plan) has no market price; its provider says what it is
            # worth, typed now and then, and payments since are added to it.
            for table in ('investment_holdings', 'accounts'):
                cursor.execute(f"PRAGMA table_info({table})")
                columns = [col[1] for col in cursor.fetchall()]
                if 'statement_value' not in columns:
                    cursor.execute(f"ALTER TABLE {table} ADD COLUMN statement_value REAL")
                    cursor.execute(f"ALTER TABLE {table} ADD COLUMN statement_date TEXT")
                    logger.info(f"Added statement_value and statement_date to {table}")

            # Re-value investment accounts at every start. Their balance used to
            # be left at whatever it was created with — almost always zero —
            # because trades move cash on the linked account. Existing databases
            # would otherwise keep reporting a net worth blind to the portfolio
            # until the next trade or price refresh happened to trigger a sync.
            # Accounts without holdings take their ledger balance, which also
            # repairs the zero that versions 2.1.0 to 2.3.0 gave them.
            cursor.execute("SELECT COUNT(*) FROM accounts WHERE account_type = 'investment'")
            if cursor.fetchone()[0]:
                repriced = self._sync_all_investment_account_balances(cursor)
                logger.info(f"Valued {repriced} investment account(s)")

            # Stamp the schema revision. Every migration above is guarded by a
            # PRAGMA table_info check, so they are idempotent and safe to re-run
            # — but there was no way to tell which revision a given database had
            # reached. Bump this whenever a migration is added.
            # A currency with no history gets today's rate as its baseline.
            # Only then: copying the current rate at every start filled the
            # history with the same hand-typed value, weekends included, where
            # it would shadow the real rates of the days around it.
            cursor.execute("""
                INSERT OR IGNORE INTO exchange_rate_history (code, rate_to_eur, effective_date)
                SELECT code, exchange_rate_to_eur, DATE('now') FROM currencies
                 WHERE code NOT IN (SELECT code FROM exchange_rate_history)
            """)

            # Recipient catalogue (schema 2), filled from the payees already in
            # the ledger. Placed last: it reads the link columns added above.
            self._sync_recipients(cursor)

            # Categorization rules (schema 13, 2.33.0): "lines from REWE go to
            # Groceries". A rule goes with its subcategory when that is deleted.
            cursor.execute("""
                CREATE TABLE IF NOT EXISTS category_rules (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    match_text TEXT NOT NULL,
                    subtype_id INTEGER NOT NULL,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    FOREIGN KEY (subtype_id) REFERENCES transaction_subtypes(id) ON DELETE CASCADE
                )
            """)
            cursor.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_category_rules_text "
                           "ON category_rules (LOWER(match_text))")

            # Month close (schema 18, 2.48.0, month_close.py): who ticked "I've
            # added all my lines" for which month (YYYY-MM).
            cursor.execute("""
                CREATE TABLE IF NOT EXISTS month_close_ticks (
                    month TEXT NOT NULL,
                    username TEXT NOT NULL,
                    ticked_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    PRIMARY KEY (month, username)
                )
            """)
            # An account checked by hand (a credit card paid in one go the
            # next month): who said "I've checked it", for which month.
            cursor.execute("""
                CREATE TABLE IF NOT EXISTS month_close_account_checks (
                    month TEXT NOT NULL,
                    account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
                    username TEXT NOT NULL,
                    checked_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    PRIMARY KEY (month, account_id)
                )
            """)

            cursor.execute(f"PRAGMA user_version = {SCHEMA_VERSION}")

            conn.commit()

            # Insert default data if tables are empty
            cursor.execute("SELECT COUNT(*) FROM owners")
            if cursor.fetchone()[0] == 0:
                self._insert_default_data(cursor)
                conn.commit()

        finally:
            conn.close()

    def _insert_default_data(self, cursor):
        """Insert default owners and transaction types."""
        logger.info("Inserting default data...")
        
        # Default owners
        default_owners = ["Me", "Wife", "Investor"]
        for owner in default_owners:
            cursor.execute("INSERT OR IGNORE INTO owners (name) VALUES (?)", (owner,))

        # Default transaction types and subtypes (keeping existing structure)
        default_types = {
            "Food": {
                "category": "expense",
                "icon": "🍔",
                "color": "#FF6B6B",
                "subtypes": ["Groceries", "Restaurant", "Bar", "Fastfood", "Bakery"]
            },
            "Housing": {
                "category": "expense",
                "icon": "🏠",
                "color": "#4ECDC4",
                "subtypes": ["Rent", "Mortgage", "Utilities", "Maintenance", "Insurance"]
            },
            "Transport": {
                "category": "expense",
                "icon": "🚗",
                "color": "#45B7D1",
                "subtypes": ["Fuel", "Public Transport", "Car Maintenance", "Parking", "Taxi/Uber"]
            },
            "Entertainment": {
                "category": "expense",
                "icon": "🎮",
                "color": "#96CEB4",
                "subtypes": ["Movies", "Games", "Sports", "Hobbies", "Subscriptions"]
            },
            "Shopping": {
                "category": "expense",
                "icon": "🛍️",
                "color": "#FFEAA7",
                "subtypes": ["Clothing", "Electronics", "Home Goods", "Gifts", "Personal Care"]
            },
            "Health": {
                "category": "expense",
                "icon": "⚕️",
                "color": "#DFE6E9",
                "subtypes": ["Doctor", "Pharmacy", "Insurance", "Gym", "Wellness"]
            },
            "Education": {
                "category": "expense",
                "icon": "📚",
                "color": "#A29BFE",
                "subtypes": ["Tuition", "Books", "Courses", "Supplies"]
            },
            "Investments": {
                # transfer, not expense: buying securities converts cash into
                # another asset, it does not consume anything. Seeded correctly
                # here so a fresh database never has to be migrated — the
                # migration below runs before this data exists and so found
                # nothing, leaving new installs classifying purchases as
                # spending until the first trade fixed it retroactively.
                "category": "transfer",
                "icon": "📊",
                "color": "#6C5CE7",
                "subtypes": ["Securities Purchase"]
            },
            "Salary": {
                "category": "income",
                "icon": "💰",
                "color": "#00B894",
                "subtypes": ["Monthly Salary", "Bonus", "Overtime"]
            },
            "Investment Income": {
                "category": "income",
                "icon": "📈",
                "color": "#6C5CE7",
                "subtypes": ["Dividends", "Interest"]
            },
            "Other Income": {
                "category": "income",
                "icon": "💵",
                "color": "#FDCB6E",
                "subtypes": ["Gift", "Side Hustle", "Miscellaneous"]
            },
            "Transfer": {
                "category": "transfer",
                "icon": "🔄",
                "color": "#636E72",
                "subtypes": ["Between Accounts", "To Savings", "From Savings"]
            },
            "Debt": {
                "category": "expense",
                "icon": "💳",
                "color": "#E17055",
                "subtypes": ["Credit Card"]
            }
        }

        for type_name, type_data in default_types.items():
            cursor.execute(
                "INSERT OR IGNORE INTO transaction_types (name, category, icon, color) VALUES (?, ?, ?, ?)",
                (type_name, type_data["category"], type_data["icon"], type_data["color"])
            )
            
            cursor.execute("SELECT id FROM transaction_types WHERE name = ?", (type_name,))
            result = cursor.fetchone()
            if result:
                type_id = result[0]
                for subtype_name in type_data["subtypes"]:
                    cursor.execute(
                        "INSERT OR IGNORE INTO transaction_subtypes (type_id, name) VALUES (?, ?)",
                        (type_id, subtype_name)
                    )
    # ==================== MODE PREFERENCES ====================
    def get_preference(self, key: str, default: str = "") -> str:
        """Get user preference value."""
        try:
            with self.db_connection(commit=False) as conn:
                cursor = conn.cursor()
                cursor.execute("SELECT value FROM user_preferences WHERE key = ?", (key,))
                result = cursor.fetchone()
                return result['value'] if result else default
        except DatabaseError as e:
            logger.warning(f"Failed to get preference '{key}': {e}")
            return default

    def set_preference(self, key: str, value: str):
        """Set user preference value."""
        try:
            with self.db_connection(commit=True) as conn:
                cursor = conn.cursor()
                cursor.execute("""
                    INSERT INTO user_preferences (key, value, updated_at)
                    VALUES (?, ?, CURRENT_TIMESTAMP)
                    ON CONFLICT(key) DO UPDATE SET value = ?, updated_at = CURRENT_TIMESTAMP
                """, (key, value, value))
                logger.info(f"Set preference '{key}' = '{value}'")
        except DatabaseError as e:
            logger.error(f"Failed to set preference '{key}': {e}")
            raise

    def convert_currency(self, amount: float, from_currency: str, to_currency: str) -> float:
        """Convert amount from one currency to another using stored exchange rates from currencies table."""
        if from_currency == to_currency:
            return amount

        try:
            with self.db_connection(commit=False) as conn:
                cursor = conn.cursor()

                # Get exchange rate for from_currency
                cursor.execute(
                    "SELECT exchange_rate_to_eur FROM currencies WHERE code = ? AND is_active = 1",
                    (from_currency,)
                )
                from_result = cursor.fetchone()
                from_rate = from_result['exchange_rate_to_eur'] if from_result else 1.0

                # Get exchange rate for to_currency
                cursor.execute(
                    "SELECT exchange_rate_to_eur FROM currencies WHERE code = ? AND is_active = 1",
                    (to_currency,)
                )
                to_result = cursor.fetchone()
                to_rate = to_result['exchange_rate_to_eur'] if to_result else 1.0

            # Convert: amount -> EUR -> target currency
            # If rate is 0.134, it means 1 currency_unit = 0.134 EUR
            # So to convert to EUR: amount * rate
            # And from EUR to target: amount_in_eur / target_rate
            amount_in_eur = amount * from_rate
            amount_in_target = amount_in_eur / to_rate

            return amount_in_target
        except Exception as e:
            logger.error(f"Failed to convert currency from {from_currency} to {to_currency}: {e}")
            return amount  # Return original amount if conversion fails

    # ==================== IMPORT PROFILES ====================

    @staticmethod
    def header_signature(headers: List[str]) -> str:
        """Stable fingerprint of a CSV header row.

        Sorted and lowercased so a bank reordering its columns, or changing their
        case, still matches the profile the user already configured.
        """
        return "|".join(sorted(h.strip().lower() for h in headers if h and h.strip()))

    def get_import_profiles(self) -> List[Dict[str, Any]]:
        """All saved import profiles, newest first."""
        with self.db_connection(commit=False) as conn:
            rows = conn.execute(
                "SELECT * FROM import_profiles ORDER BY updated_at DESC"
            ).fetchall()
        return [self._decode_import_profile(r) for r in rows]

    def get_import_profile(self, profile_id: int) -> Optional[Dict[str, Any]]:
        with self.db_connection(commit=False) as conn:
            row = conn.execute(
                "SELECT * FROM import_profiles WHERE id = ?", (profile_id,)
            ).fetchone()
        return self._decode_import_profile(row) if row else None

    def find_import_profile_by_headers(self, headers: List[str]) -> Optional[Dict[str, Any]]:
        """The profile matching this file's columns, if one was saved before."""
        with self.db_connection(commit=False) as conn:
            row = conn.execute(
                "SELECT * FROM import_profiles WHERE header_signature = ?",
                (self.header_signature(headers),)
            ).fetchone()
        return self._decode_import_profile(row) if row else None

    @staticmethod
    def _decode_import_profile(row) -> Dict[str, Any]:
        profile = dict(row)
        profile['column_map'] = json.loads(profile['column_map'])
        profile['row_filter'] = json.loads(profile['row_filter']) if profile.get('row_filter') else None
        profile['invert_amount'] = bool(profile.get('invert_amount'))
        return profile

    def save_import_profile(self, profile: Dict[str, Any]) -> int:
        """Create or update a profile, keyed on its name.

        Re-importing from the same bank should not accumulate near-duplicate
        profiles, so saving under an existing name replaces it.
        """
        required = {'name', 'headers', 'column_map'}
        missing = required - set(profile)
        if missing:
            raise ValueError(f"Missing fields for import profile: {sorted(missing)}")

        column_map = profile['column_map']
        for field in ('date', 'amount'):
            if not column_map.get(field):
                raise ValueError(f"Column mapping must say which column holds the {field}")

        with self.db_connection(commit=True) as conn:
            cursor = conn.cursor()
            cursor.execute("""
                INSERT INTO import_profiles
                    (name, header_signature, column_map, amount_format,
                     date_format, invert_amount, row_filter)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(name) DO UPDATE SET
                    header_signature = excluded.header_signature,
                    column_map = excluded.column_map,
                    amount_format = excluded.amount_format,
                    date_format = excluded.date_format,
                    invert_amount = excluded.invert_amount,
                    row_filter = excluded.row_filter,
                    updated_at = CURRENT_TIMESTAMP
            """, (
                profile['name'],
                self.header_signature(profile['headers']),
                json.dumps(column_map),
                profile.get('amount_format', 'european'),
                profile.get('date_format'),
                1 if profile.get('invert_amount') else 0,
                json.dumps(profile['row_filter']) if profile.get('row_filter') else None,
            ))
            profile_id = cursor.lastrowid
            if not profile_id:
                profile_id = cursor.execute(
                    "SELECT id FROM import_profiles WHERE name = ?", (profile['name'],)
                ).fetchone()[0]

        logger.info(f"Saved import profile '{profile['name']}' ({profile_id})")
        return profile_id

    def delete_import_profile(self, profile_id: int) -> bool:
        with self.db_connection(commit=True) as conn:
            return conn.execute(
                "DELETE FROM import_profiles WHERE id = ?", (profile_id,)
            ).rowcount > 0

    def record_exchange_rate(self, code: str, rate_to_eur: float,
                            effective_date: str = None, source: str = 'manual') -> None:
        """Record the rate a currency had on a given date.

        Called whenever a rate is updated, so history accumulates from now on.
        Re-recording the same day overwrites, rather than creating duplicates.
        The ECB rates are written in bulk by exchange_rates.py.
        """
        if effective_date is None:
            effective_date = datetime.now().strftime('%Y-%m-%d')

        with self.db_connection(commit=True) as conn:
            conn.execute("""
                INSERT INTO exchange_rate_history (code, rate_to_eur, effective_date, source)
                VALUES (?, ?, ?, ?)
                ON CONFLICT(code, effective_date)
                DO UPDATE SET rate_to_eur = excluded.rate_to_eur, source = excluded.source
            """, (code, rate_to_eur, effective_date, source))
        logger.info(f"Recorded exchange rate {code}={rate_to_eur} effective {effective_date}")

    def get_rates_at(self, as_of_date: str = None) -> Dict[str, float]:
        """Rate map as it stood on a date, for converting historical amounts.

        For each currency, takes the most recent rate on or before the date. If
        the history starts after that date — likely for transactions older than
        this feature — falls back to the earliest recorded rate, and then to the
        current one. That degrades to the previous behaviour instead of
        returning nothing.
        """
        if as_of_date is None:
            return self.get_exchange_rates_map()

        with self.db_connection(commit=False) as conn:
            rows = conn.execute("""
                SELECT c.code,
                       COALESCE(
                           (SELECT h.rate_to_eur FROM exchange_rate_history h
                             WHERE h.code = c.code AND h.effective_date <= ?
                          ORDER BY h.effective_date DESC LIMIT 1),
                           (SELECT h.rate_to_eur FROM exchange_rate_history h
                             WHERE h.code = c.code
                          ORDER BY h.effective_date ASC LIMIT 1),
                           c.exchange_rate_to_eur
                       ) AS rate
                  FROM currencies c
            """, (as_of_date,)).fetchall()
        return {row['code']: row['rate'] for row in rows}

    def convert_at_date(self, amount: float, from_currency: str,
                        to_currency: str, as_of_date: str) -> float:
        """Convert using the rate that applied on as_of_date, not today's."""
        if from_currency == to_currency:
            return amount
        rates = self.get_rates_at(as_of_date)
        return self.convert_with_rates(amount, from_currency, to_currency, rates)

    def get_exchange_rate_history(self, code: str = None) -> List[Dict[str, Any]]:
        """Recorded rates, newest first, optionally for a single currency."""
        with self.db_connection(commit=False) as conn:
            if code:
                rows = conn.execute(
                    "SELECT * FROM exchange_rate_history WHERE code = ? "
                    "ORDER BY effective_date DESC", (code,)).fetchall()
            else:
                rows = conn.execute(
                    "SELECT * FROM exchange_rate_history "
                    "ORDER BY code, effective_date DESC").fetchall()
        return [dict(r) for r in rows]

    def get_rate_sources(self) -> Dict[str, str]:
        """Where each currency's latest recorded rate came from: 'ecb' or 'manual'."""
        with self.db_connection(commit=False) as conn:
            rows = conn.execute("""
                SELECT h.code, h.source FROM exchange_rate_history h
                 WHERE h.effective_date = (SELECT MAX(effective_date) FROM exchange_rate_history
                                            WHERE code = h.code)
            """).fetchall()
        return {row['code']: row['source'] for row in rows}

    def get_exchange_rates_map(self) -> Dict[str, float]:
        """Load all exchange rates in one query for batch conversions.

        Returns a dict mapping currency code to its exchange_rate_to_eur.
        This is more efficient than calling convert_currency() multiple times.
        """
        with self.db_connection(commit=False) as conn:
            cursor = conn.cursor()
            cursor.execute("SELECT code, exchange_rate_to_eur FROM currencies WHERE is_active = 1")
            return {row['code']: row['exchange_rate_to_eur'] for row in cursor.fetchall()}

    def convert_with_rates(self, amount: float, from_currency: str, to_currency: str,
                           rates: Dict[str, float]) -> float:
        """Convert amount using pre-loaded rates map.

        This is more efficient for batch conversions where you need to convert
        many amounts. Load rates once with get_exchange_rates_map(), then call
        this method for each conversion.

        Args:
            amount: The amount to convert
            from_currency: Source currency code (e.g., 'SEK')
            to_currency: Target currency code (e.g., 'EUR')
            rates: Dict from get_exchange_rates_map()

        Returns:
            Converted amount in target currency
        """
        if from_currency == to_currency:
            return amount

        from_rate = rates.get(from_currency, 1.0)
        to_rate = rates.get(to_currency, 1.0)

        # Convert: amount -> EUR -> target currency
        amount_in_eur = amount * from_rate
        return amount_in_eur / to_rate

    def get_rate_book(self) -> 'RateBook':
        """Every recorded rate of the active currencies, read in one query, to
        convert amounts at their own date (see RateBook)."""
        with self.db_connection(commit=False) as conn:
            current = {r['code']: r['exchange_rate_to_eur'] for r in conn.execute(
                "SELECT code, exchange_rate_to_eur FROM currencies WHERE is_active = 1")}
            rows = conn.execute("""
                SELECT h.code, h.effective_date, h.rate_to_eur
                  FROM exchange_rate_history h
                  JOIN currencies c ON c.code = h.code AND c.is_active = 1
                 ORDER BY h.code, h.effective_date
            """).fetchall()
        history: Dict[str, Tuple[List[str], List[float]]] = {}
        for row in rows:
            dates, values = history.setdefault(row['code'], ([], []))
            dates.append(str(row['effective_date'])[:10])
            values.append(row['rate_to_eur'])
        return RateBook(current, history)

    # ==================== BANKS ====================

    def get_banks(self) -> List[Dict[str, Any]]:
        """Get all banks."""
        return self._bank_crud.get_all()

    def add_bank(self, name: str) -> int:
        """Add a new bank."""
        return self._bank_crud.add(name)

    def update_bank(self, bank_id: int, name: str) -> bool:
        """Update a bank's name."""
        return self._bank_crud.update(bank_id, name)

    def delete_bank(self, bank_id: int) -> bool:
        """Delete a bank if not used."""
        return self._bank_crud.delete(bank_id)

    # ==================== OWNERS ====================

    def get_owners(self) -> List[Dict[str, Any]]:
        """Get all owners."""
        return self._owner_crud.get_all()

    def add_owner(self, name: str) -> int:
        """Add a new owner."""
        return self._owner_crud.add(name)

    def update_owner(self, owner_id: int, name: str) -> bool:
        """Update an owner's name."""
        return self._owner_crud.update(owner_id, name)

    def delete_owner(self, owner_id: int) -> bool:
        """Delete an owner if not used."""
        return self._owner_crud.delete(owner_id)

    # ==================== ACCOUNT TYPES ====================

    def add_account_type(self, name: str) -> int:
        """Add a new account type."""
        with self.db_connection(commit=True) as conn:
            cursor = conn.cursor()
            cursor.execute("INSERT INTO account_types (name, is_default) VALUES (?, 0)", (name,))
            type_id = cursor.lastrowid
            logger.info(f"Added account type: {name}")
            return type_id

    def delete_account_type(self, type_id: int) -> bool:
        """Delete an account type if not used."""
        with self.db_connection(commit=True) as conn:
            cursor = conn.cursor()
        
            # Check if type has accounts
            cursor.execute("SELECT COUNT(*) FROM accounts WHERE account_type = (SELECT name FROM account_types WHERE id = ?)", (type_id,))
            if cursor.fetchone()[0] > 0:
                return False
        
            cursor.execute("DELETE FROM account_types WHERE id = ? AND is_default = 0", (type_id,))
            success = cursor.rowcount > 0
            return success

    # ==================== CURRENCIES ====================

    def get_currencies(self, active_only: bool = True) -> List[Dict[str, Any]]:
        """Get all currencies, optionally filtered by active status."""
        with self.db_connection(commit=False) as conn:
            cursor = conn.cursor()

            if active_only:
                cursor.execute("""
                    SELECT * FROM currencies
                    WHERE is_active = 1
                    ORDER BY code
                """)
            else:
                cursor.execute("""
                    SELECT * FROM currencies
                    ORDER BY code
                """)

            rows = cursor.fetchall()
            return [dict(row) for row in rows]

    def get_currency(self, code: str) -> Optional[Dict[str, Any]]:
        """Get a specific currency by code."""
        with self.db_connection(commit=False) as conn:
            cursor = conn.cursor()
            cursor.execute("SELECT * FROM currencies WHERE code = ?", (code,))
            row = cursor.fetchone()
            return dict(row) if row else None

    def add_currency(self, currency_data: Dict[str, Any]) -> int:
        """Add a new currency."""
        with self.db_connection(commit=True) as conn:
            cursor = conn.cursor()

            cursor.execute("""
                INSERT INTO currencies (code, name, symbol, exchange_rate_to_eur, is_active)
                VALUES (?, ?, ?, ?, ?)
            """, (
                currency_data['code'].upper(),
                currency_data['name'],
                currency_data.get('symbol', ''),
                currency_data.get('exchange_rate_to_eur', 1.0),
                currency_data.get('is_active', 1)
            ))

            currency_id = cursor.lastrowid
            logger.info(f"Added currency: {currency_data['code']}")
            return currency_id

    def update_currency(self, code: str, **kwargs) -> bool:
        """Update currency details, recording any rate change in the history."""
        allowed_columns = {'name', 'symbol', 'exchange_rate_to_eur', 'is_active'}
        updated = self._safe_update('currencies', code, kwargs, allowed_columns, id_column='code')

        # Snapshot the new rate so historical conversions stop using today's
        # value for every past transaction. Without this the history table only
        # ever holds its seed row.
        if updated and 'exchange_rate_to_eur' in kwargs:
            self.record_exchange_rate(code, kwargs['exchange_rate_to_eur'])

        return updated

    def delete_currency(self, code: str) -> bool:
        """Delete a currency (soft delete by setting is_active = 0)."""
        try:
            return self.update_currency(code, is_active=0)
        except Exception as e:
            logger.error(f"Failed to delete currency {code}: {e}")
            return False

    def get_account_types(self) -> List[str]:
        """Get list of valid account types."""
        return ['cash', 'investment', 'savings', 'checking']

    # ==================== ACCOUNTS ====================
    
    def get_accounts(self, owner_id: Optional[int] = None) -> List[Dict[str, Any]]:
        """Get all accounts, optionally filtered by owner."""
        with self.db_connection(commit=False) as conn:
            cursor = conn.cursor()
        
            if owner_id:
                cursor.execute(f"""
                    SELECT a.*, b.name as bank_name, o.name as owner_name,
                           {_ACCOUNT_USE} AS transaction_count,
                           -- Without holdings, an investment account can take a
                           -- value from its statement (a gold savings plan).
                           EXISTS (SELECT 1 FROM investment_holdings h
                                    WHERE h.account_id = a.id) AS has_holdings
                    FROM accounts a
                    LEFT JOIN banks b ON a.bank_id = b.id
                    JOIN owners o ON a.owner_id = o.id
                    WHERE a.owner_id = ?
                    ORDER BY a.name
                """, (owner_id,))
            else:
                cursor.execute(f"""
                    SELECT a.*, b.name as bank_name, o.name as owner_name,
                           {_ACCOUNT_USE} AS transaction_count,
                           -- Without holdings, an investment account can take a
                           -- value from its statement (a gold savings plan).
                           EXISTS (SELECT 1 FROM investment_holdings h
                                    WHERE h.account_id = a.id) AS has_holdings
                    FROM accounts a
                    LEFT JOIN banks b ON a.bank_id = b.id
                    JOIN owners o ON a.owner_id = o.id
                    ORDER BY a.name
                """)
        
            rows = cursor.fetchall()
            return [dict(row) for row in rows]

    def get_account(self, account_id: int) -> Optional[Dict[str, Any]]:
        """Get a single account by ID."""
        with self.db_connection(commit=False) as conn:
            cursor = conn.cursor()

            cursor.execute("""
                SELECT a.*, b.name as bank_name, o.name as owner_name
                FROM accounts a
                LEFT JOIN banks b ON a.bank_id = b.id
                JOIN owners o ON a.owner_id = o.id
                WHERE a.id = ?
            """, (account_id,))

            row = cursor.fetchone()
            return dict(row) if row else None

    def add_account(self, account_data: Dict[str, Any]) -> int:
        """
        Add a new account.

        If opening_balance is provided and create_initial_validation is True,
        an initial balance validation checkpoint will be created automatically.
        """
        with self.db_connection(commit=True) as conn:
            cursor = conn.cursor()

            account_name = (account_data.get('name') or '').strip()
            if not account_name:
                account_type_label = account_data.get('account_type', 'Account')
                account_name = f"{account_type_label.title()} Account"

            opening_balance = account_data.get('opening_balance', account_data.get('balance', 0))
            opening_date = account_data.get('opening_date')

            cursor.execute("""
                INSERT INTO accounts (bank_id, name, account_type, currency, owner_id, opening_date, balance, opening_balance, linked_account_id)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """, (
                account_data.get('bank_id'),
                account_name,
                account_data['account_type'],
                account_data['currency'],
                account_data['owner_id'],
                opening_date,
                opening_balance,
                opening_balance,  # opening_balance same as initial balance
                account_data.get('linked_account_id')
            ))

            account_id = cursor.lastrowid

            # Create initial balance validation if requested (and not an investment account with 0 balance)
            create_validation = account_data.get('create_initial_validation', True)
            is_investment = account_data['account_type'] == 'investment'

            if create_validation and opening_date and not (is_investment and opening_balance == 0):
                validation_data = {
                    'account_id': account_id,
                    'validation_date': opening_date,
                    'system_balance': opening_balance,
                    'actual_balance': opening_balance,
                    'notes': 'Initial opening balance checkpoint'
                }
                # On this connection: a second one would wait on the write lock
                # this one holds, until the timeout turned it into a failure.
                self._insert_balance_validation(cursor, validation_data)
                logger.info(f"Created initial balance validation checkpoint for account {account_id}: {opening_balance}")

            logger.info(f"Added account: {account_name} with opening balance: {opening_balance}")
            return account_id

    def update_account(self, account_id: int, updates: Dict[str, Any]) -> bool:
        """Update an existing account.

        The balance is not one of the columns: it is the opening balance plus
        the transactions, kept up to date by every transaction write. Setting it
        here wrote back whatever the edit form had loaded, undoing anything
        saved in between. The currency cannot change once the account has
        transactions, which are amounts in it. A new opening date or balance
        changes what the balance should be, so the account is worked out again
        from its ledger.

        Raises:
            ValueError: on a column that cannot be set, or a currency in use
        """
        ALLOWED_COLUMNS = {
            'name', 'account_type', 'currency', 'bank_id',
            'owner_id', 'opening_date', 'opening_balance', 'linked_account_id'
        }
        invalid = set(updates) - ALLOWED_COLUMNS
        if invalid:
            raise ValueError(f"Invalid columns for accounts update: {invalid}")
        if not updates:
            return False

        with self.db_connection(commit=True) as conn:
            cursor = conn.cursor()
            current = cursor.execute(
                f"SELECT a.*, {_ACCOUNT_USE} AS used FROM accounts a WHERE a.id = ?",
                (account_id,)).fetchone()
            if not current:
                return False
            if updates.get('currency', current['currency']) != current['currency'] and current['used']:
                raise ValueError(
                    f"This account already has transactions in {current['currency']}: "
                    f"its currency cannot change")

            cursor.execute(
                f"UPDATE accounts SET {', '.join(f'{k} = ?' for k in updates)} WHERE id = ?",
                list(updates.values()) + [account_id])
            if any(k in updates and updates[k] != current[k]
                   for k in ('opening_date', 'opening_balance')):
                self._rebuild_account_balance(cursor, account_id)
        logger.info(f"Updated accounts {account_id}: {list(updates)}")
        return True

    def _rebuild_account_balance(self, cursor, account_id: int) -> None:
        """One account's balance worked out again from its ledger.

        Rows dated before the opening date are flagged historical (left out of
        the balance, which the opening balance already covers) and the others
        unflagged, so the flags agree with the new date. An investment account
        with holdings keeps its market value.
        """
        cursor.execute("""
            UPDATE transactions
               SET is_historical = CASE
                       WHEN transaction_date < (SELECT opening_date FROM accounts WHERE id = ?)
                       THEN 1 ELSE 0 END
             WHERE account_id = ?
        """, (account_id, account_id))
        account_type = cursor.execute(
            "SELECT account_type FROM accounts WHERE id = ?", (account_id,)).fetchone()[0]
        if account_type == 'investment':
            self._sync_investment_account_balance(cursor, account_id)
        else:
            cursor.execute(f"""
                UPDATE accounts SET balance = (SELECT {_REBUILT_BALANCE} FROM accounts a WHERE a.id = ?)
                 WHERE id = ?
            """, (account_id, account_id))

    def delete_account(self, account_id: int) -> bool:
        """Delete an account if it has no transactions."""
        with self.db_connection(commit=True) as conn:
            cursor = conn.cursor()
        
            # Check if account has transactions
            cursor.execute("SELECT COUNT(*) FROM transactions WHERE account_id = ?", (account_id,))
            if cursor.fetchone()[0] > 0:
                return False
        
            cursor.execute("DELETE FROM accounts WHERE id = ?", (account_id,))
            success = cursor.rowcount > 0
            return success

    def recalculate_all_balances(self) -> Dict[str, int]:
        """
        Recalculate all account balances from scratch based on confirmed transactions.

        This method:
        1. Resets each account to its opening_balance
        2. Processes all non-historical confirmed transactions in chronological order
        3. Updates the current balance

        Historical transactions (before opening_date) are ignored.

        Returns:
            Dictionary with statistics: {'accounts_updated': int, 'transactions_processed': int, 'historical_skipped': int}
        """
        # Resets every balance then replays the whole ledger. Doing that in
        # one transaction matters more here than anywhere else: a failure
        # part-way through would leave accounts reset to their opening
        # balance with only some transactions re-applied.
        with self.db_connection(commit=True) as conn:
            cursor = conn.cursor()

            # Get all accounts with their opening balances and dates
            cursor.execute("SELECT id, opening_balance, opening_date FROM accounts")
            accounts = cursor.fetchall()
            account_opening_dates = {acc['id']: acc['opening_date'] for acc in accounts}

            # Reset all account balances to their opening_balance
            for acc in accounts:
                opening_bal = acc['opening_balance'] if acc['opening_balance'] is not None else 0
                cursor.execute("UPDATE accounts SET balance = ? WHERE id = ?", (opening_bal, acc['id']))
                logger.info(f"Reset account {acc['id']} to opening balance: {opening_bal}")

            logger.info(f"Reset {len(accounts)} account balances to their opening balances")

            # Get all confirmed transactions ordered by date
            cursor.execute("""
                SELECT t.id, t.account_id, t.amount, t.is_transfer, t.transfer_account_id,
                       t.is_historical, t.transaction_date, t.linked_transfer_id, tt.category
                FROM transactions t
                JOIN transaction_types tt ON t.type_id = tt.id
                WHERE t.confirmed = 1
                ORDER BY t.transaction_date ASC, t.created_at ASC
            """)
            transactions = cursor.fetchall()

            transactions_processed = 0
            historical_skipped = 0
            processed_transfers = set()  # Track processed same-currency transfers

            for trans in transactions:
                trans_dict = dict(trans)

                # Skip historical transactions (they don't affect balance)
                if trans_dict.get('is_historical', False):
                    historical_skipped += 1
                    continue

                # Skip transactions that occur before the account's opening date
                account_id = trans_dict['account_id']
                account_opening_date = account_opening_dates.get(account_id)
                if account_opening_date and trans_dict['transaction_date'] < account_opening_date:
                    historical_skipped += 1
                    logger.info(f"Skipping transaction {trans_dict['id']} dated {trans_dict['transaction_date']} for account {account_id} - before opening date {account_opening_date}")
                    continue

                # Update primary account balance
                # All amounts are already correctly signed:
                # - Income: positive
                # - Expense: negative
                # - Transfer: negative (money leaving source account)
                self._update_account_balance(
                    cursor,
                    trans_dict['account_id'],
                    trans_dict['amount'],
                    trans_dict['category']
                )

                # Handle old-style single-entry transfers (update destination account too)
                # For double-entry transfers (linked_transfer_id set), the mirror transaction
                # already handles the destination side, so we skip this.
                if (trans_dict['is_transfer'] and trans_dict['transfer_account_id']
                        and trans_dict['category'] == 'transfer'
                        and not trans_dict.get('linked_transfer_id')):
                    amount = abs(trans_dict['amount'])  # Use absolute value for destination
                    trans_id = trans_dict['id']

                    # For same-currency transfers, check if it's already been processed
                    # (to avoid double-counting when both source and dest transactions exist)
                    # Also ensure we don't process historical transfers
                    if amount > 0 and trans_id not in processed_transfers and not trans_dict.get('is_historical', False):
                        # Check if transfer transaction is before destination account's opening date
                        dest_account_id = trans_dict['transfer_account_id']
                        dest_opening_date = account_opening_dates.get(dest_account_id)
                        if dest_opening_date and trans_dict['transaction_date'] < dest_opening_date:
                            logger.info(f"Skipping transfer to account {dest_account_id} dated {trans_dict['transaction_date']} - before opening date {dest_opening_date}")
                        else:
                            self._update_account_balance(cursor, trans_dict['transfer_account_id'], amount, 'transfer')
                            processed_transfers.add(trans_id)

                transactions_processed += 1

            # The ledger is the authority, to the cent. Replaying it rounds at every
            # step, which leaves old rows holding fractions of a cent a few cents
            # away from their own total.
            # Flagged rows stay out, as in the replay: re-counting them changes a
            # balance by whole amounts, which only the Data check repair may do.
            cursor.execute(f"""
                UPDATE accounts SET balance = (
                    SELECT {_REBUILT_BALANCE} FROM accounts a WHERE a.id = accounts.id)
                 WHERE account_type != 'investment'
                    OR (id IN ({_HOLDINGLESS_INVESTMENT_ACCOUNTS})
                        AND statement_date IS NULL)
            """)

            # Investment accounts with holdings carry no transactions of their
            # own — their balance is the portfolio, so replaying the ledger alone
            # would leave them at their opening balance. Re-price them once the
            # replay ends (those without holdings keep their ledger balance).
            investment_accounts = self._sync_all_investment_account_balances(cursor)

            logger.info(f"Recalculated balances for {len(accounts)} accounts "
                        f"({investment_accounts} investment account(s) re-valued)")
            logger.info(f"Processed {transactions_processed} transactions, skipped {historical_skipped} historical transactions")

            return {
                'accounts_updated': len(accounts),
                'transactions_processed': transactions_processed,
                'historical_skipped': historical_skipped
            }

    def add_balance_validation(self, validation_data: Dict[str, Any]) -> int:
        """
        Record a balance validation/check for an account.

        Args:
            validation_data: Dict with keys:
                - account_id: int
                - validation_date: str (ISO format date)
                - system_balance: float (current balance in app)
                - actual_balance: float (real balance from bank)
                - notes: str (optional)

        Returns:
            validation_id: int
        """
        with self.db_connection(commit=True) as conn:
            return self._insert_balance_validation(conn.cursor(), validation_data)

    def _insert_balance_validation(self, cursor, validation_data: Dict[str, Any]) -> int:
        """Body of add_balance_validation, running inside a managed connection."""
        system_balance = validation_data['system_balance']
        actual_balance = validation_data['actual_balance']
        difference = actual_balance - system_balance
        is_match = abs(difference) < 0.01  # Match if difference is less than 1 cent

        cursor.execute("""
            INSERT INTO balance_validations
            (account_id, validation_date, system_balance, actual_balance, difference, is_match, notes)
            VALUES (?, ?, ?, ?, ?, ?, ?)
        """, (
            validation_data['account_id'],
            validation_data['validation_date'],
            system_balance,
            actual_balance,
            difference,
            is_match,
            validation_data.get('notes', '')
        ))

        validation_id = cursor.lastrowid

        if is_match:
            logger.info(f"Balance validation {validation_id}: Match! Account {validation_data['account_id']}")
        else:
            logger.warning(f"Balance validation {validation_id}: Mismatch! Account {validation_data['account_id']}, Difference: {difference}")

        return validation_id

    def recalculate_account_balance(self, account_id: int) -> Dict[str, Any]:
        """Rebuild one account's balance from its own ledger.

        The global recalculation touches every account, which is a blunt answer
        to "this one account is off by 12 euros". Returns what changed so the
        caller can say whether it actually resolved anything.
        """
        with self.db_connection(commit=True) as conn:
            cursor = conn.cursor()
            cursor.execute(
                "SELECT account_type, balance, COALESCE(opening_balance, 0) AS opening, "
                "opening_date FROM accounts WHERE id = ?", (account_id,))
            account = cursor.fetchone()
            if not account:
                raise ValueError(f"Account {account_id} not found")

            before = round(account['balance'] or 0, 2)

            if account['account_type'] == 'investment':
                # Not a running total of transactions — it is the portfolio.
                self._sync_investment_account_balance(cursor, account_id)
            else:
                cursor.execute("""
                    SELECT COALESCE(SUM(amount), 0) AS total
                      FROM transactions
                     WHERE account_id = ? AND confirmed = 1
                       AND (? IS NULL OR transaction_date >= ?)
                """, (account_id, account['opening_date'], account['opening_date']))
                ledger = cursor.fetchone()['total']
                cursor.execute("UPDATE accounts SET balance = ROUND(?, 2) WHERE id = ?",
                               (account['opening'] + ledger, account_id))

            cursor.execute("SELECT balance FROM accounts WHERE id = ?", (account_id,))
            after = round(cursor.fetchone()['balance'], 2)

        logger.info(f"Recalculated account {account_id}: {before} -> {after}")
        return {'account_id': account_id, 'previous_balance': before,
                'new_balance': after, 'adjustment': round(after - before, 2)}

    def get_balance_validations(self, account_id: int, limit: int = 10) -> List[Dict[str, Any]]:
        """
        Get balance validation history for an account.

        Args:
            account_id: Account ID
            limit: Maximum number of validations to return (default 10)

        Returns:
            List of validation records, most recent first
        """
        with self.db_connection(commit=False) as conn:
            cursor = conn.cursor()

            cursor.execute("""
                SELECT bv.*, a.name as account_name, a.currency
                FROM balance_validations bv
                JOIN accounts a ON bv.account_id = a.id
                WHERE bv.account_id = ?
                ORDER BY bv.validation_date DESC, bv.created_at DESC
                LIMIT ?
            """, (account_id, limit))

            rows = cursor.fetchall()

            return [dict(row) for row in rows]

    def latest_matching_validation(self, account_id: int) -> Optional[Dict[str, Any]]:
        """The last check where the app agreed with the bank: the stamp a bank
        statement import starts after."""
        with self.db_connection(commit=False) as conn:
            row = conn.execute("""
                SELECT * FROM balance_validations
                 WHERE account_id = ? AND is_match = 1
                 ORDER BY validation_date DESC, created_at DESC
                 LIMIT 1
            """, (account_id,)).fetchone()
        return dict(row) if row else None

    def ledger_balance_on(self, account_id: int, day: str) -> Optional[float]:
        """The account's balance at the end of `day`, by the ledger's rules
        (`_LEDGER_BALANCE`): opening balance plus the confirmed rows from the
        opening date up to that day."""
        with self.db_connection(commit=False) as conn:
            row = conn.execute(f"SELECT {_LEDGER_BALANCE_ON} AS balance FROM accounts a WHERE a.id = ?",
                               (day, day, account_id)).fetchone()
        return row['balance'] if row else None

    def ledger_changes_by_day(self, account_id: int, after: str, until: str) -> Dict[str, float]:
        """What the ledger rows change on each day after `after` up to `until`,
        by the same rules as ledger_balance_on."""
        with self.db_connection(commit=False) as conn:
            rows = conn.execute("""
                SELECT day, ROUND(SUM(amount), 2) AS amount FROM (
                    SELECT t.transaction_date AS day, t.amount
                      FROM transactions t JOIN accounts a ON a.id = t.account_id
                     WHERE t.account_id = ? AND t.confirmed = 1
                       AND (a.opening_date IS NULL OR t.transaction_date >= a.opening_date)
                    UNION ALL
                    SELECT t.transaction_date, ABS(t.amount)
                      FROM transactions t JOIN accounts a ON a.id = t.transfer_account_id
                     WHERE t.transfer_account_id = ? AND t.is_transfer = 1
                       AND t.confirmed = 1 AND t.linked_transfer_id IS NULL
                       AND COALESCE(t.is_historical, 0) = 0
                       AND (a.opening_date IS NULL OR t.transaction_date >= a.opening_date)
                )
                 WHERE day > ? AND day <= ?
                 GROUP BY day
            """, (account_id, account_id, after, until)).fetchall()
        return {r['day']: r['amount'] for r in rows}

    def linked_investment_holdings(self, cash_account_id: int) -> List[Dict[str, Any]]:
        """Holdings of the investment accounts whose trades are paid from this
        account (`accounts.linked_account_id`), with their security's ISIN and name."""
        with self.db_connection(commit=False) as conn:
            rows = conn.execute("""
                SELECT h.id AS holding_id, h.account_id, a.name AS account_name,
                       COALESCE(NULLIF(TRIM(h.isin), ''), s.isin) AS isin,
                       s.name AS name, s.symbol AS symbol
                  FROM investment_holdings h
                  JOIN accounts a ON a.id = h.account_id
                  LEFT JOIN securities s ON s.id = h.security_id
                 WHERE a.linked_account_id = ?
                 ORDER BY h.id
            """, (cash_account_id,)).fetchall()
        return [dict(r) for r in rows]

    def trades_of_rows(self, row_ids: List[int]) -> Dict[int, Dict[str, Any]]:
        """For the cash rows of trades among `row_ids`: the trade, its type and
        date, and the investment account it is in."""
        if not row_ids:
            return {}
        marks = ','.join('?' * len(row_ids))
        with self.db_connection(commit=False) as conn:
            rows = conn.execute(f"""
                SELECT it.linked_transaction_id AS row_id, it.id AS trade_id,
                       it.transaction_type AS trade_type, it.transaction_date AS trade_date,
                       h.account_id AS investment_account_id, a.name AS investment_account_name
                  FROM investment_transactions it
                  JOIN investment_holdings h ON h.id = it.holding_id
                  JOIN accounts a ON a.id = h.account_id
                 WHERE it.linked_transaction_id IN ({marks})
            """, tuple(row_ids)).fetchall()
        return {r['row_id']: dict(r) for r in rows}

    def shares_traded(self, holding_ids: List[int], start: str, end: str) -> Dict[int, Dict[str, float]]:
        """Shares bought (+) and sold (-) per holding between two dates, with the
        number of trades."""
        if not holding_ids:
            return {}
        marks = ','.join('?' * len(holding_ids))
        with self.db_connection(commit=False) as conn:
            rows = conn.execute(f"""
                SELECT holding_id,
                       SUM(CASE transaction_type WHEN 'buy' THEN shares
                                                 WHEN 'sell' THEN -shares ELSE 0 END) AS shares,
                       SUM(CASE WHEN transaction_type IN ('buy', 'sell') THEN 1 ELSE 0 END) AS trades
                  FROM investment_transactions
                 WHERE holding_id IN ({marks}) AND transaction_date BETWEEN ? AND ?
                 GROUP BY holding_id
            """, (*holding_ids, start, end)).fetchall()
        return {r['holding_id']: {'shares': r['shares'] or 0.0, 'trades': r['trades'] or 0}
                for r in rows}

    def get_latest_balance_validation(self, account_id: int) -> Optional[Dict[str, Any]]:
        """
        Get the most recent balance validation for an account.

        Args:
            account_id: Account ID

        Returns:
            Validation record dict or None if no validations exist
        """
        validations = self.get_balance_validations(account_id, limit=1)
        return validations[0] if validations else None

    def get_all_latest_validations(self) -> List[Dict[str, Any]]:
        """
        Get the most recent balance validation for each account.

        Returns:
            List of latest validation records for all accounts
        """
        with self.db_connection(commit=False) as conn:
            cursor = conn.cursor()

            cursor.execute("""
                SELECT bv.*, a.name as account_name, a.currency
                FROM balance_validations bv
                JOIN accounts a ON bv.account_id = a.id
                WHERE bv.id IN (
                    SELECT MAX(id)
                    FROM balance_validations
                    GROUP BY account_id
                )
                ORDER BY bv.validation_date DESC
            """)

            rows = cursor.fetchall()

            return [dict(row) for row in rows]

    def calculate_balance_between_validations(self, account_id: int, start_date: Optional[str] = None, end_date: Optional[str] = None) -> Dict[str, Any]:
        """
        Calculate expected balance between two validation checkpoints.

        This method is used to verify account balance by:
        1. Starting from the most recent validation checkpoint (or opening balance)
        2. Adding/subtracting all non-historical transactions since that checkpoint
        3. Returning the calculated balance to compare with actual bank balance

        Args:
            account_id: Account ID
            start_date: Start date (ISO format). If None, uses most recent validation date.
            end_date: End date (ISO format). If None, uses today.

        Returns:
            Dict with:
                - starting_balance: float
                - starting_date: str
                - ending_date: str
                - transaction_count: int
                - calculated_balance: float
                - transactions: List[Dict] (for debugging)
        """
        from datetime import date as dt_date

        with self.db_connection(commit=False) as conn:
            cursor = conn.cursor()

            # Get account info
            cursor.execute("SELECT opening_date, opening_balance, balance FROM accounts WHERE id = ?", (account_id,))
            account = cursor.fetchone()
            if not account:
                raise ValueError(f"Account {account_id} not found")

            # Determine start date and starting balance
            if start_date is None:
                # Use most recent validation
                latest_validation = self.get_latest_balance_validation(account_id)
                if latest_validation:
                    start_date = latest_validation['validation_date']
                    starting_balance = latest_validation['actual_balance']
                    logger.info(f"Using last validation checkpoint: {start_date} with balance {starting_balance}")
                else:
                    # No validation exists, use opening balance
                    start_date = account['opening_date']
                    starting_balance = account['opening_balance'] if account['opening_balance'] is not None else 0
                    logger.info(f"No validation found, using opening balance: {starting_balance} from {start_date}")
            else:
                # Start date provided, find validation at or before that date
                cursor.execute("""
                    SELECT actual_balance, validation_date
                    FROM balance_validations
                    WHERE account_id = ? AND validation_date <= ?
                    ORDER BY validation_date DESC
                    LIMIT 1
                """, (account_id, start_date))
                validation = cursor.fetchone()
                if validation:
                    starting_balance = validation['actual_balance']
                    start_date = validation['validation_date']
                else:
                    starting_balance = account['opening_balance'] if account['opening_balance'] is not None else 0
                    start_date = account['opening_date']

            # Determine end date
            if end_date is None:
                end_date = dt_date.today().isoformat()

            # Get all non-historical confirmed transactions between start and end date
            cursor.execute("""
                SELECT t.*, tt.category, tt.name as type_name, ts.name as subtype_name
                FROM transactions t
                JOIN transaction_types tt ON t.type_id = tt.id
                LEFT JOIN transaction_subtypes ts ON t.subtype_id = ts.id
                WHERE t.account_id = ?
                  AND t.transaction_date > ?
                  AND t.transaction_date <= ?
                  AND t.confirmed = 1
                  AND t.is_historical = 0
                ORDER BY t.transaction_date ASC, t.created_at ASC
            """, (account_id, start_date, end_date))

            transactions = cursor.fetchall()

            # Calculate balance changes
            balance = starting_balance
            transaction_list = []

            for trans in transactions:
                trans_dict = dict(trans)
                category = trans_dict['category']
                amount = trans_dict['amount']

                # Calculate impact on balance
                # Amounts are already signed (income=positive, expense=negative, transfer=signed)
                balance += amount
                impact = amount

                transaction_list.append({
                    'id': trans_dict['id'],
                    'date': trans_dict['transaction_date'],
                    'type': trans_dict['type_name'],
                    'subtype': trans_dict['subtype_name'],
                    'amount': amount,
                    'impact': impact,
                    'balance_after': balance,
                    'destinataire': trans_dict['destinataire']
                })

            return {
                'starting_balance': starting_balance,
                'starting_date': start_date,
                'ending_date': end_date,
                'transaction_count': len(transactions),
                'calculated_balance': balance,
                'transactions': transaction_list
            }

    # ==================== WORK PROFILES ====================

    def add_or_update_work_profile(self, profile_data: Dict[str, Any]) -> int:
        """
        Add or update a work profile for an owner.

        Args:
            profile_data: Dict with keys:
                - owner_id: int
                - monthly_salary: float (net salary after taxes)
                - working_hours_per_month: float
                - currency: str (optional, defaults to 'EUR')

        Returns:
            profile_id: int
        """
        with self.db_connection(commit=True) as conn:
            cursor = conn.cursor()

            # Calculate hourly rate (from the salary lines, it is worked out
            # again on every read: see work_profile_rates)
            monthly_salary = profile_data.get('monthly_salary') or 0
            working_hours = profile_data['working_hours_per_month']
            hourly_rate = monthly_salary / working_hours if working_hours > 0 else 0

            # Check if profile exists
            cursor.execute("SELECT id FROM work_profiles WHERE owner_id = ?", (profile_data['owner_id'],))
            existing = cursor.fetchone()

            if existing:
                # Update existing profile
                cursor.execute("""
                    UPDATE work_profiles
                    SET monthly_salary = ?, working_hours_per_month = ?, hourly_rate = ?,
                        currency = ?, tax_rate = ?, salary_source = ?, salary_months = ?,
                        updated_at = CURRENT_TIMESTAMP
                    WHERE owner_id = ?
                """, (
                    monthly_salary,
                    working_hours,
                    hourly_rate,
                    profile_data.get('currency', 'EUR'),
                    profile_data.get('tax_rate', 0),
                    profile_data.get('salary_source') or 'manual',
                    profile_data.get('salary_months') or 12,
                    profile_data['owner_id']
                ))
                profile_id = existing['id']
                logger.info(f"Updated work profile for owner {profile_data['owner_id']}")
            else:
                # Insert new profile
                cursor.execute("""
                    INSERT INTO work_profiles
                    (owner_id, monthly_salary, working_hours_per_month, hourly_rate, currency,
                     tax_rate, salary_source, salary_months)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """, (
                    profile_data['owner_id'],
                    monthly_salary,
                    working_hours,
                    hourly_rate,
                    profile_data.get('currency', 'EUR'),
                    profile_data.get('tax_rate', 0),
                    profile_data.get('salary_source') or 'manual',
                    profile_data.get('salary_months') or 12,
                ))
                profile_id = cursor.lastrowid
                logger.info(f"Created work profile for owner {profile_data['owner_id']}")


            return profile_id

    def salary_from_lines(self, owner_id: int, months: int, currency: str) -> Dict[str, Any]:
        """What one person earns a month, from the salary lines recorded.

        The average pay received per month over the last `months` months: the
        lines of the Salary category (bonus and overtime included, as part of
        what a month of work earns; reimbursements left out) owned by that
        person, each converted to `currency` at the rate of its date. A month
        with no pay at all is not counted as zero (before a first salary, say).
        """
        with self.db_connection(commit=False) as conn:
            rows = conn.execute("""
                SELECT t.amount, t.transaction_date, a.currency
                  FROM transactions t
                  JOIN accounts a ON a.id = t.account_id
                  JOIN transaction_types tt ON tt.id = t.type_id
                  JOIN transaction_subtypes ts ON ts.id = t.subtype_id
                 WHERE tt.name = 'Salary' AND LOWER(ts.name) NOT LIKE '%reimburs%'
                   AND t.amount > 0 AND t.refund_of_id IS NULL AND t.confirmed = 1
                   AND COALESCE(t.owner_id, a.owner_id) = ?
                   AND t.transaction_date > DATE('now', 'localtime', ?)
                   AND t.transaction_date <= DATE('now', 'localtime')
                 ORDER BY t.transaction_date
            """, (owner_id, f"-{int(months)} months")).fetchall()
        rates = self.get_rate_book()
        total = sum(rates.convert(r['amount'], r['currency'], currency, r['transaction_date'])
                    for r in rows)
        paid_months = {r['transaction_date'][:7] for r in rows}
        return {
            'monthly_average': round(total / len(paid_months), 2) if paid_months else 0.0,
            'payments': len(rows),
            'months_paid': len(paid_months),
            'months': int(months),
            'first_date': rows[0]['transaction_date'] if rows else None,
            'last_date': rows[-1]['transaction_date'] if rows else None,
            'total': round(total, 2),
        }

    def effective_work_profile(self, profile: Dict[str, Any]) -> Dict[str, Any]:
        """A profile with the salary and hourly rate in force: from the salary
        lines when it is set so, otherwise as typed."""
        profile = dict(profile)
        hours = profile.get('working_hours_per_month') or 0
        if profile.get('salary_source') == 'lines':
            info = self.salary_from_lines(profile['owner_id'], profile.get('salary_months') or 12,
                                          profile.get('currency') or 'EUR')
            profile['salary_info'] = info
            profile['monthly_salary'] = info['monthly_average']
        profile['hourly_rate'] = profile['monthly_salary'] / hours if hours > 0 else 0
        return profile

    def get_work_profile(self, owner_id: int) -> Optional[Dict[str, Any]]:
        """
        Get work profile for a specific owner.

        Args:
            owner_id: Owner ID

        Returns:
            Profile dict or None if not found
        """
        with self.db_connection(commit=False) as conn:
            cursor = conn.cursor()

            cursor.execute("""
                SELECT wp.*, o.name as owner_name
                FROM work_profiles wp
                JOIN owners o ON wp.owner_id = o.id
                WHERE wp.owner_id = ?
            """, (owner_id,))

            row = cursor.fetchone()

        return self.effective_work_profile(dict(row)) if row else None

    def get_all_work_profiles(self) -> List[Dict[str, Any]]:
        """
        Get all work profiles.

        Returns:
            List of profile dicts
        """
        with self.db_connection(commit=False) as conn:
            cursor = conn.cursor()

            cursor.execute("""
                SELECT wp.*, o.name as owner_name
                FROM work_profiles wp
                JOIN owners o ON wp.owner_id = o.id
                ORDER BY o.name
            """)

            rows = cursor.fetchall()

        return [self.effective_work_profile(dict(row)) for row in rows]

    def delete_work_profile(self, owner_id: int) -> bool:
        """
        Delete work profile for an owner.

        Args:
            owner_id: Owner ID

        Returns:
            True if deleted, False otherwise
        """
        with self.db_connection(commit=True) as conn:
            cursor = conn.cursor()

            cursor.execute("DELETE FROM work_profiles WHERE owner_id = ?", (owner_id,))
            success = cursor.rowcount > 0


            if success:
                logger.info(f"Deleted work profile for owner {owner_id}")

            return success

    # ==================== TRANSACTION TYPES ====================

    def get_types(self) -> List[Dict[str, Any]]:
        """Get all transaction types."""
        with self.db_connection(commit=False) as conn:
            cursor = conn.cursor()
            cursor.execute("SELECT * FROM transaction_types ORDER BY name")
            rows = cursor.fetchall()
            return [dict(row) for row in rows]

    def get_subtypes(self, type_id: Optional[int] = None) -> List[Dict[str, Any]]:
        """Get subtypes, optionally filtered by type."""
        with self.db_connection(commit=False) as conn:
            cursor = conn.cursor()

            if type_id:
                cursor.execute("""
                    SELECT s.*, t.name as type_name 
                    FROM transaction_subtypes s
                    JOIN transaction_types t ON s.type_id = t.id
                    WHERE s.type_id = ?
                    ORDER BY s.name
                """, (type_id,))
            else:
                cursor.execute("""
                    SELECT s.*, t.name as type_name 
                    FROM transaction_subtypes s
                    JOIN transaction_types t ON s.type_id = t.id
                    ORDER BY t.name, s.name
                """)

            rows = cursor.fetchall()
            return [dict(row) for row in rows]

    # ==================== RECIPIENTS ====================
    #
    # A recipient is still stored on each transaction as text (destinataire);
    # the mobile app, the categoriser and the CSV import all read it there. The
    # `recipients` table is the catalogue on top: it lets a recipient exist
    # before any transaction uses it, so it can be added and deleted, and it
    # holds the one spelling of a name. Names are unique regardless of case,
    # so "Lidl" and "LIDL" are the same recipient.
    #
    # Only rows matching _PAYEE_ROW are recipients. Transfers, investment trades
    # and debt payments carry an account, holding or creditor name; nothing
    # here lists, renames or rewrites them.

    def _sync_recipients(self, cursor) -> None:
        """Create the catalogue if missing and add every payee not yet in it.

        Runs at startup and before each read, because restoring a backup swaps
        the database file without running _init_database again: the catalogue
        may be missing, or older than the ledger it describes.

        When a name is stored with several spellings, the most used one is
        inserted first and becomes the recipient's name; on a tie, the one
        used first.
        """
        self._ensure_recipients_table(cursor)
        # NOT EXISTS keeps this a no-op when nothing is missing: an ignored
        # insert still consumes an AUTOINCREMENT id and writes to disk, and this
        # runs on every read. OR IGNORE only catches two new spellings of one
        # name arriving together.
        cursor.execute(f"""
            INSERT OR IGNORE INTO recipients (name)
            SELECT TRIM(t.destinataire)
              FROM transactions t
             WHERE {_PAYEE_ROW}
               AND NOT EXISTS (SELECT 1 FROM recipients r
                                WHERE r.name = TRIM(t.destinataire))
             GROUP BY TRIM(t.destinataire)
             ORDER BY COUNT(*) DESC, MIN(t.id)
        """)

    def _recipient_spelling(self, cursor, name: str) -> str:
        """The spelling to store for a payee someone typed.

        Reuses the catalogue's spelling when the name is already known in any
        case, so typing "LIDL" files the transaction under "Lidl". A new name
        is tidied and added to the catalogue.
        """
        tidy = normalise_recipient(name)
        if not tidy:
            return tidy
        self._ensure_recipients_table(cursor)
        known = cursor.execute(
            "SELECT name FROM recipients WHERE name = ?", (tidy,)).fetchone()
        if known:
            return known['name']
        cursor.execute("INSERT INTO recipients (name) VALUES (?)", (tidy,))
        return tidy

    def _ensure_recipients_table(self, cursor) -> None:
        """The catalogue table, created if missing. Cheap enough for every write."""
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS recipients (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL UNIQUE COLLATE NOCASE,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        """)

    def _is_app_written_row(self, cursor, transaction_id: int) -> bool:
        """Whether an investment trade or a debt payment wrote this row."""
        return cursor.execute(
            f"SELECT 1 WHERE ? IN ({_APP_WRITTEN_ROW_IDS})",
            (transaction_id,)).fetchone() is not None

    def _recipient_usage(self, cursor, name: str) -> int:
        """How many typed-payee transactions use this name, in any case."""
        return cursor.execute(
            f"SELECT COUNT(*) FROM transactions t "
            f"WHERE {_PAYEE_ROW} AND LOWER(TRIM(t.destinataire)) = LOWER(?)",
            (name,)).fetchone()[0]

    #: Each stored spelling of a typed payee, with its use count and date range.
    _SPELLINGS_CTE = f"""
        WITH spellings AS (
            SELECT t.destinataire AS spelled,
                   COUNT(*) AS uses,
                   MIN(t.transaction_date) AS first_used,
                   MAX(t.transaction_date) AS last_used
              FROM transactions t
             WHERE {_PAYEE_ROW}
             GROUP BY t.destinataire
        )
    """

    def get_recipients(self) -> List[Dict[str, Any]]:
        """Every recipient with its usage.

        transaction_count covers every spelling of the name. variant_count is
        how many of those transactions are not spelled like the recipient —
        what "unify duplicates" would rewrite.
        """
        with self.db_connection(commit=True) as conn:
            cursor = conn.cursor()
            self._sync_recipients(cursor)
            rows = cursor.execute(self._SPELLINGS_CTE + """
                SELECT r.id, r.name, r.created_at,
                       COALESCE(SUM(s.uses), 0) AS transaction_count,
                       MIN(s.first_used) AS first_used,
                       MAX(s.last_used) AS last_used,
                       COALESCE(SUM(CASE WHEN s.spelled != r.name COLLATE BINARY
                                         THEN s.uses END), 0) AS variant_count
                  FROM recipients r
                  LEFT JOIN spellings s ON LOWER(TRIM(s.spelled)) = LOWER(r.name)
                 GROUP BY r.id
                 ORDER BY r.name COLLATE NOCASE
            """).fetchall()
        return [dict(row) for row in rows]

    def get_recipient_names(self, limit: int = 500) -> List[str]:
        """Names offered by the recipient field of the transaction form.

        The catalogue, plus the account, holding and creditor names the app
        writes itself, which the field has always offered.
        """
        with self.db_connection(commit=True) as conn:
            cursor = conn.cursor()
            self._sync_recipients(cursor)
            rows = cursor.execute(f"""
                SELECT name FROM recipients
                UNION
                SELECT TRIM(t.destinataire)
                  FROM transactions t
                 WHERE NOT {_PAYEE_ROW}
                   AND TRIM(COALESCE(t.destinataire, '')) != ''
                   AND LOWER(TRIM(t.destinataire)) NOT IN (SELECT LOWER(name) FROM recipients)
                 ORDER BY 1 COLLATE NOCASE
                 LIMIT ?
            """, (limit,)).fetchall()
        return [row[0] for row in rows]

    def add_recipient(self, name: str) -> Dict[str, Any]:
        """Create a recipient no transaction uses yet.

        Raises ValueError for an empty name, DatabaseIntegrityError when the
        name exists already in any case.
        """
        target = normalise_recipient(name)
        if not target:
            raise ValueError("A recipient needs a name")

        with self.db_connection(commit=True) as conn:
            cursor = conn.cursor()
            self._sync_recipients(cursor)
            existing = cursor.execute(
                "SELECT name FROM recipients WHERE name = ?", (target,)).fetchone()
            if existing:
                raise DatabaseIntegrityError(
                    f"'{existing['name']}' already exists")
            cursor.execute("INSERT INTO recipients (name) VALUES (?)", (target,))
            recipient_id = cursor.lastrowid

        logger.info(f"Added recipient '{target}' (ID: {recipient_id})")
        return {'id': recipient_id, 'name': target}

    def rename_recipient(self, recipient_id: int, new_name: str,
                         apply_changes: bool = False) -> Optional[Dict[str, Any]]:
        """Rename a recipient and every transaction filed under it.

        When another recipient already has the new name (in any case), the two
        merge: both sets of transactions end up under the new name and the
        other recipient disappears. That is usually the point, but it is not
        obvious from a rename dialog, so callers preview first
        (apply_changes=False) and confirm.

        Changing only the case ("LIDL" to "Lidl") is a rename like any other.
        Nothing but the label changes: no amount, account or balance is touched,
        and neither is any transfer, investment or debt row.

        Returns None when the recipient does not exist.
        """
        target = normalise_recipient(new_name)
        if not target:
            raise ValueError("The new name cannot be empty")

        with self.db_connection(commit=apply_changes) as conn:
            cursor = conn.cursor()
            self._sync_recipients(cursor)
            recipient = cursor.execute(
                "SELECT id, name FROM recipients WHERE id = ?", (recipient_id,)).fetchone()
            if not recipient:
                return None
            old_name = recipient['name']
            if target == old_name:
                raise ValueError(f"'{old_name}' is already spelled that way")

            other = cursor.execute(
                "SELECT id, name FROM recipients WHERE name = ? AND id != ?",
                (target, recipient_id)).fetchone()

            result = {
                'id': recipient_id,
                'old_name': old_name,
                'new_name': target,
                'affected': self._recipient_usage(cursor, old_name),
                'existing_count': self._recipient_usage(cursor, other['name']) if other else 0,
                'merges_into_existing': other is not None,
                'applied': False,
            }
            if not apply_changes:
                return result

            if other:
                cursor.execute("DELETE FROM recipients WHERE id = ?", (other['id'],))
            cursor.execute("UPDATE recipients SET name = ? WHERE id = ?",
                           (target, recipient_id))
            cursor.execute(f"""
                UPDATE transactions SET destinataire = ?
                 WHERE id IN (SELECT t.id FROM transactions t
                               WHERE {_PAYEE_ROW}
                                 AND LOWER(TRIM(t.destinataire)) IN (LOWER(?), LOWER(?)))
            """, (target, old_name, target))

        result['applied'] = True
        logger.info(f"Renamed recipient '{old_name}' to '{target}' on {result['affected']} transaction(s)"
                    + (f", merged with {result['existing_count']} existing" if other else ""))
        return result

    def delete_recipient(self, recipient_id: int) -> bool:
        """Delete a recipient no transaction uses.

        Raises RecordInUseError while any transaction still carries the name:
        rename or merge it first. Returns False when it does not exist.
        """
        with self.db_connection(commit=True) as conn:
            cursor = conn.cursor()
            recipient = cursor.execute(
                "SELECT id, name FROM recipients WHERE id = ?", (recipient_id,)).fetchone()
            if not recipient:
                return False
            used = self._recipient_usage(cursor, recipient['name'])
            if used:
                raise RecordInUseError(
                    f"'{recipient['name']}' is used by {used} transaction"
                    f"{'s' if used != 1 else ''}. Merge it into another recipient first.")
            cursor.execute("DELETE FROM recipients WHERE id = ?", (recipient_id,))

        logger.info(f"Deleted recipient '{recipient['name']}' (ID: {recipient_id})")
        return True

    def _recipient_duplicates(self, cursor) -> List[Dict[str, Any]]:
        """Recipients whose transactions are stored under several spellings.

        The spelling kept is the most used one; on a tie, the recipient's
        current name.
        """
        rows = cursor.execute(self._SPELLINGS_CTE + """
            SELECT r.id, r.name, s.spelled, s.uses
              FROM recipients r
              JOIN spellings s ON LOWER(TRIM(s.spelled)) = LOWER(r.name)
             ORDER BY r.name COLLATE NOCASE, s.uses DESC
        """).fetchall()

        by_recipient: Dict[int, Dict[str, Any]] = {}
        for row in rows:
            group = by_recipient.setdefault(
                row['id'], {'id': row['id'], 'name': row['name'], 'stored': {}})
            group['stored'][row['spelled']] = row['uses']

        duplicates = []
        for group in by_recipient.values():
            # Spellings as shown: surrounding spaces are not worth listing apart.
            shown: Dict[str, int] = {}
            for spelled, uses in group['stored'].items():
                shown[spelled.strip()] = shown.get(spelled.strip(), 0) + uses
            keep = max(shown, key=lambda s: (shown[s], s == group['name']))
            affected = sum(uses for spelled, uses in group['stored'].items()
                           if spelled != keep)
            if affected == 0 and keep == group['name']:
                continue
            duplicates.append({
                'id': group['id'],
                'name': group['name'],
                'keep': keep,
                'spellings': [{'name': s, 'transaction_count': n}
                              for s, n in sorted(shown.items(), key=lambda i: -i[1])],
                'affected': affected,
            })
        return duplicates

    def get_recipient_duplicates(self) -> List[Dict[str, Any]]:
        """Preview of unify_recipient_duplicates: what would change, and how."""
        with self.db_connection(commit=True) as conn:
            cursor = conn.cursor()
            self._sync_recipients(cursor)
            return self._recipient_duplicates(cursor)

    def unify_recipient_duplicates(self) -> Dict[str, int]:
        """Store every recipient's transactions under one spelling.

        "LIDL" and "Lidl" are one recipient already; this rewrites the older
        transactions saved before that was the case, keeping the spelling each
        recipient uses most. Nothing but the label changes.
        """
        with self.db_connection(commit=True) as conn:
            cursor = conn.cursor()
            self._sync_recipients(cursor)
            duplicates = self._recipient_duplicates(cursor)
            for group in duplicates:
                cursor.execute("UPDATE recipients SET name = ? WHERE id = ?",
                               (group['keep'], group['id']))
                cursor.execute(f"""
                    UPDATE transactions SET destinataire = ?
                     WHERE id IN (SELECT t.id FROM transactions t
                                   WHERE {_PAYEE_ROW}
                                     AND LOWER(TRIM(t.destinataire)) = LOWER(?)
                                     AND t.destinataire != ?)
                """, (group['keep'], group['keep'], group['keep']))

        rewritten = sum(g['affected'] for g in duplicates)
        logger.info(f"Unified {len(duplicates)} recipient(s), rewrote {rewritten} transaction(s)")
        return {'recipients': len(duplicates), 'transactions': rewritten}

    def get_distinct_recipients(self, limit: int = 100) -> List[str]:
        """Get distinct recipients from transactions, ordered by most recent usage."""
        with self.db_connection(commit=False) as conn:
            cursor = conn.cursor()

            cursor.execute("""
                -- One entry per payee regardless of how it was capitalised.
                SELECT DISTINCT destinataire
                FROM transactions
                WHERE destinataire IS NOT NULL AND destinataire != ''
                ORDER BY id DESC
                LIMIT ?
            """, (limit,))

            rows = cursor.fetchall()

            # Return unique recipients (removing duplicates while preserving order)
            recipients = []
            seen = set()
            for row in rows:
                recipient = row['destinataire']
                if recipient and recipient not in seen:
                    recipients.append(recipient)
                    seen.add(recipient)

            return sorted(recipients)  # Sort alphabetically for easier selection

    def get_first_transaction_year(self) -> int:
        """Get the year of the first transaction in the database."""
        # This one never closed its connection at all — not only on failure, but
        # on the happy path too, leaking one per call.
        with self.db_connection(commit=False) as conn:
            result = conn.execute("""
                SELECT MIN(strftime('%Y', transaction_date)) as first_year
                FROM transactions
                WHERE confirmed = 1
            """).fetchone()

        if result and result['first_year']:
            return int(result['first_year'])
        return datetime.now().year

    def get_distinct_tags(self, limit: int = 100) -> List[str]:
        """Get distinct tags from transactions and envelopes, ordered by most recent usage."""
        with self.db_connection(commit=False) as conn:
            cursor = conn.cursor()

            # Get tags from transactions
            cursor.execute("""
                SELECT DISTINCT tags
                FROM transactions
                WHERE tags IS NOT NULL AND tags != ''
                ORDER BY id DESC
                LIMIT ?
            """, (limit,))

            transaction_rows = cursor.fetchall()

            # Get tags from envelopes
            cursor.execute("""
                SELECT DISTINCT tags
                FROM envelopes
                WHERE tags IS NOT NULL AND tags != ''
                ORDER BY id DESC
            """)

            envelope_rows = cursor.fetchall()

            # Parse tags (they might be comma-separated) and return unique tags
            all_tags = []
            seen = set()

            # Process transaction tags
            for row in transaction_rows:
                tags_str = row['tags']
                if tags_str:
                    # Split by comma and clean up whitespace
                    tags_list = [tag.strip() for tag in tags_str.split(',') if tag.strip()]
                    for tag in tags_list:
                        if tag and tag not in seen:
                            all_tags.append(tag)
                            seen.add(tag)

            # Process envelope tags
            for row in envelope_rows:
                tags_str = row['tags']
                if tags_str:
                    # Split by comma and clean up whitespace
                    tags_list = [tag.strip() for tag in tags_str.split(',') if tag.strip()]
                    for tag in tags_list:
                        if tag and tag not in seen:
                            all_tags.append(tag)
                            seen.add(tag)

            return sorted(all_tags)  # Sort alphabetically for easier selection

    def add_type(self, name: str, category: str, icon: str = None, color: str = None) -> int:
        """Add a new transaction type."""
        with self.db_connection(commit=True) as conn:
            cursor = conn.cursor()
            cursor.execute(
                "INSERT INTO transaction_types (name, category, icon, color) VALUES (?, ?, ?, ?)",
                (name, category, icon, color)
            )
            type_id = cursor.lastrowid
            logger.info(f"Added type: {name}")
            return type_id

    def add_subtype(self, type_id: int, name: str) -> int:
        """Add a new transaction subtype."""
        with self.db_connection(commit=True) as conn:
            cursor = conn.cursor()
            cursor.execute(
                "INSERT INTO transaction_subtypes (type_id, name) VALUES (?, ?)",
                (type_id, name)
            )
            subtype_id = cursor.lastrowid
            logger.info(f"Added subtype: {name}")
            return subtype_id

    def update_type(self, type_id: int, updates: Dict[str, Any]) -> bool:
        """Update an existing transaction type."""
        # Whitelist allowed columns to prevent SQL injection
        ALLOWED_COLUMNS = {'name', 'category', 'icon', 'color'}
        updates = {k: v for k, v in updates.items() if k in ALLOWED_COLUMNS}
        if not updates:
            return False

        conn = self._get_connection()
        try:
            cursor = conn.cursor()

            # A loan's capital filed as an expense would count as spending, and
            # the rows themselves cannot be edited to correct it.
            current = cursor.execute("SELECT name, category FROM transaction_types WHERE id = ?",
                                     (type_id,)).fetchone()
            if current and current['name'] in _APP_MANAGED_TYPE_NAMES and (
                    updates.get('name', current['name']) != current['name']
                    or updates.get('category', current['category']) != current['category']):
                raise ValueError(
                    f"\"{current['name']}\" is managed by the app: its name and kind cannot "
                    "change (its icon and colour can)")
            if current and updates.get('category', current['category']) != current['category']:
                locked = cursor.execute(f"""
                    SELECT 1 FROM transactions t
                     WHERE t.type_id = ? AND t.id IN ({_APP_WRITTEN_ROW_IDS}) LIMIT 1
                """, (type_id,)).fetchone()
                if locked:
                    raise ValueError(
                        "This category holds rows written by loan payments or trades, "
                        "so its kind cannot change")

            set_clause = ", ".join([f"{key} = ?" for key in updates.keys()])
            values = list(updates.values()) + [type_id]

            cursor.execute(f"UPDATE transaction_types SET {set_clause} WHERE id = ?", values)

            success = cursor.rowcount > 0
            conn.commit()
            return success
        finally:
            conn.close()

    def delete_type(self, type_id: int) -> bool:
        """Delete a type if not used."""
        with self.db_connection(commit=True) as conn:
            cursor = conn.cursor()
            row = cursor.execute("SELECT name FROM transaction_types WHERE id = ?",
                                 (type_id,)).fetchone()
            if row and row['name'] in _APP_MANAGED_TYPE_NAMES:
                raise ValueError(f"\"{row['name']}\" is managed by the app and cannot be deleted")
        
            # Check if type has transactions
            cursor.execute("SELECT COUNT(*) FROM transactions WHERE type_id = ?", (type_id,))
            if cursor.fetchone()[0] > 0:
                return False
        
            cursor.execute("DELETE FROM transaction_types WHERE id = ?", (type_id,))
            success = cursor.rowcount > 0
            return success

    def update_subtype(self, subtype_id: int, updates: Dict[str, Any]) -> bool:
        """Update an existing subtype."""
        # Whitelist allowed columns to prevent SQL injection
        ALLOWED_COLUMNS = {'name', 'type_id'}
        updates = {k: v for k, v in updates.items() if k in ALLOWED_COLUMNS}
        if not updates:
            return False

        with self.db_connection(commit=True) as conn:
            cursor = conn.cursor()
            if self._is_app_owned_subtype(cursor, subtype_id):
                raise ValueError("This subcategory is managed by the app and cannot be renamed or moved")
            if 'type_id' in updates and self._type_name(cursor, updates['type_id']) in (
                    'Investments', 'Debt Interest', 'Debt Principal'):
                raise ValueError("Only the app files subcategories under that category")

            set_clause = ", ".join([f"{key} = ?" for key in updates.keys()])
            values = list(updates.values()) + [subtype_id]

            cursor.execute(f"UPDATE transaction_subtypes SET {set_clause} WHERE id = ?", values)
            success = cursor.rowcount > 0

            # Moved to another category: its rows go with it. They kept the old
            # category, so totals and filters still counted them there.
            if success and 'type_id' in updates:
                cursor.execute("UPDATE transactions SET type_id = ? WHERE subtype_id = ?",
                               (updates['type_id'], subtype_id))
            return success

    @staticmethod
    def _type_name(cursor, type_id) -> Optional[str]:
        row = cursor.execute("SELECT name FROM transaction_types WHERE id = ?", (type_id,)).fetchone()
        return row['name'] if row else None

    @staticmethod
    def _is_app_owned_subtype(cursor, subtype_id) -> bool:
        return cursor.execute(f"SELECT 1 WHERE ? IN ({_APP_OWNED_SUBTYPE_IDS})",
                              (subtype_id,)).fetchone() is not None

    def category_usage(self) -> Dict[int, Dict[str, int]]:
        """Per subcategory: its rows, and those entered by hand (not written by
        a trade or loan payment)."""
        with self.db_connection(commit=False) as conn:
            return {row['subtype_id']: {'count': row['n'], 'manual': row['manual']}
                    for row in conn.execute(f"""
                        SELECT subtype_id, COUNT(*) AS n,
                               SUM(CASE WHEN id IN ({_APP_WRITTEN_ROW_IDS}) THEN 0 ELSE 1 END) AS manual
                          FROM transactions GROUP BY subtype_id""")}

    def move_subtype_rows(self, from_subtype: int, to_subtype: int) -> int:
        """Move the rows entered by hand under one subcategory to another."""
        if to_subtype == from_subtype:
            raise ValueError("Choose another subcategory")
        with self.db_connection(commit=False) as conn:
            ids = [r['id'] for r in conn.execute(
                "SELECT id FROM transactions WHERE subtype_id = ?", (from_subtype,))]
        return self.recategorize(ids, to_subtype)['moved']

    def recategorize(self, transaction_ids: List[int], to_subtype: int) -> Dict[str, int]:
        """Give lines another category and subcategory, e.g. lines ticked on the
        Transactions page or those of a subcategory being emptied.

        Rows written by a trade or loan payment stay (their category is the
        app's), and so do refunds, which take their expense's category; a refund
        of a moved expense follows it. A transfer between your accounts only
        goes to a transfer category. Returns {moved, skipped}.
        """
        with self.db_connection(commit=True) as conn:
            cursor = conn.cursor()
            target = cursor.execute("""
                SELECT ts.id, ts.type_id, tt.category FROM transaction_subtypes ts
                  JOIN transaction_types tt ON tt.id = ts.type_id WHERE ts.id = ?
            """, (to_subtype,)).fetchone()
            if not target:
                raise ValueError("Choose the subcategory to move them to")
            if self._is_app_owned_subtype(cursor, to_subtype):
                raise ValueError("Only the app files rows under that subcategory")
            ids = sorted({int(i) for i in transaction_ids})
            if not ids:
                return {'moved': 0, 'skipped': 0}
            marks = ",".join("?" * len(ids))
            rows = [r['id'] for r in cursor.execute(f"""
                SELECT id FROM transactions
                 WHERE id IN ({marks}) AND id NOT IN ({_APP_WRITTEN_ROW_IDS})
                   AND refund_of_id IS NULL
            """, ids)]
            if rows:
                marks = ",".join("?" * len(rows))
                transfers = cursor.execute(f"""
                    SELECT COUNT(*) FROM transactions WHERE id IN ({marks})
                       AND (linked_transfer_id IS NOT NULL OR COALESCE(is_transfer, 0) = 1)
                """, rows).fetchone()[0]
                if transfers and target['category'] != 'transfer':
                    raise ValueError(
                        f"{transfers} of these lines are transfers between your accounts: they "
                        "can only go to a transfer category")
                cursor.execute(f"UPDATE transactions SET type_id = ?, subtype_id = ? WHERE id IN ({marks})",
                               [target['type_id'], to_subtype, *rows])
                # Refunds take their expense's category.
                cursor.execute(f"UPDATE transactions SET type_id = ?, subtype_id = ? WHERE refund_of_id IN ({marks})",
                               [target['type_id'], to_subtype, *rows])
            logger.info(f"Recategorized {len(rows)} row(s) to subtype {to_subtype}")
            return {'moved': len(rows), 'skipped': len(ids) - len(rows)}

    def delete_subtype(self, subtype_id: int) -> bool:
        """Delete a subtype if not used."""
        with self.db_connection(commit=True) as conn:
            cursor = conn.cursor()
            if self._is_app_owned_subtype(cursor, subtype_id):
                raise ValueError("This subcategory is managed by the app and cannot be deleted")
        
            # Check if subtype has transactions
            cursor.execute("SELECT COUNT(*) FROM transactions WHERE subtype_id = ?", (subtype_id,))
            if cursor.fetchone()[0] > 0:
                return False
        
            cursor.execute("DELETE FROM transaction_subtypes WHERE id = ?", (subtype_id,))
            success = cursor.rowcount > 0
            return success

    # ==================== TRANSACTIONS ====================

    def _update_account_balance(self, cursor, account_id: int, amount: float, transaction_category: str) -> None:
        """
        Helper method to update account balance based on transaction.

        Args:
            cursor: Database cursor
            account_id: Account to update
            amount: Transaction amount (already signed: negative for expenses, positive for income)
            transaction_category: 'income', 'expense', or 'transfer'
        """
        if transaction_category not in ('income', 'expense', 'transfer'):
            return

        # The amount already carries its sign for all three categories, so the
        # update is the same in each case: add it.
        #
        # ROUND to 2 decimals keeps the running counter on exact cent values.
        # Float error alone is tiny — measured at ~5e-9 EUR over 4000 writes, so
        # it would take billions of operations to reach a single cent — but
        # rounding means any non-zero difference between this counter and the
        # ledger is a logic bug rather than accumulated noise, which is what
        # makes verify_balances() a usable signal.
        cursor.execute("""
            UPDATE accounts
            SET balance = ROUND(balance + ?, 2)
            WHERE id = ?
        """, (amount, account_id))

        logger.debug(f"Updated balance for account {account_id}: {transaction_category} {amount}")

    # ── Statement values ─────────────────────────────────────────────────
    #
    # A savings contract (a fonds euros, a gold savings plan) has no market
    # price: its provider says what it is worth. That value is typed now and
    # then with its date; until the next one, what was paid in since is added
    # to it, so a monthly payment counts the day it is made. Before the first
    # statement, the usual rule applies (what was paid). Every valuation goes
    # through these two: the balance, the net worth trend, the holdings list,
    # portfolio.py.

    @staticmethod
    def _statement_applies(row, on: str) -> bool:
        return (row['statement_value'] is not None and row['statement_date'] is not None
                and row['statement_date'] <= on)

    def _holding_statement_value(self, cursor, holding, on: str) -> Optional[float]:
        """A holding's statement value plus what was paid into it after that
        date, up to `on` (sales taken off); None without a statement by then."""
        if not self._statement_applies(holding, on):
            return None
        since = cursor.execute("""
            SELECT COALESCE(SUM(CASE
                       WHEN transaction_type = 'buy'  THEN total_amount + COALESCE(fees, 0)
                       WHEN transaction_type = 'sell' THEN -total_amount
                       ELSE 0 END), 0)
              FROM investment_transactions
             WHERE holding_id = ? AND transaction_date > ? AND transaction_date <= ?
        """, (holding['id'], holding['statement_date'], on)).fetchone()[0]
        return holding['statement_value'] + since

    def _account_statement_value(self, cursor, account, on: str) -> Optional[float]:
        """An account without holdings: its statement value plus its ledger rows
        (the transfers in, less any out) after that date, up to `on`."""
        if not self._statement_applies(account, on):
            return None
        since = cursor.execute("""
            SELECT COALESCE(SUM(amount), 0) FROM transactions
             WHERE account_id = ? AND confirmed = 1
               AND transaction_date > ? AND transaction_date <= ?
        """, (account['id'], account['statement_date'], on)).fetchone()[0]
        return account['statement_value'] + since

    def set_holding_statement(self, holding_id: int, value: Optional[float],
                              on: Optional[str]) -> None:
        """Record (or, with None, clear) what a holding is worth on a date."""
        with self.db_connection(commit=True) as conn:
            cursor = conn.cursor()
            row = cursor.execute("SELECT account_id FROM investment_holdings WHERE id = ?",
                                 (holding_id,)).fetchone()
            if not row:
                raise ValueError("Holding not found")
            cursor.execute("""UPDATE investment_holdings
                                 SET statement_value = ?, statement_date = ? WHERE id = ?""",
                           (value, on if value is not None else None, holding_id))
            self._sync_investment_account_balance(cursor, row['account_id'])

    def set_account_statement(self, account_id: int, value: Optional[float],
                              on: Optional[str]) -> None:
        """Record (or, with None, clear) what an investment account without
        holdings is worth on a date."""
        with self.db_connection(commit=True) as conn:
            cursor = conn.cursor()
            row = cursor.execute("SELECT account_type FROM accounts WHERE id = ?",
                                 (account_id,)).fetchone()
            if not row:
                raise ValueError("Account not found")
            if row['account_type'] != 'investment':
                raise ValueError("Only an investment account takes a value from a statement")
            if cursor.execute("SELECT 1 FROM investment_holdings WHERE account_id = ? LIMIT 1",
                              (account_id,)).fetchone():
                raise ValueError("This account holds securities: give the value of the holding instead")
            cursor.execute("UPDATE accounts SET statement_value = ?, statement_date = ? WHERE id = ?",
                           (value, on if value is not None else None, account_id))
            self._sync_investment_account_balance(cursor, account_id)

    def _sync_investment_account_balance(self, cursor, account_id: int) -> None:
        """Set an investment account's balance to the market value it holds.

        Trades move cash on the *linked* account, never on this one, so this
        balance is not a running total of transactions — it is the portfolio,
        priced. Anything else leaves net worth blind to what you own.

        Holdings priced in another currency are converted at today's rate: a
        position's value is a present-day figure, so a present-day rate is the
        right one.
        """
        cursor.execute(
            "SELECT id, account_type, currency, statement_value, statement_date"
            " FROM accounts WHERE id = ?", (account_id,)
        )
        account = cursor.fetchone()
        if not account or account['account_type'] != 'investment':
            return
        today = datetime.now().date().isoformat()

        # Quantity and price follow the same rules as get_investment_holdings():
        # the stored columns are only trusted when set, otherwise both are derived
        # from the trades. A position with no quoted price is valued at its
        # latest purchase price (_LAST_BUY_PRICE) — better than valuing it at
        # zero, which is what made a fresh purchase vanish from net worth.
        cursor.execute(f"""
            SELECT
                CASE WHEN h.quantity IS NOT NULL AND h.quantity > 0 THEN h.quantity
                     ELSE COALESCE(SUM(CASE
                              WHEN t.transaction_type = 'buy'  THEN t.shares
                              WHEN t.transaction_type = 'sell' THEN -t.shares
                              ELSE 0 END), 0)
                END AS quantity,
                CASE WHEN h.current_price IS NOT NULL AND h.current_price > 0
                     THEN h.current_price
                     WHEN s.investment_type = 'bond'
                     THEN COALESCE({_BOND_COST_PRICE.format(t="t")}, h.average_cost, 0)
                     ELSE COALESCE({_LATEST_BUY_PRICE}, h.average_cost, 0)
                END AS price,
                COALESCE(h.currency, s.currency) AS currency,
                h.id, h.statement_value, h.statement_date
            FROM investment_holdings h
            JOIN securities s ON h.security_id = s.id
            LEFT JOIN investment_transactions t ON t.holding_id = h.id
            WHERE h.account_id = ?
            GROUP BY h.id
        """, (account_id,))
        holdings = cursor.fetchall()

        if not holdings:
            # Nothing to price — a gold account fed by transfers, say. Its
            # balance is what went in and out, which market value would zero,
            # or what its provider last said it is worth plus the payments since.
            balance = self._account_statement_value(cursor, account, today)
            if balance is None:
                balance = cursor.execute(
                    f"SELECT {_LEDGER_BALANCE} FROM accounts a WHERE a.id = ?",
                    (account_id,)).fetchone()[0]
            cursor.execute("UPDATE accounts SET balance = ? WHERE id = ?", (balance, account_id))
            logger.debug(f"Investment account {account_id} has no holdings; ledger balance {balance:.2f}")
            return

        rates = self.get_exchange_rates_map()
        total = 0.0
        for holding in holdings:
            value = self._holding_statement_value(cursor, holding, today)
            if value is None:
                value = (holding['quantity'] or 0) * (holding['price'] or 0)
            if value:
                total += self.convert_with_rates(
                    value, holding['currency'], account['currency'], rates)

        cursor.execute(
            "UPDATE accounts SET balance = ROUND(?, 2) WHERE id = ?", (total, account_id)
        )
        logger.debug(f"Investment account {account_id} valued at {total:.2f}")

    def _sync_all_investment_account_balances(self, cursor) -> int:
        """Re-value every investment account. Used after a full rebuild."""
        cursor.execute("SELECT id FROM accounts WHERE account_type = 'investment'")
        account_ids = [row['id'] for row in cursor.fetchall()]
        for account_id in account_ids:
            self._sync_investment_account_balance(cursor, account_id)
        return len(account_ids)

    def find_stale_historical_flags(self) -> List[Dict[str, Any]]:
        """Transactions flagged historical that are not.

        is_historical is set once, at insert, by comparing the date to the
        account's opening date. Change the opening date afterwards — or import a
        row before it is set — and the flag stays wrong for good.

        It matters because the two ways a balance is produced disagree about it:
        the incremental update skips a transaction on the flag, while
        recalculate_all_balances() and verify_balances() judge by the date. A
        stale flag therefore shows up as drift that no edit explains.
        """
        with self.db_connection(commit=False) as conn:
            rows = conn.execute("""
                SELECT t.id, t.account_id, a.name AS account_name, a.opening_date,
                       t.transaction_date, t.amount, t.destinataire, t.description
                  FROM transactions t
                  JOIN accounts a ON a.id = t.account_id
                 WHERE COALESCE(t.is_historical, 0) = 1
                   AND a.opening_date IS NOT NULL
                   AND t.transaction_date >= a.opening_date
                 ORDER BY a.name, t.transaction_date
            """).fetchall()
        return [dict(row) for row in rows]

    def clear_stale_historical_flags(self) -> int:
        """Unset the flag where the date says the transaction is not historical.

        Balances are left alone: run a recalculation afterwards, which is the
        authority anyway.
        """
        with self.db_connection(commit=True) as conn:
            cleared = conn.execute("""
                UPDATE transactions
                   SET is_historical = 0
                 WHERE COALESCE(is_historical, 0) = 1
                   AND account_id IN (SELECT id FROM accounts WHERE opening_date IS NOT NULL)
                   AND transaction_date >= (
                        SELECT opening_date FROM accounts WHERE id = transactions.account_id)
            """).rowcount
        if cleared:
            logger.info(f"Cleared {cleared} stale historical flag(s)")
        return cleared

    def verify_balances(self) -> List[Dict[str, Any]]:
        """Compare each account's stored balance against its own ledger.

        The stored balance is a running counter mutated on every write, so a bug
        in any of those writes leaves a permanent discrepancy. This reports them
        instead of waiting for someone to notice an implausible total.

        Uses the same rules as recalculate_all_balances(): confirmed transactions
        only, and nothing dated before the account's opening date.

        Returns one entry per drifting account; an empty list means all agree.
        """
        with self.db_connection(commit=False) as conn:
            rows = conn.execute(f"""
                SELECT
                    a.id,
                    a.name,
                    a.currency,
                    ROUND(COALESCE(a.balance, 0), 2) AS stored,
                    {_LEDGER_BALANCE} AS derived
                FROM accounts a
                -- Investment accounts with holdings are excluded: their balance
                -- is the market value of what they hold, not a sum of
                -- transactions, so this comparison would flag every one of them.
                -- So are those valued from a statement: worth what the
                -- provider said, plus the payments since.
                WHERE a.account_type != 'investment'
                   OR (a.id IN ({_HOLDINGLESS_INVESTMENT_ACCOUNTS})
                       AND a.statement_date IS NULL)
                ORDER BY a.name
            """).fetchall()

        return [
            {
                'account_id': row['id'],
                'name': row['name'],
                'currency': row['currency'],
                'stored_balance': row['stored'],
                'ledger_balance': row['derived'],
                'difference': round(row['stored'] - row['derived'], 2),
            }
            for row in rows
            if round(row['stored'] - row['derived'], 2) != 0
        ]

    def add_transaction(self, transaction_data: Dict[str, Any]) -> int:
        """
        Add a new transaction.

        Transactions dated before the account's opening_date are marked as historical
        and do not affect the account balance.
        """
        with self.db_connection(commit=True) as conn:
            return self._add_transaction(conn, transaction_data)

    def _add_transaction(self, conn, transaction_data: Dict[str, Any]) -> int:
        """Body of add_transaction, running inside a managed connection.

        A transfer writes two rows and touches two balances; all of it has to
        commit together or not at all.
        """
        cursor = conn.cursor()

        # Check if transaction is historical (before account opening date)
        cursor.execute("SELECT opening_date FROM accounts WHERE id = ?", (transaction_data['account_id'],))
        account = cursor.fetchone()

        is_historical = False
        if account and account['opening_date']:
            transaction_date = transaction_data['transaction_date']
            opening_date = account['opening_date']
            is_historical = transaction_date < opening_date
            if is_historical:
                logger.info(f"Transaction dated {transaction_date} is before account opening {opening_date} - marking as historical")

        # A typed payee takes the spelling the recipient catalogue already has,
        # so "LIDL" is filed under "Lidl". Transfers and debt payments carry an
        # account or creditor name and keep theirs.
        if (transaction_data.get('is_transfer') or transaction_data.get('transfer_account_id')
                or transaction_data.get('linked_transfer_id')
                or transaction_data.get('keep_recipient_spelling')):
            destinataire = normalise_recipient(transaction_data['destinataire'])
        else:
            destinataire = self._recipient_spelling(cursor, transaction_data['destinataire'])

        # Check for potential duplicates
        cursor.execute("""
            SELECT id FROM transactions
            WHERE account_id = ? AND transaction_date = ? AND amount = ? AND destinataire = ?
            AND created_at > datetime('now', '-5 minutes')
        """, (
            transaction_data['account_id'],
            transaction_data['transaction_date'],
            transaction_data['amount'],
            destinataire
        ))

        duplicate = cursor.fetchone()
        is_duplicate = bool(duplicate)

        cursor.execute("""
            INSERT INTO transactions
            (account_id, transaction_date, due_date, amount, currency, description,
             destinataire, type_id, subtype_id, tags, transfer_account_id,
             is_transfer, linked_transfer_id, is_duplicate_flag, recurring_template_id, confirmed, is_historical, transfer_amount, owner_id,
             refund_of_id)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """, (
            transaction_data['account_id'],
            transaction_data['transaction_date'],
            transaction_data.get('due_date'),
            transaction_data['amount'],
            transaction_data['currency'],
            transaction_data.get('description', ''),
            destinataire,
            transaction_data['type_id'],
            transaction_data['subtype_id'],
            transaction_data.get('tags', ''),
            transaction_data.get('transfer_account_id'),
            transaction_data.get('is_transfer', False),
            transaction_data.get('linked_transfer_id'),
            is_duplicate,
            transaction_data.get('recurring_template_id'),
            transaction_data.get('confirmed', True),
            is_historical,
            transaction_data.get('transfer_amount'),
            transaction_data.get('owner_id'),
            transaction_data.get('refund_of_id')
        ))

        transaction_id = cursor.lastrowid

        # Update account balance if transaction is confirmed AND not historical
        confirmed = transaction_data.get('confirmed', True)
        if confirmed and not is_historical:
            # Get transaction category
            cursor.execute("SELECT category FROM transaction_types WHERE id = ?", (transaction_data['type_id'],))
            category_row = cursor.fetchone()
            if category_row:
                category = category_row['category']

                # Update primary account balance
                self._update_account_balance(
                    cursor,
                    transaction_data['account_id'],
                    transaction_data['amount'],
                    category
                )

                # Handle transfers: create mirror transaction in destination account
                is_transfer = transaction_data.get('is_transfer', False)
                transfer_account_id = transaction_data.get('transfer_account_id')
                transfer_amount = transaction_data.get('transfer_amount')
                # Only create mirror if this is not already a mirror (no linked_transfer_id set)
                is_mirror = transaction_data.get('linked_transfer_id') is not None

                if is_transfer and transfer_account_id and category == 'transfer' and not is_mirror:
                    # Determine the destination amount
                    source_amount = transaction_data['amount']

                    if transfer_amount is not None:
                        destination_amount = abs(transfer_amount)
                    else:
                        destination_amount = abs(source_amount)

                    # Get destination account info
                    cursor.execute("SELECT name, currency FROM accounts WHERE id = ?", (transfer_account_id,))
                    dest_account = cursor.fetchone()
                    dest_currency = dest_account['currency'] if dest_account else transaction_data['currency']

                    # Get source account name for the mirror's destinataire
                    cursor.execute("SELECT name FROM accounts WHERE id = ?", (transaction_data['account_id'],))
                    source_account = cursor.fetchone()
                    source_account_name = source_account['name'] if source_account else ''

                    # Create mirror transaction in destination account (positive amount = money arriving)
                    cursor.execute("""
                        INSERT INTO transactions
                        (account_id, transaction_date, due_date, amount, currency, description,
                         destinataire, type_id, subtype_id, tags, transfer_account_id,
                         is_transfer, linked_transfer_id, is_duplicate_flag, recurring_template_id,
                         confirmed, is_historical, transfer_amount)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """, (
                        transfer_account_id,
                        transaction_data['transaction_date'],
                        transaction_data.get('due_date'),
                        destination_amount,  # Positive: money arriving
                        dest_currency,
                        transaction_data.get('description', ''),
                        normalise_recipient(source_account_name),  # Destinataire = source account
                        transaction_data['type_id'],
                        transaction_data['subtype_id'],
                        transaction_data.get('tags', ''),
                        transaction_data['account_id'],  # Points back to source account
                        True,
                        transaction_id,  # Link to source transaction
                        False,
                        transaction_data.get('recurring_template_id'),
                        transaction_data.get('confirmed', True),
                        is_historical,
                        abs(source_amount) if transfer_amount is not None else None
                    ))

                    mirror_id = cursor.lastrowid

                    # Link source transaction to mirror
                    cursor.execute("UPDATE transactions SET linked_transfer_id = ? WHERE id = ?", (mirror_id, transaction_id))

                    # Update destination account balance
                    self._update_account_balance(cursor, transfer_account_id, destination_amount, 'transfer')
                    logger.info(f"Double-entry transfer: source={transaction_id} (account {transaction_data['account_id']}), mirror={mirror_id} (account {transfer_account_id})")

        if is_duplicate:
            logger.warning(f"Transaction {transaction_id} flagged as potential duplicate")
        else:
            logger.info(f"Added transaction {transaction_id}")

        return transaction_id

    def get_transactions(self, filters: Optional[Dict[str, Any]] = None) -> List[Dict[str, Any]]:
        """Get transactions with optional filters."""
        with self.db_connection(commit=False) as conn:
            cursor = conn.cursor()

            query = """
                SELECT t.*,
                       tt.name as type_name, tt.category, tt.icon, tt.color,
                       ts.name as subtype_name,
                       a.name as account_name, a.account_type, a.currency as account_currency,
                       b.name as bank_name,
                       COALESCE(t.owner_id, a.owner_id) as effective_owner_id,
                       CASE
                           WHEN EXISTS (SELECT 1 FROM debt_payments dp
                                         WHERE t.id IN (dp.transaction_id, dp.principal_transaction_id)) THEN 'loan_payment'
                           WHEN EXISTS (SELECT 1 FROM investment_transactions it
                                         WHERE t.id IN (it.linked_transaction_id, it.gain_transaction_id)) THEN 'trade'
                           WHEN t.refund_of_id IS NOT NULL THEN 'refund'
                           WHEN t.linked_transfer_id IS NOT NULL OR COALESCE(t.is_transfer, 0) = 1 THEN 'transfer'
                       END as origin,
                       -- The trade a row belongs to: edited and deleted as a whole
                       -- from the Transactions page.
                       (SELECT it.id FROM investment_transactions it
                         WHERE t.id IN (it.linked_transaction_id, it.gain_transaction_id)
                         LIMIT 1) as trade_id,
                       -- The sending row of a transfer is written first, so it
                       -- has the lower id; the receiving row is edited from it.
                       CASE
                           WHEN t.linked_transfer_id IS NULL THEN NULL
                           WHEN t.linked_transfer_id < t.id THEN 'receiving'
                           ELSE 'sending'
                       END as transfer_side,
                       COALESCE(ot.name, o.name) as owner_name,
                       ta.name as transfer_account_name, ta.account_type as transfer_account_type,
                       tb.name as transfer_bank_name
                FROM transactions t
                JOIN transaction_types tt ON t.type_id = tt.id
                JOIN transaction_subtypes ts ON t.subtype_id = ts.id
                JOIN accounts a ON t.account_id = a.id
                LEFT JOIN banks b ON a.bank_id = b.id
                JOIN owners o ON a.owner_id = o.id
                LEFT JOIN owners ot ON t.owner_id = ot.id
                LEFT JOIN accounts ta ON t.transfer_account_id = ta.id
                LEFT JOIN banks tb ON ta.bank_id = tb.id
                WHERE 1=1
            """
            params = []

            if filters:
                if 'account_id' in filters:
                    query += " AND t.account_id = ?"
                    params.append(filters['account_id'])
                if 'start_date' in filters:
                    query += " AND t.transaction_date >= ?"
                    params.append(filters['start_date'])
                if 'end_date' in filters:
                    query += " AND t.transaction_date <= ?"
                    params.append(filters['end_date'])
                if 'type_id' in filters:
                    query += " AND t.type_id = ?"
                    params.append(filters['type_id'])
                if 'subtype_id' in filters:
                    query += " AND t.subtype_id = ?"
                    params.append(filters['subtype_id'])
                if 'destinataire' in filters:
                    # Case-insensitive and partial: the field invites free text but
                    # matched exactly, so typing "carref" found nothing and
                    # "CARREFOUR" and "Carrefour" behaved as different payees.
                    query += " AND LOWER(t.destinataire) LIKE LOWER(?)"
                    params.append(f"%{filters['destinataire']}%")
                if 'tags' in filters:
                    query += " AND t.tags LIKE ?"
                    params.append(f"%{filters['tags']}%")
                if 'flow' in filters:
                    query += f" AND ({FLOW_CLAUSES[filters['flow']]})"
                if 'owner_id' in filters:
                    query += " AND COALESCE(t.owner_id, a.owner_id) = ?"
                    params.append(filters['owner_id'])
                if 'transfer_account_id' in filters:
                    query += " AND t.transfer_account_id = ?"
                    params.append(filters['transfer_account_id'])
                if filters.get('trades_only'):
                    query += f" AND t.id IN ({_TRADE_ROW_IDS})"
                if 'holding_id' in filters:
                    query += f" AND t.id IN ({_TRADE_ROW_IDS} AND holding_id = ?)"
                    params.append(filters['holding_id'])

            query += " ORDER BY t.transaction_date DESC, t.created_at DESC"

            if filters:
                if 'limit' in filters:
                    query += " LIMIT ?"
                    params.append(filters['limit'])
                if 'offset' in filters:
                    query += " OFFSET ?"
                    params.append(filters['offset'])

            cursor.execute(query, params)
            rows = cursor.fetchall()

            return [dict(row) for row in rows]

    def count_transactions(self, filters: Optional[Dict[str, Any]] = None) -> int:
        """Count transactions matching filters (ignores limit/offset)."""
        with self.db_connection(commit=False) as conn:
            cursor = conn.cursor()

            query = "SELECT COUNT(*) FROM transactions t JOIN accounts a ON t.account_id = a.id WHERE 1=1"
            params = []

            if filters:
                if 'account_id' in filters:
                    query += " AND t.account_id = ?"
                    params.append(filters['account_id'])
                if 'start_date' in filters:
                    query += " AND t.transaction_date >= ?"
                    params.append(filters['start_date'])
                if 'end_date' in filters:
                    query += " AND t.transaction_date <= ?"
                    params.append(filters['end_date'])
                if 'type_id' in filters:
                    query += " AND t.type_id = ?"
                    params.append(filters['type_id'])
                if 'subtype_id' in filters:
                    query += " AND t.subtype_id = ?"
                    params.append(filters['subtype_id'])
                if 'owner_id' in filters:
                    query += " AND COALESCE(t.owner_id, a.owner_id) = ?"
                    params.append(filters['owner_id'])
                if 'destinataire' in filters:
                    # Case-insensitive and partial: the field invites free text but
                    # matched exactly, so typing "carref" found nothing and
                    # "CARREFOUR" and "Carrefour" behaved as different payees.
                    query += " AND LOWER(t.destinataire) LIKE LOWER(?)"
                    params.append(f"%{filters['destinataire']}%")
                if 'tags' in filters:
                    query += " AND t.tags LIKE ?"
                    params.append(f"%{filters['tags']}%")
                if 'flow' in filters:
                    query += f" AND ({FLOW_CLAUSES[filters['flow']]})"
                if filters.get('trades_only'):
                    query += f" AND t.id IN ({_TRADE_ROW_IDS})"
                if 'holding_id' in filters:
                    query += f" AND t.id IN ({_TRADE_ROW_IDS} AND holding_id = ?)"
                    params.append(filters['holding_id'])

            cursor.execute(query, params)
            count = cursor.fetchone()[0]
            return count

    def get_transaction(self, transaction_id: int) -> Optional[Dict[str, Any]]:
        """Get a single transaction by ID."""
        with self.db_connection(commit=False) as conn:
            cursor = conn.cursor()

            query = """
                SELECT t.*,
                       tt.name as type_name, tt.category, tt.icon, tt.color,
                       ts.name as subtype_name,
                       a.name as account_name, a.account_type, a.currency as account_currency,
                       b.name as bank_name,
                       COALESCE(t.owner_id, a.owner_id) as effective_owner_id,
                       CASE
                           WHEN EXISTS (SELECT 1 FROM debt_payments dp
                                         WHERE t.id IN (dp.transaction_id, dp.principal_transaction_id)) THEN 'loan_payment'
                           WHEN EXISTS (SELECT 1 FROM investment_transactions it
                                         WHERE t.id IN (it.linked_transaction_id, it.gain_transaction_id)) THEN 'trade'
                           WHEN t.refund_of_id IS NOT NULL THEN 'refund'
                           WHEN t.linked_transfer_id IS NOT NULL OR COALESCE(t.is_transfer, 0) = 1 THEN 'transfer'
                       END as origin,
                       -- The trade a row belongs to: edited and deleted as a whole
                       -- from the Transactions page.
                       (SELECT it.id FROM investment_transactions it
                         WHERE t.id IN (it.linked_transaction_id, it.gain_transaction_id)
                         LIMIT 1) as trade_id,
                       -- The sending row of a transfer is written first, so it
                       -- has the lower id; the receiving row is edited from it.
                       CASE
                           WHEN t.linked_transfer_id IS NULL THEN NULL
                           WHEN t.linked_transfer_id < t.id THEN 'receiving'
                           ELSE 'sending'
                       END as transfer_side,
                       COALESCE(ot.name, o.name) as owner_name,
                       ta.name as transfer_account_name, ta.account_type as transfer_account_type,
                       tb.name as transfer_bank_name
                FROM transactions t
                JOIN transaction_types tt ON t.type_id = tt.id
                JOIN transaction_subtypes ts ON t.subtype_id = ts.id
                JOIN accounts a ON t.account_id = a.id
                LEFT JOIN banks b ON a.bank_id = b.id
                JOIN owners o ON a.owner_id = o.id
                LEFT JOIN owners ot ON t.owner_id = ot.id
                LEFT JOIN accounts ta ON t.transfer_account_id = ta.id
                LEFT JOIN banks tb ON ta.bank_id = tb.id
                WHERE t.id = ?
            """

            cursor.execute(query, (transaction_id,))
            row = cursor.fetchone()

            return dict(row) if row else None

    def _linked_row_lock(self, cursor, transaction_id: int) -> Optional[Dict[str, str]]:
        """What a ledger row belongs to, when a loan payment or trade wrote it.

        Their own delete paths write to the table directly and are not affected.
        """
        loan = cursor.execute("""
            SELECT d.name FROM debt_payments dp
              JOIN debts d ON d.id = dp.debt_id
             WHERE ? IN (dp.transaction_id, dp.principal_transaction_id)
        """, (transaction_id,)).fetchone()
        if loan:
            return {'part_of': f'a payment on the loan "{loan["name"]}"',
                    'remedy': "Otherwise the loan balance would no longer match the cash."}
        trade = cursor.execute("""
            SELECT s.symbol FROM investment_transactions it
              JOIN investment_holdings h ON h.id = it.holding_id
              JOIN securities s ON s.id = h.security_id
             WHERE ? IN (it.linked_transaction_id, it.gain_transaction_id)
        """, (transaction_id,)).fetchone()
        if trade:
            return {'part_of': f'a {trade["symbol"]} trade',
                    'remedy': "Change the trade on the Investments page."}
        return None

    def _receiving_side_lock(self, cursor, transaction_id: int) -> Optional[Dict[str, str]]:
        """The lock on the receiving row of a transfer, edited from its sending row.

        The two rows of a transfer point at each other, and the sending row is
        always written first, so it has the lower id. Editing the receiving row
        as if it were the transfer turned the transfer round: its amount became
        negative, and keeping the other row in step made the sending one
        positive. Deleting it stays allowed: that removes both sides correctly.
        """
        sender = cursor.execute("""
            SELECT a.name FROM transactions r
              JOIN transactions s ON s.id = r.linked_transfer_id
              JOIN accounts a ON a.id = s.account_id
             WHERE r.id = ? AND s.id < r.id
        """, (transaction_id,)).fetchone()
        if sender:
            return {'part_of': f'a transfer from "{sender["name"]}"',
                    'remedy': "Edit the transfer from that account, where it was entered."}
        return None

    @staticmethod
    def _same_locked_value(column: str, old: Any, new: Any) -> bool:
        """Whether an edit leaves a locked column as it is."""
        if column in ('amount', 'transfer_amount'):
            # By magnitude: the API signs amounts by category, and would make the
            # positive capital row of a sale negative because it is a transfer.
            return abs(abs(old or 0) - abs(new or 0)) < 0.005
        if column == 'transaction_date':
            return str(old)[:10] == str(new)[:10]
        return (old or None) == (new or None)

    def update_transaction(self, transaction_id: int, updates: Dict[str, Any]) -> bool:
        """Update an existing transaction."""
        with self.db_connection(commit=True) as conn:
            return self._update_transaction(conn, transaction_id, updates)

    def _update_transaction(self, conn, transaction_id: int, updates: Dict[str, Any]) -> bool:
        """Body of update_transaction, running inside a managed connection.

        Balance reversal and re-application must land in the same transaction:
        the old code committed unconditionally, so a run that reversed the old
        balance and then failed to apply the new one persisted the reversal.
        """
        cursor = conn.cursor()

        # Get old transaction data including category
        cursor.execute("""
            SELECT t.*, tt.category
            FROM transactions t
            JOIN transaction_types tt ON t.type_id = tt.id
            WHERE t.id = ?
        """, (transaction_id,))
        old_transaction = cursor.fetchone()

        if not old_transaction:
            return False

        old_transaction = dict(old_transaction)

        # Whitelist allowed columns to prevent SQL injection
        ALLOWED_COLUMNS = {
            'account_id', 'transaction_date', 'due_date', 'amount', 'type_id', 'subtype_id',
            'description', 'destinataire', 'tags', 'confirmed', 'is_transfer',
            'transfer_account_id', 'transfer_amount', 'linked_transfer_id', 'is_historical', 'notes',
            'currency', 'original_amount', 'original_currency', 'exchange_rate', 'owner_id',
            'refund_of_id'
        }
        updates = {k: v for k, v in updates.items() if k in ALLOWED_COLUMNS}
        if not updates:
            return False

        # The edit form sends every field back, so only a real change is refused.
        lock = (self._linked_row_lock(cursor, transaction_id)
                or self._receiving_side_lock(cursor, transaction_id))
        if lock:
            changed = [k for k, v in updates.items() if k in _LOCKED_ROW_COLUMNS
                       and not self._same_locked_value(k, old_transaction.get(k), v)]
            if changed:
                raise ValueError(
                    f"This row is part of {lock['part_of']}: its amount, account, date and "
                    f"category cannot be changed here. {lock['remedy']}")
            updates = {k: v for k, v in updates.items() if k not in _LOCKED_ROW_COLUMNS}
            if not updates:
                return True

        # Same tidy-up as on insert, so editing a payee cannot reintroduce the
        # stray casing and whitespace that fragment the recipient list.
        if 'destinataire' in updates:
            final = {**old_transaction, **updates}
            if (final.get('is_transfer') or final.get('transfer_account_id')
                    or final.get('linked_transfer_id')
                    or self._is_app_written_row(cursor, transaction_id)):
                updates['destinataire'] = normalise_recipient(updates['destinataire'])
            else:
                updates['destinataire'] = self._recipient_spelling(cursor, updates['destinataire'])

        # A locked row keeps the columns that move money (checked above), so no
        # balance changes: write the rest and stop. Going on would run the
        # transfer sync below, which from a receiving row rewrites the sending
        # one and turns the transfer round.
        if lock:
            cursor.execute(
                f"UPDATE transactions SET {', '.join(f'{k} = ?' for k in updates)} WHERE id = ?",
                list(updates.values()) + [transaction_id])
            return True

        # Refunds: a refund keeps the category of the expense it pays back and
        # stays within it; an expense keeps covering the refunds made on it.
        refund_of = updates.get('refund_of_id', old_transaction.get('refund_of_id'))
        if refund_of:
            original = self._check_refund(
                cursor, refund_of, updates.get('amount', old_transaction['amount']),
                updates.get('account_id', old_transaction['account_id']),
                refund_id=transaction_id,
                on=updates.get('transaction_date', old_transaction['transaction_date']))
            updates['type_id'], updates['subtype_id'] = original['type_id'], original['subtype_id']
        else:
            refunded = self._refunded_total(cursor, transaction_id)
            if refunded:
                if 'amount' in updates and abs(updates['amount']) < refunded - 0.005:
                    raise ValueError(
                        f"This expense has {refunded:.2f} refunded; it cannot become smaller than that")
                new_type = updates.get('type_id', old_transaction['type_id'])
                category = cursor.execute(
                    "SELECT category FROM transaction_types WHERE id = ?", (new_type,)).fetchone()
                if not category or category['category'] != 'expense':
                    raise ValueError("This expense has refunds: it has to stay an expense")

        linked_transfer_id = old_transaction.get('linked_transfer_id')

        # Reverse old balance if transaction was confirmed and not historical
        if old_transaction['confirmed'] and not old_transaction.get('is_historical', False):
            # Reverse the balance change (negate the amount)
            self._update_account_balance(
                cursor,
                old_transaction['account_id'],
                -old_transaction['amount'],
                old_transaction['category']
            )

            # Reverse mirror transaction balance if linked
            if linked_transfer_id and old_transaction['category'] == 'transfer':
                cursor.execute("SELECT amount, account_id, confirmed FROM transactions WHERE id = ?", (linked_transfer_id,))
                mirror_row = cursor.fetchone()
                if mirror_row and mirror_row['confirmed']:
                    self._update_account_balance(cursor, mirror_row['account_id'], -mirror_row['amount'], 'transfer')
            elif not linked_transfer_id and old_transaction['is_transfer'] and old_transaction['transfer_account_id'] and old_transaction['category'] == 'transfer':
                # Legacy transfer without mirror
                if old_transaction.get('transfer_amount') is not None:
                    self._update_account_balance(cursor, old_transaction['transfer_account_id'], -abs(old_transaction['transfer_amount']), 'transfer')
                else:
                    self._update_account_balance(cursor, old_transaction['transfer_account_id'], -abs(old_transaction['amount']), 'transfer')

        # Apply updates
        set_clause = ", ".join([f"{key} = ?" for key in updates.keys()])
        values = list(updates.values()) + [transaction_id]

        cursor.execute(f"UPDATE transactions SET {set_clause} WHERE id = ?", values)
        success = cursor.rowcount > 0

        if success:
            # Get updated transaction data including category
            cursor.execute("""
                SELECT t.*, tt.category
                FROM transactions t
                JOIN transaction_types tt ON t.type_id = tt.id
                WHERE t.id = ?
            """, (transaction_id,))
            new_transaction = dict(cursor.fetchone())

            # Apply new balance if transaction is confirmed and not historical
            if new_transaction['confirmed'] and not new_transaction.get('is_historical', False):
                self._update_account_balance(
                    cursor,
                    new_transaction['account_id'],
                    new_transaction['amount'],
                    new_transaction['category']
                )

                # Update mirror transaction if linked
                if linked_transfer_id and new_transaction['category'] == 'transfer':
                    new_transfer_amount = new_transaction.get('transfer_amount')
                    new_amount = new_transaction['amount']
                    dest_amount = abs(new_transfer_amount) if new_transfer_amount is not None else abs(new_amount)

                    # Get source account name for mirror's destinataire
                    cursor.execute("SELECT name FROM accounts WHERE id = ?", (new_transaction['account_id'],))
                    src_acct = cursor.fetchone()
                    src_name = src_acct['name'] if src_acct else ''

                    # Sync mirror transaction fields.
                    # account_id must be part of this: the balance below is applied
                    # to new_transaction['transfer_account_id'], so if the user
                    # retargets the transfer the mirror row has to move with the
                    # money. Leaving it behind credits the new account while the
                    # ledger still shows the amount in the old one — a drift that
                    # recalculate_all_balances() then "fixes" the wrong way.
                    mirror_updates = {
                        'account_id': new_transaction['transfer_account_id'],
                        'transaction_date': new_transaction['transaction_date'],
                        'due_date': new_transaction.get('due_date'),
                        'amount': dest_amount,
                        'description': new_transaction.get('description', ''),
                        'destinataire': src_name,
                        'type_id': new_transaction['type_id'],
                        'subtype_id': new_transaction['subtype_id'],
                        'tags': new_transaction.get('tags', ''),
                        'confirmed': new_transaction['confirmed'],
                        'transfer_account_id': new_transaction['account_id'],
                    }
                    mirror_set = ", ".join([f"{k} = ?" for k in mirror_updates.keys()])
                    mirror_vals = list(mirror_updates.values()) + [linked_transfer_id]
                    cursor.execute(f"UPDATE transactions SET {mirror_set} WHERE id = ?", mirror_vals)

                    # Apply mirror balance
                    self._update_account_balance(cursor, new_transaction['transfer_account_id'], dest_amount, 'transfer')
                elif not linked_transfer_id and new_transaction['is_transfer'] and new_transaction['transfer_account_id'] and new_transaction['category'] == 'transfer':
                    # Legacy transfer without mirror
                    if new_transaction.get('transfer_amount') is not None:
                        self._update_account_balance(cursor, new_transaction['transfer_account_id'], abs(new_transaction['transfer_amount']), 'transfer')
                    else:
                        self._update_account_balance(cursor, new_transaction['transfer_account_id'], abs(new_transaction['amount']), 'transfer')

        if not success:
            # The UPDATE matched no row, so the balance reversal above describes a
            # state that never happened. Undo it rather than commit a half-applied
            # edit — the old code committed here regardless.
            raise DatabaseError(
                f"Transaction {transaction_id} vanished during update; rolled back"
            )

        # An expense that changed category takes its refunds along.
        if 'type_id' in updates or 'subtype_id' in updates:
            cursor.execute("""
                UPDATE transactions SET type_id = ?, subtype_id = ?
                 WHERE refund_of_id = ?
            """, (updates.get('type_id', old_transaction['type_id']),
                  updates.get('subtype_id', old_transaction['subtype_id']), transaction_id))

        logger.info(f"Updated transaction {transaction_id}")
        return success

    # ==================== REFUNDS ====================
    #
    # A refund is a positive transaction in the category of the expense it pays
    # back, pointing at it through refund_of_id. It lowers that category's
    # spending in the month it arrives, on whatever account it arrives. Several
    # partial refunds may cover one expense, never more than its amount.
    # Refunds and reimbursements (a third party paying back) are the same thing
    # here; the refund's own recipient says who paid.

    def _to_currency(self, amount: float, from_currency: str, to_currency: str,
                     rates: 'RateBook', on: Optional[str] = None) -> float:
        if not from_currency or from_currency == to_currency:
            return amount
        return rates.convert(amount, from_currency, to_currency, on)

    def _refunded_total(self, cursor, expense_id: int, exclude_id: Optional[int] = None,
                        rates: Optional['RateBook'] = None) -> float:
        """What has been refunded on an expense, in the expense's currency, each
        refund at the rate of the day it arrived."""
        rows = cursor.execute("""
            SELECT r.amount, r.transaction_date, ra.currency AS refund_currency,
                   ea.currency AS expense_currency
              FROM transactions r
              JOIN accounts ra ON ra.id = r.account_id
              JOIN transactions e ON e.id = r.refund_of_id
              JOIN accounts ea ON ea.id = e.account_id
             WHERE r.refund_of_id = ? AND (? IS NULL OR r.id != ?)
        """, (expense_id, exclude_id, exclude_id)).fetchall()
        if not rows:
            return 0.0
        rates = rates or self.get_rate_book()
        return sum(self._to_currency(r['amount'], r['refund_currency'], r['expense_currency'], rates,
                                     r['transaction_date'])
                   for r in rows)

    def _check_refund(self, cursor, expense_id: int, amount: float, account_id: int,
                      refund_id: Optional[int] = None, on: Optional[str] = None):
        """The expense a refund pays back, once the refund is known to fit it.

        Only an expense can be refunded, a refund cannot be, the amount is
        positive, and all refunds together stay within the expense (compared in
        the expense's currency when the refund lands on another account).
        """
        expense = cursor.execute("""
            SELECT t.*, tt.category, a.currency AS account_currency,
                   COALESCE(t.owner_id, a.owner_id) AS effective_owner_id
              FROM transactions t
              JOIN transaction_types tt ON tt.id = t.type_id
              JOIN accounts a ON a.id = t.account_id
             WHERE t.id = ?
        """, (expense_id,)).fetchone()
        if not expense:
            raise ValueError("The expense being refunded does not exist")
        if expense['refund_of_id']:
            raise ValueError("A refund cannot itself be refunded")
        if expense['category'] != 'expense' or expense['amount'] >= 0:
            raise ValueError("Only an expense can be refunded")
        if amount is None or amount <= 0:
            raise ValueError("A refund is a positive amount")
        account = cursor.execute("SELECT currency FROM accounts WHERE id = ?", (account_id,)).fetchone()
        if not account:
            raise ValueError("Invalid account for the refund")

        rates = self.get_rate_book()
        currency = expense['account_currency']
        remaining = -expense['amount'] - self._refunded_total(cursor, expense_id, refund_id, rates)
        if self._to_currency(amount, account['currency'], currency, rates, on) > remaining + 0.005:
            raise ValueError(
                f"Only {max(0.0, remaining):.2f} {currency} of this expense is left to refund")
        return expense

    def add_refund(self, expense_id: int, refund: Dict[str, Any]) -> int:
        """Record a refund of an expense: positive, in the expense's category.

        `refund` holds account_id, transaction_date and amount, and optionally
        destinataire and owner_id (default: the expense's), description and tags.
        The owner follows the expense, not the account the money landed on:
        otherwise one owner's spending stays high while another's goes down.
        """
        with self.db_connection(commit=True) as conn:
            cursor = conn.cursor()
            amount = abs(refund.get('amount') or 0)
            # For new refunds only: an old one on such a row can still be edited.
            if self._is_app_written_row(cursor, expense_id):
                raise ValueError("A loan payment or a trade cannot take a refund: correct it on its own page")
            expense = self._check_refund(cursor, expense_id, amount, refund['account_id'],
                                         on=refund.get('transaction_date'))
            currency = cursor.execute("SELECT currency FROM accounts WHERE id = ?",
                                      (refund['account_id'],)).fetchone()['currency']
            return self._add_transaction(conn, {
                'account_id': refund['account_id'],
                'transaction_date': refund['transaction_date'],
                'amount': amount,
                'currency': currency,
                'description': refund.get('description') or '',
                'destinataire': refund.get('destinataire') or expense['destinataire'],
                'type_id': expense['type_id'],
                'subtype_id': expense['subtype_id'],
                'tags': refund.get('tags') or '',
                'owner_id': refund.get('owner_id') or expense['effective_owner_id'],
                'confirmed': refund.get('confirmed', True),
                'refund_of_id': expense_id,
            })

    def make_refund(self, transaction_id: int, allocations: List[Dict[str, Any]]) -> List[int]:
        """Turn money that came in into a refund of one or several expenses.

        Older versions had no refunds: money paid back was filed as income
        (Other Income › Refund), which counted it as income and left the
        expense in full. `allocations` lists {expense_id, amount} and adds up to
        the line: one expense takes the line itself; each further one gets its
        own line on the same account and date (a friend paying three months of
        a shared subscription at once). Each takes its expense's category and
        owner. Returns the ids of the refund lines.
        """
        if not allocations:
            raise ValueError("Choose the expense it pays back")
        with self.db_connection(commit=True) as conn:
            cursor = conn.cursor()
            row = cursor.execute("""
                SELECT t.*, tt.category, a.currency AS account_currency FROM transactions t
                  JOIN transaction_types tt ON tt.id = t.type_id
                  JOIN accounts a ON a.id = t.account_id WHERE t.id = ?
            """, (transaction_id,)).fetchone()
            if not row:
                raise ValueError("Transaction not found")
            if self._is_app_written_row(cursor, transaction_id):
                raise ValueError("A loan payment or a trade cannot become a refund")
            if row['refund_of_id']:
                raise ValueError("This is already a refund")
            if row['linked_transfer_id'] or row['is_transfer']:
                raise ValueError("A transfer between your accounts cannot become a refund")
            if row['amount'] <= 0:
                raise ValueError("Only money coming in can be a refund")
            parts = [(int(a['expense_id']), round(float(a['amount']), 2)) for a in allocations]
            if len({e for e, _ in parts}) != len(parts):
                raise ValueError("Each expense once")
            if any(amount <= 0 for _, amount in parts):
                raise ValueError("Each part is a positive amount")
            if abs(sum(amount for _, amount in parts) - row['amount']) > 0.005:
                raise ValueError(f"The parts must add up to {row['amount']:.2f} "
                                 f"{row['account_currency']}")
            if any(expense_id == transaction_id for expense_id, _ in parts):
                raise ValueError("Choose the expense it pays back")
            expenses = [self._check_refund(cursor, expense_id, amount, row['account_id'],
                                           refund_id=transaction_id, on=row['transaction_date'])
                        for expense_id, amount in parts]

            # The first part keeps the line; the others are taken off it.
            first_amount = parts[0][1]
            cursor.execute("""
                UPDATE transactions SET refund_of_id = ?, type_id = ?, subtype_id = ?, owner_id = ?,
                       amount = ? WHERE id = ?
            """, (parts[0][0], expenses[0]['type_id'], expenses[0]['subtype_id'],
                  expenses[0]['effective_owner_id'], first_amount, transaction_id))
            counted = row['confirmed'] and not row['is_historical']
            if counted:
                self._update_account_balance(cursor, row['account_id'],
                                             first_amount - row['amount'], 'income')
            ids = [transaction_id]
            for (expense_id, amount), expense in zip(parts[1:], expenses[1:]):
                ids.append(self._add_transaction(conn, {
                    'account_id': row['account_id'],
                    'transaction_date': row['transaction_date'],
                    'amount': amount,
                    'currency': row['currency'],
                    'description': row['description'] or '',
                    'destinataire': row['destinataire'] or expense['destinataire'],
                    'type_id': expense['type_id'],
                    'subtype_id': expense['subtype_id'],
                    'tags': row['tags'] or '',
                    'owner_id': expense['effective_owner_id'],
                    'confirmed': row['confirmed'],
                    'refund_of_id': expense_id,
                }))
            logger.info(f"Transaction {transaction_id} is now a refund of {len(parts)} expense(s)")
            return ids

    # ── Money received from a loan ──────────────────────────────────────────
    #
    # Creating a loan records what is owed, not the money received. A loan can
    # be paid out in several parts; each is a line filed under Debt Principal ›
    # "<loan> (received)": neither income nor spending, like the capital repaid.
    # The loan's balance stays its own (the amount owed): receiving the money
    # does not change what is owed.

    def _loan_received_category(self, debt_name: str) -> Tuple[int, int]:
        type_id, _ = self.get_or_create_debt_category(debt_name, 'regular', part='principal')
        name = f"{debt_name} (received)"
        with self.db_connection(commit=True) as conn:
            cursor = conn.cursor()
            sub = cursor.execute("SELECT id FROM transaction_subtypes WHERE type_id = ? AND name = ?",
                                 (type_id, name)).fetchone()
            if sub:
                return type_id, sub['id']
            cursor.execute("INSERT INTO transaction_subtypes (type_id, name) VALUES (?, ?)",
                           (type_id, name))
            return type_id, cursor.lastrowid

    def add_loan_received(self, debt_id: int, data: Dict[str, Any]) -> int:
        """A part of a loan paid out to one of your accounts."""
        debt = self.get_debt(debt_id)
        if not debt:
            raise ValueError("Loan not found")
        amount = round(abs(float(data.get('amount') or 0)), 2)
        if amount <= 0:
            raise ValueError("Enter the amount received")
        type_id, subtype_id = self._loan_received_category(debt['name'].strip())
        with self.db_connection(commit=True) as conn:
            account = conn.execute("SELECT currency FROM accounts WHERE id = ?",
                                   (data['account_id'],)).fetchone()
            if not account:
                raise ValueError("Choose the account the money arrived on")
            return self._add_transaction(conn, {
                'account_id': data['account_id'],
                'transaction_date': data['transaction_date'],
                'amount': amount,
                'currency': account['currency'],
                'description': data.get('description') or '',
                'destinataire': data.get('destinataire') or debt['name'].strip(),
                'type_id': type_id,
                'subtype_id': subtype_id,
                'tags': data.get('tags') or '',
                'owner_id': data.get('owner_id'),
                'confirmed': True,
            })

    def make_loan_received(self, transaction_id: int, debt_id: int) -> None:
        """Re-file money that came in (e.g. as Other Income › Loan) as received
        from a loan: it stops counting as income."""
        debt = self.get_debt(debt_id)
        if not debt:
            raise ValueError("Loan not found")
        type_id, subtype_id = self._loan_received_category(debt['name'].strip())
        with self.db_connection(commit=True) as conn:
            cursor = conn.cursor()
            row = cursor.execute("SELECT * FROM transactions WHERE id = ?", (transaction_id,)).fetchone()
            if not row:
                raise ValueError("Transaction not found")
            if self._is_app_written_row(cursor, transaction_id) or row['refund_of_id'] \
                    or row['linked_transfer_id'] or row['is_transfer']:
                raise ValueError("Only an ordinary line of money coming in can be a loan received")
            if row['amount'] <= 0:
                raise ValueError("Only money coming in can be a loan received")
            cursor.execute("UPDATE transactions SET type_id = ?, subtype_id = ? WHERE id = ?",
                           (type_id, subtype_id, transaction_id))

    def loans_received(self) -> Dict[str, float]:
        """Money received so far per loan name."""
        with self.db_connection(commit=False) as conn:
            return {row['name'][:-len(' (received)')]: row['total'] for row in conn.execute("""
                SELECT ts.name, ROUND(COALESCE(SUM(t.amount), 0), 2) AS total
                  FROM transaction_subtypes ts
                  JOIN transaction_types tt ON tt.id = ts.type_id AND tt.name = 'Debt Principal'
                  LEFT JOIN transactions t ON t.subtype_id = ts.id
                 WHERE ts.name LIKE '% (received)'
                 GROUP BY ts.id""")}

    def get_refund_info(self, transaction_ids: List[int]) -> Dict[int, Dict[str, Any]]:
        """For a page of transactions: what each expense has had refunded, and
        which expense each refund pays back."""
        if not transaction_ids:
            return {}
        marks = ','.join('?' * len(transaction_ids))
        info: Dict[int, Dict[str, Any]] = {}
        with self.db_connection(commit=False) as conn:
            cursor = conn.cursor()
            rates = self.get_rate_book()
            for row in cursor.execute(f"""
                SELECT DISTINCT refund_of_id FROM transactions WHERE refund_of_id IN ({marks})
            """, transaction_ids).fetchall():
                expense_id = row['refund_of_id']
                count = cursor.execute("SELECT COUNT(*) FROM transactions WHERE refund_of_id = ?",
                                       (expense_id,)).fetchone()[0]
                info[expense_id] = {'refunded_amount': round(self._refunded_total(cursor, expense_id, rates=rates), 2),
                                    'refund_count': count}
            for row in cursor.execute(f"""
                SELECT r.id, e.id AS expense_id, e.transaction_date, e.amount, e.destinataire,
                       e.description, ea.name AS account_name, ea.currency
                  FROM transactions r
                  JOIN transactions e ON e.id = r.refund_of_id
                  JOIN accounts ea ON ea.id = e.account_id
                 WHERE r.id IN ({marks})
            """, transaction_ids).fetchall():
                info.setdefault(row['id'], {})['refund_of'] = {
                    'id': row['expense_id'], 'transaction_date': row['transaction_date'],
                    'amount': row['amount'], 'destinataire': row['destinataire'],
                    'description': row['description'], 'account_name': row['account_name'],
                    'currency': row['currency'],
                }
        return info

    # Expenses that may take a refund: a recipient's own expenses (not app
    # rows such as loan interest) from the last year, refunds excluded.
    _REFUNDABLE = f"""tt.category = 'expense' AND t.amount < 0 AND t.refund_of_id IS NULL
                   AND t.transaction_date >= date('now', '-12 months') AND {_PAYEE_ROW}"""

    def get_refundable_expenses(self, recipient: str, limit: int = 20) -> List[Dict[str, Any]]:
        """A recipient's expenses that can still take a refund, newest first,
        with what is left to refund on each. The recipient matches whatever
        its case, as in the recipient catalogue."""
        with self.db_connection(commit=False) as conn:
            cursor = conn.cursor()
            rows = cursor.execute(f"""
                SELECT t.id, t.transaction_date, t.amount, t.destinataire, t.description,
                       t.type_id, t.subtype_id, t.account_id,
                       tt.name AS type_name, ts.name AS subtype_name,
                       a.name AS account_name, a.currency
                  FROM transactions t
                  JOIN transaction_types tt ON tt.id = t.type_id
                  LEFT JOIN transaction_subtypes ts ON ts.id = t.subtype_id
                  JOIN accounts a ON a.id = t.account_id
                 WHERE {self._REFUNDABLE}
                   AND LOWER(TRIM(t.destinataire)) = LOWER(TRIM(?))
                 ORDER BY t.transaction_date DESC, t.id DESC
            """, ((recipient or ''),)).fetchall()
            rates = self.get_rate_book()
            result = []
            for row in rows:
                refunded = self._refunded_total(cursor, row['id'], rates=rates)
                remaining = round(-row['amount'] - refunded, 2)
                if remaining > 0.005:
                    result.append({**dict(row), 'refunded_amount': round(refunded, 2),
                                   'remaining': remaining})
                if len(result) >= limit:
                    break
        return result

    def get_refund_recipients(self) -> List[str]:
        """Recipients with at least one expense that can still take a refund."""
        with self.db_connection(commit=False) as conn:
            cursor = conn.cursor()
            rows = cursor.execute(f"""
                SELECT t.id, t.amount, TRIM(t.destinataire) AS name,
                       EXISTS (SELECT 1 FROM transactions r WHERE r.refund_of_id = t.id) AS has_refunds
                  FROM transactions t
                  JOIN transaction_types tt ON tt.id = t.type_id
                 WHERE {self._REFUNDABLE}
            """).fetchall()
            rates = self.get_rate_book()
            names: Dict[str, str] = {}
            for row in rows:
                key = row['name'].lower()
                if key in names:
                    continue
                if row['has_refunds'] and \
                        -row['amount'] - self._refunded_total(cursor, row['id'], rates=rates) <= 0.005:
                    continue
                names[key] = row['name']
        return sorted(names.values(), key=str.lower)

    def delete_transaction(self, transaction_id: int) -> bool:
        """Delete a transaction. If it's a transfer with a linked mirror, delete both sides."""
        with self.db_connection(commit=True) as conn:
            return self._delete_transaction(conn, transaction_id)

    def _delete_transaction(self, conn, transaction_id: int) -> bool:
        """Body of delete_transaction, running inside a managed connection.

        The caller owns the transaction: commit and rollback are handled by
        db_connection(), so an exception here can no longer leave the connection
        (and its write lock) dangling.
        """
        cursor = conn.cursor()

        # Get transaction data before deletion to reverse balance
        cursor.execute("""
            SELECT t.*, tt.category
            FROM transactions t
            JOIN transaction_types tt ON t.type_id = tt.id
            WHERE t.id = ?
        """, (transaction_id,))
        transaction = cursor.fetchone()

        if not transaction:
            return False

        lock = self._linked_row_lock(cursor, transaction_id)
        if lock:
            raise ValueError(
                f"This row is part of {lock['part_of']} and cannot be deleted here. {lock['remedy']}")

        refunds = cursor.execute(
            "SELECT COUNT(*) FROM transactions WHERE refund_of_id = ?", (transaction_id,)).fetchone()[0]
        if refunds:
            raise ValueError(
                f"This expense has {refunds} refund{'s' if refunds != 1 else ''}: delete "
                f"{'them' if refunds != 1 else 'it'} first")

        transaction = dict(transaction)
        linked_transfer_id = transaction.get('linked_transfer_id')

        # Reverse balance if transaction was confirmed AND not historical
        if transaction['confirmed'] and not transaction.get('is_historical', False):
            # Reverse the balance change (negate the amount)
            self._update_account_balance(
                cursor,
                transaction['account_id'],
                -transaction['amount'],  # Reverse the amount
                transaction['category']
            )

            # If there's a linked mirror transaction, reverse and delete it too
            if linked_transfer_id and transaction['category'] == 'transfer':
                cursor.execute("""
                    SELECT t.*, tt.category
                    FROM transactions t
                    JOIN transaction_types tt ON t.type_id = tt.id
                    WHERE t.id = ?
                """, (linked_transfer_id,))
                mirror = cursor.fetchone()
                if mirror:
                    mirror = dict(mirror)
                    if mirror['confirmed'] and not mirror.get('is_historical', False):
                        self._update_account_balance(
                            cursor,
                            mirror['account_id'],
                            -mirror['amount'],
                            mirror['category']
                        )
                    # Break the mutual link before deleting. The two sides of a
                    # transfer point at each other through linked_transfer_id, so
                    # removing either row first violates the other's foreign key.
                    cursor.execute(
                        "UPDATE transactions SET linked_transfer_id = NULL WHERE id IN (?, ?)",
                        (transaction_id, linked_transfer_id)
                    )
                    cursor.execute("DELETE FROM transactions WHERE id = ?", (linked_transfer_id,))
                    logger.info(f"Deleted mirror transaction {linked_transfer_id}")
            elif not linked_transfer_id and transaction['is_transfer'] and transaction['transfer_account_id'] and transaction['category'] == 'transfer':
                # Legacy transfer without mirror: reverse destination balance directly
                if transaction.get('transfer_amount') is not None:
                    self._update_account_balance(cursor, transaction['transfer_account_id'], -abs(transaction['transfer_amount']), 'transfer')
                else:
                    self._update_account_balance(cursor, transaction['transfer_account_id'], -abs(transaction['amount']), 'transfer')

        # Delete the transaction
        cursor.execute("DELETE FROM transactions WHERE id = ?", (transaction_id,))

        success = cursor.rowcount > 0

        if success:
            logger.info(f"Deleted transaction {transaction_id}")
        return success

    # ==================== EXPORT ====================

    def export_to_json(self, start_date: str = None, end_date: str = None) -> str:
        """Export transactions to JSON."""
        filters = {}
        if start_date:
            filters['start_date'] = start_date
        if end_date:
            filters['end_date'] = end_date

        transactions = self.get_transactions(filters)
        
        export_data = {
            "export_date": datetime.now().isoformat(),
            "start_date": start_date,
            "end_date": end_date,
            "transaction_count": len(transactions),
            "transactions": transactions
        }

        return json.dumps(export_data, indent=2, default=str)

    # ==================== ENVELOPES ====================

    def get_envelopes(self, include_inactive: bool = False) -> List[Dict[str, Any]]:
        """Get all envelopes."""
        with self.db_connection(commit=False) as conn:
            cursor = conn.cursor()
        
            if include_inactive:
                cursor.execute("SELECT * FROM envelopes ORDER BY is_active DESC, name")
            else:
                cursor.execute("SELECT * FROM envelopes WHERE is_active = 1 ORDER BY name")
        
            rows = cursor.fetchall()
            return [dict(row) for row in rows]

    def get_envelope(self, envelope_id: int) -> Optional[Dict[str, Any]]:
        """Get a specific envelope."""
        with self.db_connection(commit=False) as conn:
            cursor = conn.cursor()
            cursor.execute("SELECT * FROM envelopes WHERE id = ?", (envelope_id,))
            row = cursor.fetchone()
            return dict(row) if row else None

    #: Goal settings a create or an edit may set. The saved amount is not one:
    #: it is the sum of the goal's entries, kept by triggers (2.42.0).
    _GOAL_COLUMNS = ('name', 'description', 'target_amount', 'deadline', 'color',
                     'is_active', 'tags', 'owner_id', 'currency', 'monthly_amount',
                     'auto_put_aside', 'reminder', 'day', 'account_id', 'kind',
                     'expected_return')

    _INVEST_GOAL_NO_ENTRY = ("A monthly investment follows the purchases on its account: "
                             "add a purchase instead")

    def _check_goal_settings(self, cursor, data: Dict[str, Any]) -> None:
        """Refuse settings the goal could not work with. `data` is the whole
        goal as it will be saved."""
        kind = data.get('kind') or 'save'
        if kind not in ('save', 'invest'):
            raise ValueError("Unknown kind of goal")
        target = data.get('target_amount') or 0
        if target < 0:
            raise ValueError("The amount to save cannot be negative")
        if data.get('day') is not None and not 1 <= int(data['day']) <= 28:
            raise ValueError("Choose a day between 1 and 28")
        if data.get('monthly_amount') is not None and data['monthly_amount'] <= 0:
            raise ValueError("The monthly amount must be more than 0")
        if data.get('expected_return') is not None and not -50 <= data['expected_return'] <= 50:
            raise ValueError("The yearly growth must be between -50 % and 50 %")
        if kind == 'invest':
            # It follows the buys on one investment account, against a
            # monthly amount: nothing to reach, nothing to put aside by hand.
            if not data.get('monthly_amount'):
                raise ValueError("Enter how much you want to invest each month")
            if not data.get('account_id'):
                raise ValueError("Choose the investment account")
            account = cursor.execute("SELECT account_type FROM accounts WHERE id = ?",
                                     (data['account_id'],)).fetchone()
            if not account or account['account_type'] != 'investment':
                raise ValueError("Choose an investment account")
            if target or data.get('deadline') or data.get('auto_put_aside'):
                raise ValueError("A monthly investment has no amount to reach, date "
                                 "or automatic put-aside")
            return
        # No target: a goal that keeps going, at its monthly amount.
        if not target and not data.get('monthly_amount'):
            raise ValueError("Enter the amount you want to save, or how much to put "
                             "aside each month")
        if not target and data.get('deadline') and not data.get('monthly_amount'):
            raise ValueError("With a date, enter the amount you want to save")
        if data.get('auto_put_aside') and not data.get('account_id'):
            raise ValueError("Choose the account the money is put aside on")

    def _check_goal_account(self, cursor, envelope_id: int, account_id: Optional[int],
                            currency: Optional[str] = None) -> None:
        """An entry's account holds the goal's currency: the amounts are in it."""
        if not account_id:
            return
        if currency is None:
            row = cursor.execute("SELECT currency FROM envelopes WHERE id = ?",
                                 (envelope_id,)).fetchone()
            currency = row['currency'] if row else None
        account = cursor.execute("SELECT name, currency FROM accounts WHERE id = ?",
                                 (account_id,)).fetchone()
        if not account:
            raise ValueError("Account not found")
        if currency and account['currency'] != currency:
            raise ValueError(f"{account['name']} is in {account['currency']}, this goal in "
                             f"{currency}: choose an account in {currency}")

    def add_envelope(self, envelope_data: Dict[str, Any]) -> int:
        """A new savings goal. A starting amount (`current_amount`) becomes its
        first entry, on `account_id` when one is given."""
        data = {k: v for k, v in envelope_data.items() if k in self._GOAL_COLUMNS}
        data.setdefault('description', '')
        data.setdefault('color', '#4ECDC4')
        data.setdefault('is_active', 1)
        data.setdefault('tags', '')
        if not data.get('currency'):
            data['currency'] = self.get_preference('display_currency', 'EUR')
        start = round(float(envelope_data.get('current_amount') or 0), 2)
        with self.db_connection(commit=True) as conn:
            cursor = conn.cursor()
            data['target_amount'] = round(float(data.get('target_amount') or 0), 2)
            if data.get('kind') == 'invest' and data.get('account_id'):
                # Its amounts are those of the account it follows.
                row = cursor.execute("SELECT currency FROM accounts WHERE id = ?",
                                     (data['account_id'],)).fetchone()
                if row:
                    data['currency'] = row['currency']
                if start:
                    raise ValueError("A monthly investment follows your purchases: "
                                     "it has no starting amount")
            self._check_goal_settings(cursor, data)
            self._check_goal_account(cursor, 0, data.get('account_id'), data['currency'])
            columns = ', '.join(data)
            cursor.execute(f"INSERT INTO envelopes ({columns}) VALUES ({', '.join('?' * len(data))})",
                           list(data.values()))
            envelope_id = cursor.lastrowid
            if start:
                cursor.execute("""
                    INSERT INTO envelope_transactions
                        (envelope_id, transaction_date, amount, account_id, description, kind)
                    VALUES (?, DATE('now'), ?, ?, 'Starting amount', 'start')
                """, (envelope_id, start, data.get('account_id')))
            logger.info(f"Added envelope: {data['name']}")
            return envelope_id

    def update_envelope(self, envelope_id: int, updates: Dict[str, Any]) -> bool:
        """Change a goal's settings. The saved amount follows its entries."""
        updates = {k: v for k, v in updates.items() if k in self._GOAL_COLUMNS}
        if not updates:
            return False
        with self.db_connection(commit=True) as conn:
            cursor = conn.cursor()
            current = cursor.execute("SELECT * FROM envelopes WHERE id = ?",
                                     (envelope_id,)).fetchone()
            if not current:
                return False
            if 'kind' in updates and (updates['kind'] or 'save') != (current['kind'] or 'save'):
                raise ValueError("A goal cannot change kind: create a new goal instead")
            if 'target_amount' in updates:
                updates['target_amount'] = round(float(updates['target_amount'] or 0), 2)
            if (current['kind'] == 'invest' and updates.get('account_id')
                    and updates['account_id'] != current['account_id']):
                row = cursor.execute("SELECT currency FROM accounts WHERE id = ?",
                                     (updates['account_id'],)).fetchone()
                if row:
                    updates['currency'] = row['currency']
            merged = {**dict(current), **updates}
            self._check_goal_settings(cursor, merged)
            if 'currency' in updates and updates['currency'] != current['currency']:
                used = cursor.execute("""SELECT COUNT(*) FROM envelope_transactions
                                          WHERE envelope_id = ? AND account_id IS NOT NULL""",
                                      (envelope_id,)).fetchone()[0]
                if used:
                    raise ValueError("The currency cannot change once money is put aside on an account")
            self._check_goal_account(cursor, envelope_id, merged.get('account_id'), merged['currency'])
            set_clause = ", ".join(f"{key} = ?" for key in updates)
            cursor.execute(f"UPDATE envelopes SET {set_clause} WHERE id = ?",
                           list(updates.values()) + [envelope_id])
            logger.info(f"Updated envelope {envelope_id}")
            return cursor.rowcount > 0

    def delete_envelope(self, envelope_id: int) -> bool:
        """Delete an envelope (soft delete - mark as inactive)."""
        with self.db_connection(commit=True) as conn:
            cursor = conn.cursor()

            cursor.execute("UPDATE envelopes SET is_active = 0 WHERE id = ?", (envelope_id,))
            success = cursor.rowcount > 0

            if success:
                logger.info(f"Deleted (deactivated) envelope {envelope_id}")
            return success

    def permanent_delete_envelope(self, envelope_id: int) -> bool:
        """Permanently delete an envelope and all its transactions."""
        conn = self._get_connection()
        cursor = conn.cursor()

        try:
            # Delete all envelope transactions first (foreign key constraint)
            cursor.execute("DELETE FROM envelope_transactions WHERE envelope_id = ?", (envelope_id,))

            # Delete the envelope
            cursor.execute("DELETE FROM envelopes WHERE id = ?", (envelope_id,))
            success = cursor.rowcount > 0

            conn.commit()

            if success:
                logger.info(f"Permanently deleted envelope {envelope_id}")
            return success
        except Exception as e:
            conn.rollback()
            logger.error(f"Failed to permanently delete envelope {envelope_id}: {e}")
            return False
        finally:
            conn.close()

    def add_envelope_transaction(self, envelope_transaction_data: Dict[str, Any]) -> int:
        """Money put aside for a goal (positive) or taken out (negative),
        optionally on an account and linked to a ledger line. The goal's saved
        amount follows by trigger."""
        data = envelope_transaction_data
        with self.db_connection(commit=True) as conn:
            cursor = conn.cursor()
            goal = cursor.execute("SELECT kind FROM envelopes WHERE id = ?",
                                  (data['envelope_id'],)).fetchone()
            if not goal:
                raise ValueError("Savings goal not found")
            if goal['kind'] == 'invest':
                raise ValueError(self._INVEST_GOAL_NO_ENTRY)
            if not round(float(data.get('amount') or 0), 2):
                raise ValueError("Enter an amount")
            self._check_goal_account(cursor, data['envelope_id'], data.get('account_id'))
            cursor.execute("""
                INSERT INTO envelope_transactions
                (envelope_id, transaction_date, amount, account_id, description, transaction_id, kind)
                VALUES (?, ?, ?, ?, ?, ?, ?)
            """, (
                data['envelope_id'],
                data.get('transaction_date') or datetime.now().strftime('%Y-%m-%d'),
                round(float(data['amount']), 2),
                data.get('account_id'),
                data.get('description', ''),
                data.get('transaction_id'),
                data.get('kind') or 'manual',
            ))
            logger.info(f"Added envelope transaction: {data['amount']} to envelope {data['envelope_id']}")
            return cursor.lastrowid

    def update_envelope_transaction(self, entry_id: int, updates: Dict[str, Any]) -> bool:
        """Correct an entry: amount, date, account or note."""
        allowed = {k: v for k, v in updates.items()
                   if k in ('amount', 'transaction_date', 'account_id', 'description')}
        if not allowed:
            return False
        with self.db_connection(commit=True) as conn:
            cursor = conn.cursor()
            entry = cursor.execute("SELECT * FROM envelope_transactions WHERE id = ?",
                                   (entry_id,)).fetchone()
            if not entry:
                return False
            if 'amount' in allowed:
                allowed['amount'] = round(float(allowed['amount'] or 0), 2)
                if not allowed['amount']:
                    raise ValueError("Enter an amount, or delete the entry")
            if 'account_id' in allowed:
                self._check_goal_account(cursor, entry['envelope_id'], allowed['account_id'])
            partner = entry['moved_with'] if entry['kind'] == 'move' else None
            if partner:
                # A move changes as one: its two halves keep opposite amounts
                # and the same date and note.
                if 'account_id' in allowed:
                    raise ValueError("To move to other accounts, delete this move and make a new one")
                if 'amount' in allowed:
                    allowed['amount'] = abs(allowed['amount']) * (1 if entry['amount'] > 0 else -1)
                shared = {k: v for k, v in allowed.items() if k != 'amount'}
                if 'amount' in allowed:
                    shared_partner = {**shared, 'amount': -allowed['amount']}
                else:
                    shared_partner = shared
                if shared_partner:
                    clause = ", ".join(f"{key} = ?" for key in shared_partner)
                    cursor.execute(f"UPDATE envelope_transactions SET {clause} WHERE id = ?",
                                   list(shared_partner.values()) + [partner])
            set_clause = ", ".join(f"{key} = ?" for key in allowed)
            cursor.execute(f"UPDATE envelope_transactions SET {set_clause} WHERE id = ?",
                           list(allowed.values()) + [entry_id])
            return cursor.rowcount > 0

    def delete_envelope_transaction(self, entry_id: int) -> bool:
        """Remove an entry (a move, both its halves); the goal's saved amount
        follows."""
        with self.db_connection(commit=True) as conn:
            entry = conn.execute("SELECT kind, moved_with FROM envelope_transactions WHERE id = ?",
                                 (entry_id,)).fetchone()
            if entry and entry['kind'] == 'move' and entry['moved_with']:
                conn.execute("DELETE FROM envelope_transactions WHERE id = ?", (entry['moved_with'],))
            cursor = conn.execute("DELETE FROM envelope_transactions WHERE id = ?", (entry_id,))
            return cursor.rowcount > 0

    def goal_by_account(self, envelope_id: int) -> List[Dict[str, Any]]:
        """Where a goal's money is kept: per account (None: no account in
        particular), what of it is there."""
        with self.db_connection(commit=False) as conn:
            return [dict(r) for r in conn.execute("""
                SELECT et.account_id, a.name AS account_name, ROUND(SUM(et.amount), 2) AS amount
                  FROM envelope_transactions et
                  LEFT JOIN accounts a ON a.id = et.account_id
                 WHERE et.envelope_id = ?
                 GROUP BY et.account_id
                HAVING ABS(SUM(et.amount)) > 0.005
                 ORDER BY SUM(et.amount) DESC""", (envelope_id,)).fetchall()]

    def move_goal_money(self, envelope_id: int, amount: float, from_account_id: Optional[int],
                        to_account_id: Optional[int], on: Optional[str] = None,
                        note: str = '') -> Tuple[int, int]:
        """Move some of a goal's money from one account to another (2.43.1):
        the goal keeps its total, only where it is kept changes. Two entries
        of kind 'move', each naming the other."""
        amount = round(abs(float(amount or 0)), 2)
        if not amount:
            raise ValueError("Enter the amount to move")
        if from_account_id == to_account_id:
            raise ValueError("Choose two different accounts")
        with self.db_connection(commit=True) as conn:
            cursor = conn.cursor()
            if not cursor.execute("SELECT 1 FROM envelopes WHERE id = ?", (envelope_id,)).fetchone():
                raise ValueError("Savings goal not found")
            self._check_goal_account(cursor, envelope_id, to_account_id)
            here = cursor.execute("""SELECT COALESCE(SUM(amount), 0) FROM envelope_transactions
                                      WHERE envelope_id = ? AND account_id IS ?""",
                                  (envelope_id, from_account_id)).fetchone()[0]
            if amount > round(here, 2) + 0.005:
                raise ValueError(f"Only {here:,.2f} of this goal is kept there")
            day = on or datetime.now().strftime('%Y-%m-%d')
            names = {row['id']: row['name'] for row in cursor.execute(
                "SELECT id, name FROM accounts WHERE id IN (?, ?)", (from_account_id or 0, to_account_id or 0))}
            text = note or (f"Moved from {names.get(from_account_id, 'no account in particular')} "
                            f"to {names.get(to_account_id, 'no account in particular')}")
            ids = []
            for account, signed in ((from_account_id, -amount), (to_account_id, amount)):
                cursor.execute("""
                    INSERT INTO envelope_transactions
                        (envelope_id, transaction_date, amount, account_id, description, kind)
                    VALUES (?, ?, ?, ?, ?, 'move')""", (envelope_id, day, signed, account, text))
                ids.append(cursor.lastrowid)
            cursor.execute("UPDATE envelope_transactions SET moved_with = ? WHERE id = ?", (ids[1], ids[0]))
            cursor.execute("UPDATE envelope_transactions SET moved_with = ? WHERE id = ?", (ids[0], ids[1]))
            return ids[0], ids[1]

    def get_envelope_allocations_by_account(self) -> List[Dict[str, Any]]:
        """What each account has reserved, and what is genuinely free.

        Envelopes never move money — they earmark it — so an account's balance
        says nothing about how much of it is already promised. Without this,
        "1 000 EUR available" could be entirely spoken for.
        """
        with self.db_connection(commit=False) as conn:
            rows = conn.execute("""
                SELECT a.id, a.name, a.currency, a.account_type,
                       ROUND(COALESCE(a.balance, 0), 2) AS balance,
                       ROUND(COALESCE((
                           SELECT SUM(et.amount)
                             FROM envelope_transactions et
                             JOIN envelopes e ON e.id = et.envelope_id
                            WHERE et.account_id = a.id AND e.is_active = 1
                       ), 0), 2) AS allocated
                  FROM accounts a
                 ORDER BY a.name
            """).fetchall()

        # Which goals that is (2.43.1).
        goals: Dict[Any, List[Dict[str, Any]]] = {}
        for item in self.get_envelope_allocations_detail():
            goals.setdefault(item['account_id'], []).append(
                {'envelope_id': item['envelope_id'], 'name': item['envelope_name'],
                 'amount': item['allocated']})
        return [{
            'account_id': row['id'],
            'name': row['name'],
            'currency': row['currency'],
            'account_type': row['account_type'],
            'balance': row['balance'],
            'allocated': row['allocated'],
            'available': round(row['balance'] - row['allocated'], 2),
            'over_allocated': row['allocated'] > row['balance'],
            'goals': sorted(goals.get(row['id'], []), key=lambda g: -g['amount']),
        } for row in rows]

    def get_envelope_allocations_detail(self, account_id: int = None) -> List[Dict[str, Any]]:
        """Which envelope holds what, on which account."""
        query = """
            SELECT e.id AS envelope_id, e.name AS envelope_name, e.color,
                   et.account_id, a.name AS account_name, a.currency,
                   ROUND(SUM(et.amount), 2) AS allocated
              FROM envelope_transactions et
              JOIN envelopes e ON e.id = et.envelope_id
              LEFT JOIN accounts a ON a.id = et.account_id
             WHERE e.is_active = 1
        """
        params = []
        if account_id:
            query += " AND et.account_id = ?"
            params.append(account_id)
        query += " GROUP BY e.id, et.account_id HAVING allocated != 0 ORDER BY e.name"

        with self.db_connection(commit=False) as conn:
            return [dict(row) for row in conn.execute(query, params).fetchall()]

    def check_envelope_allocation(self, account_id: int, amount: float,
                                  envelope_id: int = None) -> Optional[str]:
        """Warn when an allocation would promise more than an account holds.

        Returns a message, or None when there is nothing to say. Deliberately a
        warning and not a refusal: earmarking money you expect to arrive is a
        legitimate way to plan.
        """
        if not account_id or amount <= 0:
            return None

        with self.db_connection(commit=False) as conn:
            row = conn.execute("""
                SELECT ROUND(COALESCE(a.balance, 0), 2) AS balance, a.name, a.currency,
                       ROUND(COALESCE((
                           SELECT SUM(et.amount)
                             FROM envelope_transactions et
                             JOIN envelopes e ON e.id = et.envelope_id
                            WHERE et.account_id = a.id AND e.is_active = 1
                       ), 0), 2) AS allocated
                  FROM accounts a WHERE a.id = ?
            """, (account_id,)).fetchone()

        if not row:
            return None

        free = round(row['balance'] - row['allocated'], 2)
        if amount <= free:
            return None

        return (f"{row['name']} holds {row['balance']:,.2f} {row['currency']} with "
                f"{row['allocated']:,.2f} already reserved, so only {free:,.2f} is "
                f"free — this allocation of {amount:,.2f} goes beyond it.")

    def get_envelope_transactions(self, envelope_id: int) -> List[Dict[str, Any]]:
        """Get all transactions for an envelope, including linked transaction details if present."""
        with self.db_connection(commit=False) as conn:
            cursor = conn.cursor()

            cursor.execute("""
                SELECT
                    et.*,
                    a.name as account_name,
                    t.transaction_date as linked_transaction_date,
                    t.description as linked_transaction_description,
                    t.amount as linked_transaction_amount
                FROM envelope_transactions et
                LEFT JOIN accounts a ON et.account_id = a.id
                LEFT JOIN transactions t ON et.transaction_id = t.id
                WHERE et.envelope_id = ?
                ORDER BY et.transaction_date DESC
            """, (envelope_id,))

            rows = cursor.fetchall()
            return [dict(row) for row in rows]

    def get_envelope_progress(self, envelope_id: int) -> Dict[str, Any]:
        """Calculate envelope progress."""
        envelope = self.get_envelope(envelope_id)
        if not envelope:
            return {}

        current = envelope['current_amount']
        target = envelope['target_amount']
        percentage = (current / target * 100) if target > 0 else 0
        remaining = target - current

        # Calculate days until deadline if set
        days_remaining = None
        months_remaining = None
        monthly_target = None

        if envelope['deadline']:
            deadline = datetime.fromisoformat(envelope['deadline']).date()
            today = datetime.now().date()
            days_remaining = (deadline - today).days

            # Calculate months remaining (more accurate for monthly planning)
            # Use relativedelta for accurate month calculation
            from dateutil.relativedelta import relativedelta

            # Calculate total months from today to deadline
            delta = relativedelta(deadline, today)
            months_remaining = delta.years * 12 + delta.months

            # If there are remaining days in the current month, count it as a partial month
            if delta.days > 0:
                months_remaining += 1

            # Calculate monthly target based on remaining amount (not total target)
            # This way it updates automatically as user adds money
            if months_remaining > 0 and remaining > 0:
                monthly_target = remaining / months_remaining
            elif remaining <= 0:
                # Goal already reached!
                monthly_target = 0
            else:
                # Deadline passed or no months remaining
                monthly_target = remaining  # Need to allocate everything now

        return {
            'envelope_id': envelope_id,
            'name': envelope['name'],
            'current_amount': current,
            'target_amount': target,
            'percentage': round(percentage, 1),
            'remaining_amount': remaining,
            'deadline': envelope['deadline'],
            'days_remaining': days_remaining,
            'months_remaining': months_remaining,
            'monthly_target': round(monthly_target, 2) if monthly_target is not None else None,
            'is_complete': current >= target,
            'color': envelope['color']
        }

 # ==================== DEBTS ====================

    def get_debts(self, include_inactive: bool = False) -> List[Dict[str, Any]]:
        """Get all debts."""
        with self.db_connection(commit=False) as conn:
            cursor = conn.cursor()
        
            if include_inactive:
                query = """
                    SELECT d.*, a.name as account_name, a.owner_id as owner_id
                    FROM debts d
                    LEFT JOIN accounts a ON d.linked_account_id = a.id
                    ORDER BY d.is_active DESC, d.name
                """
            else:
                query = """
                    SELECT d.*, a.name as account_name, a.owner_id as owner_id
                    FROM debts d
                    LEFT JOIN accounts a ON d.linked_account_id = a.id
                    WHERE d.is_active = 1
                    ORDER BY d.name
                """
        
            cursor.execute(query)
            rows = cursor.fetchall()
            return [dict(row) for row in rows]

    def get_debt(self, debt_id: int) -> Optional[Dict[str, Any]]:
        """Get a specific debt by ID."""
        with self.db_connection(commit=False) as conn:
            cursor = conn.cursor()

            cursor.execute("""
                SELECT d.*, a.name as account_name
                FROM debts d
                LEFT JOIN accounts a ON d.linked_account_id = a.id
                WHERE d.id = ?
            """, (debt_id,))

            row = cursor.fetchone()

            return dict(row) if row else None

    def add_debt(self, debt_data: Dict[str, Any]) -> int:
        """Add a new debt.

        linked_account_id is required because every payment recorded against
        this debt is debited from that account — see add_debt_payment().
        """
        if not debt_data.get('linked_account_id'):
            raise ValueError(
                "linked_account_id is required: payments on this debt need an "
                "account to be debited from"
            )

        with self.db_connection(commit=True) as conn:
            cursor = conn.cursor()

            cursor.execute("""
                INSERT INTO debts
                (name, principal_amount, current_balance, interest_rate, interest_type,
                 monthly_payment, payment_day, start_date, linked_account_id, currency, is_active)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """, (
                debt_data['name'],
                debt_data['principal_amount'],
                debt_data.get('current_balance', debt_data['principal_amount']),
                debt_data['interest_rate'],
                debt_data['interest_type'],
                debt_data['monthly_payment'],
                debt_data['payment_day'],
                debt_data['start_date'],
                debt_data['linked_account_id'],
                debt_data.get('currency', 'EUR'),
                debt_data.get('is_active', 1)
            ))

            debt_id = cursor.lastrowid

            logger.info(f"Added debt: {debt_data['name']}")
            return debt_id

    def _rename_debt_subtypes(self, cursor, old_name: str, new_name: str) -> None:
        """Follow a debt rename through to the categories its payments use."""
        if old_name == new_name:
            return
        cursor.execute(
            "SELECT id FROM transaction_types "
            "WHERE name IN ('Debt', 'Debt Interest', 'Debt Principal')")
        for type_row in cursor.fetchall():
            for suffix in ('', ' (extra)'):
                cursor.execute(
                    "UPDATE transaction_subtypes SET name = ? WHERE type_id = ? AND name = ?",
                    (f"{new_name}{suffix}", type_row['id'], f"{old_name}{suffix}"))

    def update_debt(self, debt_id: int, updates: Dict[str, Any]) -> bool:
        """Update an existing debt."""
        ALLOWED_COLUMNS = {
            'name', 'principal_amount', 'current_balance', 'interest_rate', 'interest_type',
            'monthly_payment', 'start_date', 'payment_day', 'is_active', 'notes',
            'linked_account_id', 'currency'
        }
        updates = {k: v for k, v in updates.items() if k in ALLOWED_COLUMNS}
        if not updates:
            return False

        conn = self._get_connection()
        try:
            cursor = conn.cursor()

            # A rename has to reach the categories the payments are filed under,
            # or past payments end up orphaned in a subtype nothing points at.
            previous_name = None
            if 'name' in updates:
                row = cursor.execute(
                    "SELECT name FROM debts WHERE id = ?", (debt_id,)).fetchone()
                previous_name = row['name'] if row else None

            set_clause = ", ".join([f"{key} = ?" for key in updates.keys()])
            values = list(updates.values()) + [debt_id]

            cursor.execute(f"UPDATE debts SET {set_clause} WHERE id = ?", values)
            success = cursor.rowcount > 0

            if success and previous_name:
                self._rename_debt_subtypes(cursor, previous_name, updates['name'])

            # If debt fully paid off, deactivate it
            if success and 'current_balance' in updates and updates['current_balance'] <= 0:
                cursor.execute("UPDATE debts SET is_active = 0 WHERE id = ?", (debt_id,))
                logger.info(f"Debt {debt_id} marked as inactive (fully paid)")

            conn.commit()
            return success
        finally:
            conn.close()

    def delete_debt(self, debt_id: int) -> bool:
        """Deactivate a debt."""
        with self.db_connection(commit=True) as conn:
            cursor = conn.cursor()

            cursor.execute("UPDATE debts SET is_active = 0 WHERE id = ?", (debt_id,))
            success = cursor.rowcount > 0

            return success

    def get_or_create_debt_category(self, debt_name: str, payment_type: str = 'regular',
                                    part: str = 'interest') -> tuple[int, int]:
        """Type and subtype a debt payment row is filed under.

        A payment splits in two and the halves are not the same kind of money, so
        they cannot share a type: category lives on the type, not the row.

            Debt Interest  (expense)  -> what the loan costs you
            Debt Principal (transfer) -> cash turning into a smaller debt

        Each debt gets its own subtype under both, plus an "(extra)" sibling, so
        reports show per-loan figures instead of one shared 'Payment' bucket.
        The legacy 'Debt' type is left alone; the Data check's "Old loan
        payments counted as spending" moves old rows across.
        """
        type_name, category = (
            ('Debt Interest', 'expense') if part == 'interest'
            else ('Debt Principal', 'transfer'))
        subtype_name = self.get_debt_subtype_name(debt_name, payment_type)

        with self.db_connection(commit=True) as conn:
            cursor = conn.cursor()
            cursor.execute("SELECT id FROM transaction_types WHERE name = ?", (type_name,))
            row = cursor.fetchone()
            if row:
                type_id = row['id']
            else:
                cursor.execute(
                    "INSERT INTO transaction_types (name, category, icon, color) "
                    "VALUES (?, ?, ?, ?)",
                    (type_name, category, '💳', '#E17055'))
                type_id = cursor.lastrowid
                logger.info(f"Created '{type_name}' transaction type ({category})")

            cursor.execute(
                "SELECT id FROM transaction_subtypes WHERE type_id = ? AND name = ?",
                (type_id, subtype_name))
            sub = cursor.fetchone()
            if sub:
                subtype_id = sub['id']
            else:
                cursor.execute(
                    "INSERT INTO transaction_subtypes (type_id, name) VALUES (?, ?)",
                    (type_id, subtype_name))
                subtype_id = cursor.lastrowid
                logger.info(f"Created debt subtype '{subtype_name}' under {type_name}")

        return type_id, subtype_id

    def get_debt_subtype_name(self, debt_name: str, payment_type: str = 'regular') -> str:
        """Subtype a debt's payments are filed under.

        Each debt gets its own, so reports show what each loan actually costs
        rather than one undifferentiated 'Payment' bucket. Extra payments get a
        sibling so they can be told apart at a glance.
        """
        return f"{debt_name} (extra)" if payment_type == 'extra' else debt_name

    def get_or_create_debt_subtype(self, debt_name: str) -> tuple[int, int]:
        """
        Get or create a subtype for a specific debt under the 'Debt' transaction type.

        Returns:
            tuple: (type_id, subtype_id) for the Debt type and specific debt subtype
        """
        with self.db_connection(commit=True) as conn:
            cursor = conn.cursor()

            # Get or create the 'Debt' transaction type
            cursor.execute("SELECT id FROM transaction_types WHERE name = 'Debt'")
            result = cursor.fetchone()

            if not result:
                # Create the Debt transaction type if it doesn't exist
                cursor.execute(
                    "INSERT INTO transaction_types (name, category, icon, color) VALUES (?, ?, ?, ?)",
                    ('Debt', 'expense', '💳', '#E17055')
                )
                debt_type_id = cursor.lastrowid
                logger.info("Created 'Debt' transaction type")
            else:
                debt_type_id = result['id']

            # Check if subtype for this debt already exists
            cursor.execute("""
                SELECT id FROM transaction_subtypes
                WHERE type_id = ? AND name = ?
            """, (debt_type_id, debt_name))

            subtype_result = cursor.fetchone()

            if subtype_result:
                subtype_id = subtype_result['id']
                logger.info(f"Using existing debt subtype: {debt_name}")
            else:
                # Create new subtype for this debt
                cursor.execute("""
                    INSERT INTO transaction_subtypes (type_id, name)
                    VALUES (?, ?)
                """, (debt_type_id, debt_name))
                subtype_id = cursor.lastrowid
                logger.info(f"Created new debt subtype: {debt_name}")

            return (debt_type_id, subtype_id)

    def ensure_investment_types_exist(self):
        """
        Ensure that all required investment transaction types and subtypes exist.
        Creates them if they don't exist.

        Required types:
        - Investments (expense) -> Securities Purchase
        - Investment Income (income) -> Dividends, Realised Gain
        """
        with self.db_connection(commit=True) as conn:
            cursor = conn.cursor()

            # 1. Ensure 'Investments' type exists (for buying securities - transfer, not expense)
            # Investment purchases are wealth conversion (cash → securities), not consumption.
            cursor.execute("SELECT id, category FROM transaction_types WHERE name = 'Investments'")
            result = cursor.fetchone()

            if not result:
                cursor.execute(
                    "INSERT INTO transaction_types (name, category, icon, color) VALUES (?, ?, ?, ?)",
                    ('Investments', 'transfer', '📈', '#6C5CE7')
                )
                investments_type_id = cursor.lastrowid
                logger.info("Created 'Investments' transaction type")
            else:
                investments_type_id = result['id']
                # Migrate existing records: change category from 'expense' to 'transfer'
                if result['category'] == 'expense':
                    cursor.execute(
                        "UPDATE transaction_types SET category = 'transfer' WHERE name = 'Investments'",
                    )
                    logger.info("Migrated 'Investments' transaction type category from 'expense' to 'transfer'")

            # Add 'Securities Purchase' subtype
            cursor.execute("""
                SELECT id FROM transaction_subtypes
                WHERE type_id = ? AND name = 'Securities Purchase'
            """, (investments_type_id,))

            if not cursor.fetchone():
                cursor.execute("""
                    INSERT INTO transaction_subtypes (type_id, name)
                    VALUES (?, 'Securities Purchase')
                """, (investments_type_id,))
                logger.info("Created 'Securities Purchase' subtype")

            # 2. Ensure 'Investment Income' type exists
            cursor.execute("SELECT id FROM transaction_types WHERE name = 'Investment Income'")
            result = cursor.fetchone()

            if not result:
                cursor.execute(
                    "INSERT INTO transaction_types (name, category, icon, color) VALUES (?, ?, ?, ?)",
                    ('Investment Income', 'income', '💰', '#00B894')
                )
                inv_income_type_id = cursor.lastrowid
                logger.info("Created 'Investment Income' transaction type")
            else:
                inv_income_type_id = result['id']

            # 'Securities Sale' carries the capital coming back from a sale.
            # It sits under Investments (transfer) because returning your own
            # money is not income — only the gain above cost is.
            cursor.execute("SELECT id FROM transaction_types WHERE name = 'Investments'")
            inv_type = cursor.fetchone()
            if inv_type:
                cursor.execute(
                    "SELECT id FROM transaction_subtypes WHERE type_id = ? AND name = 'Securities Sale'",
                    (inv_type['id'],))
                if not cursor.fetchone():
                    cursor.execute(
                        "INSERT INTO transaction_subtypes (type_id, name) VALUES (?, 'Securities Sale')",
                        (inv_type['id'],))
                    logger.info("Created 'Securities Sale' subtype")

            # 'Realised Gain' carries only the profit. Signed: a loss is negative,
            # which the monthly summary counts on the expense side.
            cursor.execute("SELECT id FROM transaction_types WHERE name = 'Investment Income'")
            income_type = cursor.fetchone()
            if income_type:
                cursor.execute(
                    "SELECT id FROM transaction_subtypes WHERE type_id = ? AND name = 'Realised Gain'",
                    (income_type['id'],))
                if not cursor.fetchone():
                    cursor.execute(
                        "INSERT INTO transaction_subtypes (type_id, name) VALUES (?, 'Realised Gain')",
                        (income_type['id'],))
                    logger.info("Created 'Realised Gain' subtype")

            # Ensure 'Dividends' subtype exists
            cursor.execute("""
                SELECT id FROM transaction_subtypes
                WHERE type_id = ? AND name = 'Dividends'
            """, (inv_income_type_id,))

            if not cursor.fetchone():
                cursor.execute("""
                    INSERT INTO transaction_subtypes (type_id, name)
                    VALUES (?, 'Dividends')
                """, (inv_income_type_id,))
                logger.info("Created 'Dividends' subtype")

            logger.info("All investment transaction types verified/created")

    @staticmethod
    def monthly_interest(balance: float, annual_rate_percent: float) -> float:
        """A month's interest on a balance. Both sides of a payment use this: the
        ledger rows and the payment record must split it to the same cent."""
        return round((balance * (annual_rate_percent / 100)) / 12, 2)

    def _debt_balance_on(self, cursor, debt: Dict[str, Any], on_date: str) -> float:
        """What was owed at the end of a date: today's balance plus anything repaid since."""
        repaid_since = cursor.execute("""
            SELECT COALESCE(SUM(principal_paid + COALESCE(extra_payment, 0)), 0)
              FROM debt_payments WHERE debt_id = ? AND payment_date > ?
        """, (debt['id'], on_date)).fetchone()[0]
        return (debt.get('current_balance') or 0) + repaid_since

    def _split_debt_payment(self, cursor, debt: Dict[str, Any], amount: float,
                            payment_type: str, payment_date: str) -> Tuple[float, float]:
        """(interest, capital) of a payment. The only place this is worked out, so
        the ledger rows and the payment record cannot disagree by a cent.

        Interest is charged on what was owed that day, so a payment entered late
        does not take the interest of a smaller balance.
        """
        amount = round(amount, 2)
        if payment_type == 'extra':
            interest = 0.0
        else:
            owed = self._debt_balance_on(cursor, debt, payment_date)
            interest = min(self.monthly_interest(owed, debt['interest_rate']), amount)
        capital = round(amount - interest, 2)

        left = max(0.0, debt.get('current_balance') or 0)
        if capital > left + 0.005:
            raise ValueError(f"Only {left + interest:.2f} {debt.get('currency') or 'EUR'} left to repay")
        return interest, capital

    def _insert_debt_payment(self, cursor, debt: Dict[str, Any], payment_data: Dict[str, Any]) -> int:
        """The payment record and the loan balance, for ledger rows already written."""
        total_payment = payment_data['amount']
        payment_type = payment_data.get('payment_type', 'regular')
        interest_paid, capital = self._split_debt_payment(
            cursor, debt, total_payment, payment_type, payment_data['payment_date'])

        if payment_type == 'extra':
            # The whole amount reduces the principal, with no interest charged.
            extra_payment = total_payment
            principal_paid = 0.0
        else:
            extra_payment = payment_data.get('extra_payment', 0)
            principal_paid = round(max(0, capital - extra_payment), 2)
        total_principal = principal_paid + extra_payment

        cursor.execute("""
            INSERT INTO debt_payments
            (debt_id, transaction_id, principal_transaction_id, payment_date,
             amount, principal_paid, interest_paid, extra_payment, notes)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        """, (
            debt['id'],
            payment_data.get('transaction_id'),
            # The second ledger row. Without it, deleting a payment would
            # reverse the interest and leave the principal behind.
            payment_data.get('principal_transaction_id'),
            payment_data['payment_date'],
            total_payment,
            principal_paid,
            interest_paid,
            extra_payment,
            payment_data.get('notes')
        ))
        payment_id = cursor.lastrowid

        cursor.execute("""
            UPDATE debts
            SET current_balance = ROUND(current_balance - ?, 2)
            WHERE id = ?
        """, (total_principal, debt['id']))
        new_balance = cursor.execute("SELECT current_balance FROM debts WHERE id = ?",
                                     (debt['id'],)).fetchone()[0]
        if new_balance <= 0:
            cursor.execute("UPDATE debts SET is_active = 0 WHERE id = ?", (debt['id'],))
            logger.info(f"Debt {debt['id']} marked as inactive (fully paid)")

        logger.info(f"Added debt payment for debt {debt['id']}: Interest={interest_paid:.2f}, Principal={principal_paid:.2f}, Extra={extra_payment}")
        return payment_id

    def add_debt_payment(self, payment_data: Dict[str, Any]) -> int:
        """Record a debt payment for ledger rows that already exist."""
        with self.db_connection(commit=True) as conn:
            cursor = conn.cursor()
            debt = dict(cursor.execute("SELECT * FROM debts WHERE id = ?",
                                       (payment_data['debt_id'],)).fetchone())
            return self._insert_debt_payment(cursor, debt, payment_data)

    def _debt_payment_categories(self, debt: Dict[str, Any], payment_type: str) -> Dict[str, Tuple[int, int]]:
        """The categories a payment's rows go under. Read first: creating one opens
        its own write connection, which would wait on the payment's own."""
        parts = ['principal']
        if payment_type != 'extra' and debt.get('interest_rate'):
            parts.append('interest')
        return {part: self.get_or_create_debt_category(debt['name'], payment_type, part) for part in parts}

    def _debt_payment_account(self, cursor, debt: Dict[str, Any], account_id: Optional[int],
                              check_currency: bool = True) -> int:
        """The account a payment comes from, by default the one linked to the debt."""
        chosen = account_id or debt.get('linked_account_id')
        if not chosen:
            raise ValueError("Debt has no linked account. Please link an account to this debt first.")
        account = cursor.execute("SELECT currency FROM accounts WHERE id = ?", (chosen,)).fetchone()
        if not account:
            raise ValueError("Account not found")
        currency = debt.get('currency') or 'EUR'
        if check_currency and account_id and account['currency'] != currency:
            raise ValueError(f"This loan is in {currency}: pay it from a {currency} account")
        return chosen

    def _record_debt_payment(self, conn, debt_id: int, data: Dict[str, Any],
                             categories: Dict[str, Tuple[int, int]]) -> Dict[str, Any]:
        """Ledger rows, payment record and loan balance, on the caller's transaction."""
        cursor = conn.cursor()
        debt = dict(cursor.execute("SELECT * FROM debts WHERE id = ?", (debt_id,)).fetchone())
        account_id = self._debt_payment_account(cursor, debt, data.get('account_id'),
                                                check_currency=not data.get('same_account'))
        payment_type = data.get('payment_type') or 'regular'
        is_extra = payment_type == 'extra'
        interest, capital = self._split_debt_payment(
            cursor, debt, data['amount'], payment_type, data['payment_date'])

        label = "Extra payment" if is_extra else "Monthly payment"
        rows = {}
        for part, amount in (('interest', interest), ('principal', capital)):
            if not amount:
                continue
            type_id, subtype_id = categories[part]
            rows[part] = self._add_transaction(conn, {
                'account_id': account_id,
                'transaction_date': data['payment_date'],
                'amount': -abs(amount),
                'type_id': type_id,
                'subtype_id': subtype_id,
                'description': f"{label} ({part}): {debt['name']}",
                'destinataire': debt['name'],
                # The creditor's name, not a recipient: keep it exactly as the debt has it.
                'keep_recipient_spelling': True,
                'currency': debt.get('currency') or 'EUR',
                'transfer_account_id': None,
                'confirmed': True,
                'tags': "Extra Debt Payment" if is_extra else "Debt Payment",
            })

        payment_id = self._insert_debt_payment(cursor, debt, {
            'amount': data['amount'],
            'payment_type': payment_type,
            'payment_date': data['payment_date'],
            'transaction_id': rows.get('interest'),
            'principal_transaction_id': rows.get('principal'),
            'notes': data.get('notes'),
        })
        return {'payment_id': payment_id, 'interest': interest, 'principal': capital}

    def record_debt_payment(self, debt_id: int, data: Dict[str, Any]) -> Dict[str, Any]:
        """Record a payment as one unit: `data` holds amount, payment_date, and
        optionally payment_type, account_id and notes.

        One entry, but two ledger rows: the interest, which is money genuinely
        spent, and the capital, which turns cash into a smaller debt. Anything
        refused or failing leaves no row behind.
        """
        debt = self.get_debt(debt_id)
        if not debt:
            raise ValueError("Debt not found")
        categories = self._debt_payment_categories(debt, data.get('payment_type') or 'regular')
        with self.db_connection(commit=True) as conn:
            return self._record_debt_payment(conn, debt_id, data, categories)

    def _delete_debt_payment(self, conn, payment: Dict[str, Any]) -> None:
        """Take a payment off the books, on the caller's transaction."""
        cursor = conn.cursor()

        # Give the debt back what this payment took off it. Paying it off closed
        # the loan, so undoing that opens it again; a loan someone deleted while
        # money was still owed stays deleted.
        restored = (payment.get('principal_paid') or 0) + (payment.get('extra_payment') or 0)
        owed = cursor.execute("SELECT current_balance FROM debts WHERE id = ?",
                              (payment['debt_id'],)).fetchone()[0]
        cursor.execute("UPDATE debts SET current_balance = ROUND(current_balance + ?, 2) WHERE id = ?",
                       (restored, payment['debt_id']))
        if owed <= 0.005 and restored > 0:
            cursor.execute("UPDATE debts SET is_active = 1 WHERE id = ?", (payment['debt_id'],))

        # Drop the payment row first: it holds foreign keys to both ledger
        # rows, so deleting those while it still points at them is refused.
        cursor.execute("DELETE FROM debt_payments WHERE id = ?", (payment['id'],))

        # Reverse the cash and drop both ledger rows.
        for column in ('transaction_id', 'principal_transaction_id'):
            row_id = payment.get(column)
            if not row_id:
                continue
            # _delete_transaction knows a row that never moved the balance.
            self._delete_transaction(conn, row_id)

        logger.info(f"Deleted debt payment {payment['id']}, restored {restored:.2f} to debt {payment['debt_id']}")

    def delete_debt_payment(self, payment_id: int) -> bool:
        """Undo a payment: remove its ledger rows and give the debt back its balance."""
        with self.db_connection(commit=True) as conn:
            payment = conn.execute("SELECT * FROM debt_payments WHERE id = ?", (payment_id,)).fetchone()
            if not payment:
                return False
            self._delete_debt_payment(conn, dict(payment))
            return True

    def update_debt_payment(self, payment_id: int, changes: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        """Correct a payment by taking it off the books and recording it again, as
        one transaction. `changes` may hold amount, payment_date, payment_type,
        account_id and notes. The other payments keep the split they were given.
        """
        with self.db_connection(commit=False) as conn:
            payment = conn.execute("SELECT * FROM debt_payments WHERE id = ?", (payment_id,)).fetchone()
            if not payment:
                return None
            payment = dict(payment)
            row_id = payment.get('transaction_id') or payment.get('principal_transaction_id')
            row = conn.execute("SELECT account_id FROM transactions WHERE id = ?", (row_id,)).fetchone()

        # Recording it again would debit cash that nothing says has left.
        if not row:
            raise ValueError("This payment has no ledger rows to correct. Delete it and record it again")

        debt = self.get_debt(payment['debt_id'])
        data = {
            'amount': changes.get('amount') or payment['amount'],
            'payment_date': changes.get('payment_date') or payment['payment_date'],
            'payment_type': changes.get('payment_type')
            or ('extra' if payment.get('extra_payment') else 'regular'),
            'account_id': changes.get('account_id') or row['account_id'],
            # A payment that stays where it is may already differ from the loan's
            # currency: its default account is never checked either.
            'same_account': changes.get('account_id') in (None, row['account_id']),
            'notes': changes['notes'] if 'notes' in changes else payment.get('notes'),
        }
        categories = self._debt_payment_categories(debt, data['payment_type'])
        with self.db_connection(commit=True) as conn:
            self._delete_debt_payment(conn, payment)
            return self._record_debt_payment(conn, payment['debt_id'], data, categories)

    def get_linked_row_groups(self) -> Dict[int, str]:
        """Ledger rows that are one movement at the bank: the two rows of a loan
        payment, or the capital and gain of a sale."""
        with self.db_connection(commit=False) as conn:
            groups = {}
            for row in conn.execute("""
                SELECT 'loan:' || id AS key, transaction_id AS a, principal_transaction_id AS b
                  FROM debt_payments
                 UNION ALL
                SELECT 'trade:' || id, linked_transaction_id, gain_transaction_id
                  FROM investment_transactions
            """).fetchall():
                for row_id in (row['a'], row['b']):
                    if row_id:
                        groups[row_id] = row['key']
            return groups

    # ==================== CATEGORIZATION RULES ====================
    # "Lines whose shop or description contains REWE go to Food › Groceries."
    # A rule wins over the suggestion from past lines; the longest matching
    # text wins over a shorter one ("REWE CITY" over "REWE").

    _RULE_SELECT = """
        SELECT r.id, r.match_text, r.subtype_id, ts.name AS subtype_name,
               ts.type_id, tt.name AS type_name, tt.category AS kind, r.created_at
          FROM category_rules r
          JOIN transaction_subtypes ts ON ts.id = r.subtype_id
          JOIN transaction_types tt ON tt.id = ts.type_id
    """

    def list_category_rules(self) -> List[Dict[str, Any]]:
        with self.db_connection(commit=False) as conn:
            return [dict(row) for row in conn.execute(
                self._RULE_SELECT + " ORDER BY LOWER(r.match_text)").fetchall()]

    def save_category_rule(self, match_text: str, subtype_id: int) -> Dict[str, Any]:
        """Add a rule, or point an existing one with the same text elsewhere.
        Raises ValueError with a message for the user."""
        text = (match_text or "").strip()
        if len(text) < 2:
            raise ValueError("Type at least 2 letters of the shop or description")
        if len(text) > 100:
            raise ValueError("Keep it under 100 letters")
        with self.db_connection(commit=True) as conn:
            cursor = conn.cursor()
            sub = cursor.execute(
                "SELECT ts.id, tt.name AS type_name FROM transaction_subtypes ts "
                "JOIN transaction_types tt ON tt.id = ts.type_id WHERE ts.id = ?",
                (subtype_id,)).fetchone()
            if not sub:
                raise ValueError("That subcategory does not exist")
            if sub['type_name'] in _APP_MANAGED_TYPE_NAMES or self._is_app_owned_subtype(cursor, subtype_id):
                raise ValueError("The app files lines under this category itself; choose another one")
            existing = cursor.execute("SELECT id FROM category_rules WHERE LOWER(match_text) = LOWER(?)",
                                      (text,)).fetchone()
            if existing:
                cursor.execute("UPDATE category_rules SET match_text = ?, subtype_id = ? WHERE id = ?",
                               (text, subtype_id, existing['id']))
                rule_id = existing['id']
            else:
                rule_id = cursor.execute("INSERT INTO category_rules (match_text, subtype_id) VALUES (?, ?)",
                                         (text, subtype_id)).lastrowid
            return dict(cursor.execute(self._RULE_SELECT + " WHERE r.id = ?", (rule_id,)).fetchone())

    def delete_category_rule(self, rule_id: int) -> bool:
        with self.db_connection(commit=True) as conn:
            return conn.execute("DELETE FROM category_rules WHERE id = ?", (rule_id,)).rowcount == 1

    def match_category_rule(self, recipient: Optional[str], description: Optional[str] = None) -> Optional[Dict[str, Any]]:
        """The rule for a line, by its shop or person, else its description."""
        texts = [t.lower() for t in (recipient, description) if t and t.strip()]
        if not texts:
            return None
        best = None
        for rule in self.list_category_rules():
            needle = rule['match_text'].lower()
            if any(needle in text for text in texts):
                if best is None or len(needle) > len(best['match_text']):
                    best = rule
        return best

    def get_app_owned_subtype_ids(self) -> set:
        """Subcategories only the app files rows under."""
        with self.db_connection(commit=False) as conn:
            return {row[0] for row in conn.execute(_APP_OWNED_SUBTYPE_IDS).fetchall()}

    def get_debt_payments(self, debt_id: int) -> List[Dict[str, Any]]:
        """Get all payments for a specific debt."""
        with self.db_connection(commit=False) as conn:
            cursor = conn.cursor()
        
            cursor.execute("""
                SELECT dp.*,
                       COALESCE(i.destinataire, c.destinataire) AS destinataire,
                       COALESCE(i.description, c.description) AS description,
                       ROUND(dp.interest_paid + dp.principal_paid
                             + COALESCE(dp.extra_payment, 0), 2) AS total_paid,
                       CASE WHEN COALESCE(dp.extra_payment, 0) > 0 THEN 'extra'
                            ELSE 'regular' END AS payment_type,
                       COALESCE(i.account_id, c.account_id) AS account_id,
                       (SELECT name FROM accounts
                         WHERE id = COALESCE(i.account_id, c.account_id)) AS account_name
                FROM debt_payments dp
                -- Either row can be absent: a payment with no interest has only
                -- the capital one, so joining on the interest row hid it.
                LEFT JOIN transactions i ON dp.transaction_id = i.id
                LEFT JOIN transactions c ON dp.principal_transaction_id = c.id
                WHERE dp.debt_id = ?
                ORDER BY dp.payment_date DESC
            """, (debt_id,))
        
            rows = cursor.fetchall()
            return [dict(row) for row in rows]

    @staticmethod
    def _next_debt_payment_date(debt: Dict[str, Any]):
        """The first payment still to come: the payment day on or after today, or
        after the loan's start date when its repayments have not begun."""
        from calendar import monthrange
        from datetime import date
        from dateutil.relativedelta import relativedelta

        start = date.today()
        if debt.get('start_date'):
            start = max(start, date.fromisoformat(str(debt['start_date'])[:10]))
        wanted_day = debt.get('payment_day') or start.day
        due = start.replace(day=min(wanted_day, monthrange(start.year, start.month)[1]))
        if due < start:
            following = start + relativedelta(months=1)
            due = following.replace(day=min(wanted_day, monthrange(following.year, following.month)[1]))
        return due

    def debt_payoff_summary(self, debt_id: int) -> Optional[Dict[str, Any]]:
        """When a loan ends and what it still costs, read from its schedule. None
        when the monthly payment never clears it."""
        schedule = self.generate_amortization_schedule(debt_id)
        if not schedule or schedule[-1]['balance'] > 0.01:
            return None
        return {
            'months': len(schedule),
            'payoff_date': schedule[-1]['date'],
            'total_interest': round(sum(row['interest'] for row in schedule), 2),
        }

    def generate_amortization_schedule(self, debt_id: int) -> List[Dict[str, Any]]:
        """Generate month-by-month amortization schedule for a debt.

        Args:
            debt_id: ID of the debt to generate schedule for

        Returns:
            List of dictionaries containing payment schedule details:
            - payment_number: Payment number in sequence
            - date: Payment date (YYYY-MM-DD)
            - payment: Total payment amount
            - principal: Principal portion of payment
            - interest: Interest portion of payment
            - balance: Remaining balance after payment
        """
        from datetime import datetime
        from dateutil.relativedelta import relativedelta

        debt = self.get_debt(debt_id)
        if not debt:
            return []

        schedule = []
        balance = float(debt['current_balance'])
        payment = float(debt['monthly_payment'])
        first_date = self._next_debt_payment_date(debt)

        # Generate schedule until balance is paid off (max 360 months = 30 years)
        while balance > 0.01 and len(schedule) < 360:
            current_date = first_date + relativedelta(months=len(schedule))

            # The same split a real payment gets.
            interest = self.monthly_interest(balance, debt['interest_rate'])

            # Principal is what's left after interest
            principal = min(payment - interest, balance)

            # If payment doesn't cover interest, set principal to 0
            if principal < 0:
                principal = 0

            # Update balance
            balance -= principal

            # Add to schedule
            schedule.append({
                'payment_number': len(schedule) + 1,
                'date': current_date.strftime('%Y-%m-%d'),
                'payment': round(min(payment, principal + interest), 2),
                'principal': round(principal, 2),
                'interest': round(interest, 2),
                'balance': round(max(balance, 0), 2),
            })

        return schedule

# ==================== BUDGETS ====================

    def get_budgets(self, include_inactive: bool = False) -> List[Dict[str, Any]]:
        """Get all budgets."""
        with self.db_connection(commit=False) as conn:
            cursor = conn.cursor()

            if include_inactive:
                query = """
                    SELECT b.*, tt.name as type_name, tt.icon, tt.color,
                           o.name as owner_name
                    FROM budgets b
                    JOIN transaction_types tt ON b.type_id = tt.id
                    LEFT JOIN owners o ON b.owner_id = o.id
                    ORDER BY b.is_active DESC, tt.name
                """
            else:
                query = """
                    SELECT b.*, tt.name as type_name, tt.icon, tt.color,
                           o.name as owner_name
                    FROM budgets b
                    JOIN transaction_types tt ON b.type_id = tt.id
                    LEFT JOIN owners o ON b.owner_id = o.id
                    WHERE b.is_active = 1
                    ORDER BY tt.name
                """

            cursor.execute(query)
            budgets = [dict(row) for row in cursor.fetchall()]
            for b in budgets:
                b['alert_levels'] = parse_alert_levels(b.get('alert_levels'))
            return budgets

    def add_budget(self, budget_data: Dict[str, Any]) -> int:
        """Add a new budget.

        Args:
            budget_data: Dict with keys:
                - type_id: Transaction type ID
                - amount: Budget amount
                - currency: Currency code (default 'EUR')
                - period: 'monthly' or 'yearly' (default 'monthly')
                - start_date: Budget start date
                - end_date: Optional budget end date
                - is_active: Whether budget is active (default 1)
        """
        with self.db_connection(commit=True) as conn:
            cursor = conn.cursor()

            cursor.execute("""
                INSERT INTO budgets (type_id, owner_id, amount, currency, period, start_date,
                                     end_date, is_active, alert_levels)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """, (
                budget_data['type_id'],
                budget_data.get('owner_id'),
                budget_data['amount'],
                budget_data.get('currency', 'EUR'),
                budget_data.get('period', 'monthly'),
                budget_data['start_date'],
                budget_data.get('end_date'),
                budget_data.get('is_active', 1),
                dump_alert_levels(budget_data.get('alert_levels')),
            ))

            budget_id = cursor.lastrowid
            logger.info(f"Added budget for type {budget_data['type_id']} in {budget_data.get('currency', 'EUR')}")
            return budget_id

    def update_budget(self, budget_id: int, updates: Dict[str, Any]) -> bool:
        """Update a budget."""
        # Whitelist allowed columns to prevent SQL injection
        ALLOWED_COLUMNS = {
            'type_id', 'owner_id', 'subtype_id', 'amount', 'period', 'start_date', 'end_date',
            'is_active', 'rollover', 'notes', 'currency', 'alert_levels'
        }
        updates = {k: v for k, v in updates.items() if k in ALLOWED_COLUMNS}
        if 'alert_levels' in updates:
            updates['alert_levels'] = dump_alert_levels(updates['alert_levels'])
        if not updates:
            return False

        conn = self._get_connection()
        try:
            cursor = conn.cursor()

            set_clause = ", ".join([f"{key} = ?" for key in updates.keys()])
            values = list(updates.values()) + [budget_id]

            cursor.execute(f"UPDATE budgets SET {set_clause} WHERE id = ?", values)

            success = cursor.rowcount > 0
            conn.commit()
            return success
        finally:
            conn.close()

    def delete_budget(self, budget_id: int) -> bool:
        """Deactivate a budget."""
        with self.db_connection(commit=True) as conn:
            cursor = conn.cursor()
        
            cursor.execute("UPDATE budgets SET is_active = 0 WHERE id = ?", (budget_id,))
            success = cursor.rowcount > 0
            return success

    # ==================== IN-APP NOTIFICATIONS ====================

    def get_notified_levels(self, kind: str, period_keys: List[str]) -> Dict[Tuple[int, str], int]:
        """Highest level already notified per (budget_id, period_key)."""
        if not period_keys:
            return {}
        marks = ",".join("?" for _ in period_keys)
        with self.db_connection(commit=False) as conn:
            rows = conn.execute(f"""
                SELECT budget_id, period_key, MAX(level) AS level FROM notifications
                WHERE kind = ? AND period_key IN ({marks})
                GROUP BY budget_id, period_key
            """, [kind, *period_keys]).fetchall()
        return {(r['budget_id'], r['period_key']): r['level'] for r in rows}

    def add_notification(self, kind: str, budget_id: Optional[int], period_key: str,
                         level: int, title: str, message: str,
                         link: Optional[str] = None) -> Optional[int]:
        """Store an alert. None when that exact alert exists already."""
        with self.db_connection(commit=True) as conn:
            cursor = conn.execute("""
                INSERT OR IGNORE INTO notifications
                    (kind, budget_id, period_key, level, title, message, link)
                VALUES (?, ?, ?, ?, ?, ?, ?)
            """, (kind, budget_id, period_key, level, title, message, link))
            return cursor.lastrowid if cursor.rowcount else None

    def get_unsent_signal_notifications(self, since: str) -> List[Dict[str, Any]]:
        """Alerts created at or after `since` (UTC, SQLite format) not sent to Signal."""
        with self.db_connection(commit=False) as conn:
            rows = conn.execute("""
                SELECT * FROM notifications
                WHERE signal_sent_at IS NULL AND created_at >= ?
                ORDER BY created_at, id
            """, (since,)).fetchall()
        return [dict(r) for r in rows]

    def mark_signal_sent(self, notification_id: int):
        with self.db_connection(commit=True) as conn:
            conn.execute("UPDATE notifications SET signal_sent_at = CURRENT_TIMESTAMP WHERE id = ?",
                         (notification_id,))

    def get_notifications(self, username: str, limit: int = 20) -> List[Dict[str, Any]]:
        """Most recent alerts first, each saying whether this login has read it."""
        with self.db_connection(commit=False) as conn:
            rows = conn.execute("""
                SELECT n.*, (r.notification_id IS NOT NULL) AS is_read
                FROM notifications n
                LEFT JOIN notification_reads r
                       ON r.notification_id = n.id AND r.username = ?
                ORDER BY n.created_at DESC, n.id DESC
                LIMIT ?
            """, (username, limit)).fetchall()
        return [{**dict(r), 'is_read': bool(r['is_read'])} for r in rows]

    def count_unread_notifications(self, username: str) -> int:
        with self.db_connection(commit=False) as conn:
            return conn.execute("""
                SELECT COUNT(*) FROM notifications n
                WHERE NOT EXISTS (SELECT 1 FROM notification_reads r
                                  WHERE r.notification_id = n.id AND r.username = ?)
            """, (username,)).fetchone()[0]

    def mark_notifications_read(self, username: str, ids: Optional[List[int]] = None) -> int:
        """Mark these alerts read for this login; all of them when ids is None."""
        with self.db_connection(commit=True) as conn:
            if ids is None:
                cursor = conn.execute("""
                    INSERT OR IGNORE INTO notification_reads (notification_id, username)
                    SELECT id, ? FROM notifications
                """, (username,))
            else:
                cursor = conn.executemany("""
                    INSERT OR IGNORE INTO notification_reads (notification_id, username)
                    SELECT id, ? FROM notifications WHERE id = ?
                """, [(username, i) for i in ids])
            return cursor.rowcount

    # ==================== CAPTURED PHONE NOTIFICATIONS ====================

    def add_captured_notification(self, item: Dict[str, Any]) -> bool:
        """Store one. False when this phone already sent it."""
        with self.db_connection(commit=True) as conn:
            cursor = conn.execute("""
                INSERT OR IGNORE INTO captured_notifications
                    (username, device_key_id, package, title, text, big_text, sub_text,
                     posted_at, phone_key)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """, (item['username'], item.get('device_key_id'), item['package'],
                  item.get('title'), item.get('text'), item.get('big_text'),
                  item.get('sub_text'), item['posted_at'], item['phone_key']))
            return cursor.rowcount > 0

    def get_captured_notifications(self, limit: int = 200) -> List[Dict[str, Any]]:
        with self.db_connection(commit=False) as conn:
            rows = conn.execute("""
                SELECT * FROM captured_notifications
                ORDER BY posted_at DESC, id DESC LIMIT ?
            """, (limit,)).fetchall()
        return [dict(r) for r in rows]

    def delete_captured_notifications(self, notification_id: Optional[int] = None) -> int:
        """Delete one, or all of them when no id is given."""
        with self.db_connection(commit=True) as conn:
            if notification_id is None:
                return conn.execute("DELETE FROM captured_notifications").rowcount
            return conn.execute("DELETE FROM captured_notifications WHERE id = ?",
                                (notification_id,)).rowcount

    # ==================== REPORTING ====================

    def get_monthly_summary(self, year: int, month: int) -> Dict[str, Any]:
        """Get monthly summary report with all amounts converted to the user's display currency."""
        from datetime import date
        import calendar

        display_currency = self.get_preference('display_currency', 'EUR')
        rates = self.get_rate_book()

        start_date = date(year, month, 1)
        last_day = calendar.monthrange(year, month)[1]
        end_date = date(year, month, last_day)

        transactions = self.get_transactions({
            'start_date': start_date.isoformat(),
            'end_date': end_date.isoformat()
        })

        def convert(t, raw_amount):
            return rates.convert(raw_amount, t.get('account_currency', 'EUR'), display_currency,
                                 t['transaction_date'])

        # By category, signed, as every income/expense total in the app (see
        # utils.income_and_expense): a refund lowers its expense category in the
        # month it arrives, a negative income row lowers income.
        def is_money_in(t):
            return t['category'] == 'income'

        def is_money_out(t):
            return t['category'] == 'expense'

        income = sum(convert(t, t['amount']) for t in transactions if is_money_in(t))
        expenses = sum(convert(t, -t['amount']) for t in transactions if is_money_out(t))

        income_by_cat = {}
        expense_by_cat = {}
        expense_by_cat_detailed = {}

        for t in transactions:
            if is_money_in(t):
                amt = convert(t, t['amount'])
                income_by_cat[t['type_name']] = income_by_cat.get(t['type_name'], 0) + amt
            elif is_money_out(t):
                amt = convert(t, -t['amount'])
                expense_by_cat[t['type_name']] = expense_by_cat.get(t['type_name'], 0) + amt

                type_name = t['type_name']
                subtype_name = t.get('subtype_name', 'Other')
                if type_name not in expense_by_cat_detailed:
                    expense_by_cat_detailed[type_name] = {'total': 0, 'subcategories': {}}
                expense_by_cat_detailed[type_name]['total'] += amt
                expense_by_cat_detailed[type_name]['subcategories'][subtype_name] = \
                    expense_by_cat_detailed[type_name]['subcategories'].get(subtype_name, 0) + amt

        return {
            'year': year,
            'month': month,
            'total_income': income,
            'total_expenses': expenses,
            'net': income - expenses,
            'income_by_category': income_by_cat,
            'expense_by_category': expense_by_cat,
            'expense_by_category_detailed': expense_by_cat_detailed,
            'transaction_count': len(transactions),
            'display_currency': display_currency
        }

    def get_budget_vs_actual(self, year: int, month: int) -> Dict[str, Any]:
        """Compare budgets vs actual spending for a month.

        Handles multi-currency transactions by converting them to each budget's
        currency before comparison. This ensures accurate budget tracking even
        when spending from accounts with different currencies.

        Returns:
            Dict with:
                - categories: List of budget vs actual comparisons
                - display_currency: The user's preferred display currency
        """
        import calendar
        from datetime import date, timedelta

        start_date = date(year, month, 1)
        last_day = calendar.monthrange(year, month)[1]
        end_date = date(year, month, last_day)

        # Get user's display currency for UI formatting
        display_currency = self.get_preference('display_currency', 'EUR')

        # Get active budgets and filter by date range
        all_budgets = self.get_budgets()
        budgets = []
        for b in all_budgets:
            # Include budget if any part of the requested month falls within its date range
            b_start = b.get('start_date')
            b_end = b.get('end_date')
            end_date_str = end_date.isoformat()
            # Skip if the entire month ends before the budget starts
            if b_start and end_date_str < b_start:
                continue  # Budget hasn't started yet this month
            # Skip if the month starts after the budget ends
            if b_end and start_date.isoformat() > b_end:
                continue  # Budget has already ended before this month
            budgets.append(b)

        # Aggregate expense spending per (type_id, owner_id) in a single query.
        # - The month runs up to the 1st of the next one, exclusive: "< last
        #   day" left the last day of every month out of every budget.
        # - Amounts are signed: a refund reduces spending (ABS counted it).
        # - The owner is the transaction's own when set, as everywhere else.
        # A yearly budget counts everything since 1 January, against its whole
        # amount, so the query starts there; monthly ones only take the month.
        next_month_start = (end_date + timedelta(days=1)).isoformat()
        year_start = date(year, 1, 1)
        month_start_text = start_date.isoformat()
        with self.db_connection(commit=False) as conn:
            cursor = conn.cursor()
            cursor.execute("""
                SELECT t.type_id, COALESCE(t.owner_id, a.owner_id) AS owner_id,
                       a.currency as account_currency, t.transaction_date,
                       SUM(-t.amount) as total
                FROM transactions t
                JOIN transaction_types tt ON t.type_id = tt.id
                JOIN accounts a ON t.account_id = a.id
                WHERE tt.category = 'expense'
                  AND t.transaction_date >= ?
                  AND t.transaction_date < ?
                GROUP BY t.type_id, COALESCE(t.owner_id, a.owner_id), a.currency, t.transaction_date
            """, (year_start.isoformat(), next_month_start))
            rows = cursor.fetchall()

            # A budget on the "Debt" category also counts every loan payment,
            # both its rows (2.41.0): a payment files its interest under Debt
            # Interest and the part that pays the loan back under Debt
            # Principal, neither of which a "Debt" budget saw, so an
            # interest-free loan never showed in it at all. Rows still filed
            # under Debt itself are already counted above.
            debt_type = cursor.execute(
                "SELECT id FROM transaction_types WHERE name = 'Debt' AND category = 'expense'"
            ).fetchone()
            if debt_type:
                rows = list(rows) + cursor.execute("""
                    SELECT ? AS type_id, COALESCE(t.owner_id, a.owner_id) AS owner_id,
                           a.currency AS account_currency, t.transaction_date,
                           SUM(-t.amount) AS total
                    FROM transactions t
                    JOIN accounts a ON t.account_id = a.id
                    WHERE t.id IN (SELECT transaction_id FROM debt_payments
                                    WHERE transaction_id IS NOT NULL
                                   UNION
                                   SELECT principal_transaction_id FROM debt_payments
                                    WHERE principal_transaction_id IS NOT NULL)
                      AND t.type_id != ?
                      AND t.transaction_date >= ?
                      AND t.transaction_date < ?
                    GROUP BY COALESCE(t.owner_id, a.owner_id), a.currency, t.transaction_date
                """, (debt_type['id'], debt_type['id'], year_start.isoformat(),
                      next_month_start)).fetchall()

            # Rates read once: spending converts at the rate of its day, the
            # budget amounts at today's.
            rates = self.get_rate_book()

            # Group budgets by (type_id, owner_id) for currency lookup
            budget_currency_map = {(b['type_id'], b.get('owner_id')): b.get('currency', 'EUR') for b in budgets}

            # Build actual spending maps with currency conversion
            # (type_id, owner_id) -> amount in that budget's currency
            actual_by_type_and_owner = {}  # owner-scoped budgets
            actual_by_type_all = {}        # unscoped budgets (all owners)
            # The same, since 1 January, for yearly budgets
            year_by_type_and_owner = {}
            year_by_type_all = {}

            for row in rows:
                type_id = row['type_id']
                owner_id = row['owner_id']
                account_currency = row['account_currency'] or 'EUR'
                amount = row['total']

                # Convert to budget currency for owner-scoped bucket
                budget_currency_owner = budget_currency_map.get((type_id, owner_id), display_currency)
                converted_owner = rates.convert(amount, account_currency, budget_currency_owner,
                                                row['transaction_date'])
                key = (type_id, owner_id)
                year_by_type_and_owner[key] = year_by_type_and_owner.get(key, 0) + converted_owner
                in_month = row['transaction_date'] >= month_start_text
                if in_month:
                    actual_by_type_and_owner[key] = actual_by_type_and_owner.get(key, 0) + converted_owner

                # Convert to budget currency for all-owners bucket
                budget_currency_all = budget_currency_map.get((type_id, None), display_currency)
                converted_all = rates.convert(amount, account_currency, budget_currency_all,
                                              row['transaction_date'])
                year_by_type_all[type_id] = year_by_type_all.get(type_id, 0) + converted_all
                if in_month:
                    actual_by_type_all[type_id] = actual_by_type_all.get(type_id, 0) + converted_all

            # Compare budgets vs actual
            results = []
            for budget in budgets:
                budget_currency = budget.get('currency', 'EUR')
                budget_owner_id = budget.get('owner_id')

                # A yearly budget is its whole amount against the year so far,
                # not a twelfth of it against the month.
                yearly = budget.get('period') == 'yearly'
                budget_amount = budget['amount']
                by_owner = year_by_type_and_owner if yearly else actual_by_type_and_owner
                by_type = year_by_type_all if yearly else actual_by_type_all

                if budget_owner_id:
                    actual = by_owner.get((budget['type_id'], budget_owner_id), 0)
                else:
                    actual = by_type.get(budget['type_id'], 0)
                # Refunds larger than the month's spending leave nothing spent.
                actual = max(0.0, actual)

                difference = budget_amount - actual
                percentage = (actual / budget_amount * 100) if budget_amount > 0 else 0

                # Convert to display currency for UI if different
                budget_display = budget_amount
                actual_display = actual
                difference_display = difference
                if budget_currency != display_currency:
                    budget_display = rates.convert(budget_amount, budget_currency, display_currency)
                    actual_display = rates.convert(actual, budget_currency, display_currency)
                    difference_display = rates.convert(difference, budget_currency, display_currency)

                results.append({
                    'budget_id': budget['id'],
                    'type_id': budget['type_id'],
                    'type_name': budget['type_name'],
                    'icon': budget['icon'],
                    'color': budget['color'],
                    'owner_id': budget_owner_id,
                    'owner_name': budget.get('owner_name'),
                    'period': 'yearly' if yearly else 'monthly',
                    # What the spending covers: "2026-11" for a monthly
                    # budget, "2026" (January to this month) for a yearly one.
                    'period_key': str(year) if yearly else f"{year}-{month:02d}",
                    'alert_levels': parse_alert_levels(budget.get('alert_levels')),
                    'budget': round(budget_display, 2),
                    'actual': round(actual_display, 2),
                    'difference': round(difference_display, 2),
                    'percentage': round(percentage, 1),
                    'status': 'over' if difference < 0 else 'under' if difference > 0 else 'exact',
                    'budget_currency': budget_currency,
                    'budget_original': round(budget_amount, 2),
                    'actual_original': round(actual, 2)
                })

            return {
                'categories': results,
                'display_currency': display_currency
            }

    def get_net_worth(self, as_of_date: str = None) -> Dict[str, Any]:
        """Calculate net worth as of a specific date, converted to dashboard currency."""
        from datetime import datetime

        if as_of_date is None:
            as_of_date = datetime.now().date().isoformat()

        # Get dashboard currency preference
        # display_currency, like every other figure in the app. This used to read
        # a separate 'display_currency' that defaulted to DKK, was used here and
        # nowhere else, and was absent from the settings whitelist — so net worth
        # was reported in a currency the user could neither see nor change.
        display_currency = self.get_preference('display_currency', 'EUR')

        # Get all accounts
        accounts = self.get_accounts()
        rates = self.get_exchange_rates_map()

        # Convert each account balance to dashboard currency
        accounts_converted = []
        total_assets = 0
        for a in accounts:
            original_balance = a['balance']
            converted_balance = self.convert_with_rates(original_balance, a['currency'], display_currency, rates)
            total_assets += converted_balance
            accounts_converted.append({
                'name': a['name'],
                'balance': converted_balance,
                'original_balance': original_balance,
                'currency': display_currency,
                'original_currency': a['currency']
            })

        # Get all active debts and convert to dashboard currency
        debts = self.get_debts()
        debts_converted = []
        total_debts = 0
        for d in debts:
            original_balance = d['current_balance']
            debt_currency = d.get('currency', 'EUR')
            converted_balance = self.convert_with_rates(original_balance, debt_currency, display_currency, rates)
            total_debts += converted_balance
            debts_converted.append({
                'name': d['name'],
                'balance': converted_balance,
                'original_balance': original_balance,
                'currency': display_currency,
                'original_currency': debt_currency
            })

        # Net worth
        net_worth = total_assets - total_debts

        return {
            'as_of_date': as_of_date,
            'total_assets': total_assets,
            'total_debts': total_debts,
            'net_worth': net_worth,
            'currency': display_currency,
            'accounts': accounts_converted,
            'debts': debts_converted
        }

    def get_net_worth_trend(self, start_date: str = None, end_date: str = None, frequency: str = 'monthly', owner_id: int = None) -> Dict[str, Any]:
        """Calculate net worth trend over time.

        Args:
            start_date: Start date (ISO format). If None, uses earliest transaction date
            end_date: End date (ISO format). If None, uses today
            frequency: 'monthly' or 'yearly'
            owner_id: Optional owner ID to filter by

        Returns:
            Dictionary with dates and net worth values
        """
        from datetime import datetime, date, timedelta
        from dateutil.relativedelta import relativedelta

        display_currency = self.get_preference('display_currency', 'EUR')

        # Determine date range
        if end_date is None:
            end_date = date.today().isoformat()

        if start_date is None:
            # Find earliest transaction or account opening date
            with self.db_connection(commit=False) as conn:
                cursor = conn.cursor()
                cursor.execute("SELECT MIN(transaction_date) FROM transactions")
                earliest_txn = cursor.fetchone()[0]
                cursor.execute("SELECT MIN(opening_date) FROM accounts")
                earliest_acc = cursor.fetchone()[0]

            if earliest_txn and earliest_acc:
                start_date = min(earliest_txn, earliest_acc)
            elif earliest_txn:
                start_date = earliest_txn
            elif earliest_acc:
                start_date = earliest_acc
            else:
                # No data, use one year ago
                start_date = (date.today() - relativedelta(years=1)).isoformat()

        # Build list of dates to calculate net worth for
        calculation_dates = []
        current = datetime.fromisoformat(start_date).date()
        end = datetime.fromisoformat(end_date).date()

        if frequency == 'monthly':
            # First day of each month
            while current <= end:
                calculation_dates.append(current.replace(day=1).isoformat())
                current = current + relativedelta(months=1)
        else:  # yearly
            # First day of each year
            while current <= end:
                calculation_dates.append(current.replace(month=1, day=1).isoformat())
                current = current + relativedelta(years=1)

        # Add end date if not already included
        if end.isoformat() not in calculation_dates:
            calculation_dates.append(end.isoformat())

        # Calculate net worth at each date
        trend_data = []
        accounts = self.get_accounts(owner_id=owner_id)
        debts = self.debts_of_owner(owner_id, include_inactive=True)
        rates = self.get_rate_book()
        with self.db_connection(commit=False) as conn:
            cursor = conn.cursor()
            for calc_date in calculation_dates:
                trend_data.append({
                    'date': calc_date,
                    **self._net_worth_on(cursor, calc_date, accounts, debts, display_currency, rates),
                })

        return {
            'start_date': start_date,
            'end_date': end_date,
            'frequency': frequency,
            'currency': display_currency,
            'data': trend_data
        }

    def get_net_worth_at(self, as_of: str, owner_id: int = None) -> Dict[str, Any]:
        """Net worth at the end of the day `as_of` (ISO date), rebuilt from the
        ledger the same way as each point of get_net_worth_trend."""
        display_currency = self.get_preference('display_currency', 'EUR')
        accounts = self.get_accounts(owner_id=owner_id)
        debts = self.debts_of_owner(owner_id, include_inactive=True)
        rates = self.get_rate_book()
        with self.db_connection(commit=False) as conn:
            return self._net_worth_on(conn.cursor(), as_of, accounts, debts, display_currency, rates)

    def debts_of_owner(self, owner_id: int = None, include_inactive: bool = False) -> List[Dict]:
        """Debts of one owner, or all of them. A debt has no owner of its own:
        it belongs to whoever owns the account that pays it."""
        debts = self.get_debts(include_inactive=include_inactive)
        if owner_id:
            debts = [d for d in debts if d.get('owner_id') == owner_id]
        return debts

    def _net_worth_on(self, cursor, calc_date: str, accounts, debts, display_currency: str,
                      rates: 'RateBook') -> Dict[str, float]:
        """Assets (cash and investments), debts and net worth at the end of `calc_date`,
        in the display currency at that date's rates: what it was worth then.

        `rates` from get_rate_book, read once by the caller for every date."""
        total_cash = 0
        total_investments = 0

        # Calculate balance for each account at this date
        for account in accounts:
            opening_date = account.get('opening_date')
            opening_balance = account.get('opening_balance', 0) or 0

            # If account was opened after calc_date, skip it
            if opening_date and opening_date > calc_date:
                continue

            # An investment account carries no transactions of its own —
            # its worth is the portfolio. Replaying the ledger would show
            # it as empty, which is why the trend disagreed with current
            # net worth by exactly the value of the holdings.
            #
            # Quantity is reconstructed from the trades up to this date, and the
            # price is the latest known on that date.
            if account.get('account_type') == 'investment':
                cursor.execute(f"""
                    SELECT COALESCE(SUM(
                               CASE WHEN it.transaction_type = 'buy'  THEN it.shares
                                    WHEN it.transaction_type = 'sell' THEN -it.shares
                                    ELSE 0 END), 0) AS quantity,
                           -- Same fallback as _sync_investment_account_balance:
                           -- an unquoted holding is worth its latest purchase
                           -- price on that date, not zero.
                           -- Life insurance and similar have no market price, and
                           -- treating them as worthless made the trend disagree
                           -- with current net worth by tens of thousands.
                           -- Today is worth today's quote, even with a trade since it.
                           CASE WHEN h.current_price > 0 AND ? >= DATE('now', 'localtime')
                                THEN h.current_price
                                WHEN h.current_price > 0 AND EXISTS (
                                    SELECT 1 FROM price_history ph
                                     WHERE ph.holding_id = h.id AND ph.price_date <= ?)
                                THEN (SELECT ph.price FROM price_history ph
                                       WHERE ph.holding_id = h.id AND ph.price_date <= ?
                                       ORDER BY ph.price_date DESC LIMIT 1)
                                WHEN s.investment_type = 'bond'
                                THEN COALESCE({_BOND_COST_PRICE.format(t="it")},
                                              NULLIF(h.current_price, 0),
                                              h.average_cost, 0)
                                ELSE COALESCE({_LAST_BUY_PRICE.format(on="?")},
                                              NULLIF(h.current_price, 0),
                                              h.average_cost, 0)
                           END AS price,
                           COALESCE(h.currency, s.currency) AS currency,
                           h.id, h.statement_value, h.statement_date
                      FROM investment_holdings h
                      JOIN securities s ON h.security_id = s.id
                      LEFT JOIN investment_transactions it
                             ON it.holding_id = h.id AND it.transaction_date <= ?
                     WHERE h.account_id = ?
                     GROUP BY h.id
                """, (calc_date, calc_date, calc_date, calc_date, calc_date, account['id']))
                holdings = cursor.fetchall()
                for holding in holdings:
                    held = self._holding_statement_value(cursor, holding, calc_date)
                    if held is None:
                        held = (holding['quantity'] or 0) * (holding['price'] or 0)
                    if held:
                        total_investments += rates.convert(
                            held, holding['currency'], display_currency, calc_date)
                # One with no holdings, such as a gold account fed by transfers,
                # is worth its ledger like any other account.
                if holdings:
                    continue
                # Or, once its provider has said what it is worth, that value
                # plus the payments since.
                stated = self._account_statement_value(cursor, account, calc_date)
                if stated is not None:
                    total_investments += rates.convert(
                        stated, account['currency'], display_currency, calc_date)
                    continue

            # Start with opening balance
            balance = opening_balance

            # Add all confirmed transactions up to this date. Summed by SQLite:
            # fetching every row for every date grew with the whole history.
            if opening_date:
                # If we have an opening date, only count transactions after it
                cursor.execute("""
                    SELECT COALESCE(SUM(amount), 0)
                    FROM transactions
                    WHERE account_id = ?
                      AND transaction_date <= ?
                      AND transaction_date >= ?
                      AND confirmed = 1
                """, (account['id'], calc_date, opening_date))
            else:
                # No opening date: count all transactions up to calc_date
                cursor.execute("""
                    SELECT COALESCE(SUM(amount), 0)
                    FROM transactions
                    WHERE account_id = ?
                      AND transaction_date <= ?
                      AND confirmed = 1
                """, (account['id'], calc_date))
            balance += cursor.fetchone()[0]

            # Convert to display currency
            converted_balance = rates.convert(balance, account['currency'], display_currency, calc_date)
            if account.get('account_type') == 'investment':
                total_investments += converted_balance
            else:
                total_cash += converted_balance

        # Debt balances at this snapshot date: what is owed now, plus whatever
        # has been repaid since. Working forward from the original amount was
        # wrong for a loan entered part-way through its life, which showed the
        # whole original amount as owed until its first recorded payment.
        total_debts = 0
        for debt in debts:
            # A paid-off loan stays in history. One deleted with money still on
            # it was a mistake or is no longer owed, so it leaves history too.
            if not debt.get('is_active') and (debt.get('current_balance') or 0) > 0.005:
                continue
            # You owe the money from the day you borrow it, not from the
            # day the instalments begin. start_date is the first payment
            # date — using it here hid a loan contracted in January whose
            # repayments only start in October, so the chart and the
            # net worth card disagreed by the whole principal.
            #
            # created_at is when the debt entered the books, which is the
            # closest thing to a contract date the table records.
            appeared = (debt.get('created_at') or debt.get('start_date') or '')[:10]
            if appeared and appeared > calc_date:
                continue
            cursor.execute("""
                SELECT COALESCE(SUM(principal_paid + extra_payment), 0)
                FROM debt_payments
                WHERE debt_id = ? AND payment_date > ?
            """, (debt['id'], calc_date))
            repaid_since = cursor.fetchone()[0] or 0
            debt_balance = max(0, (debt.get('current_balance') or 0) + repaid_since)
            if debt_balance > 0:
                debt_currency = debt.get('currency', 'EUR')
                converted_debt = rates.convert(debt_balance, debt_currency, display_currency, calc_date)
                total_debts += converted_debt

        total_assets = total_cash + total_investments
        return {
            'assets': total_assets,
            'cash': total_cash,
            'investments': total_investments,
            'debts': total_debts,
            'net_worth': total_assets - total_debts,
        }

    # ==================== INVESTMENTS ====================


    # Securities (master list of investment instruments)
    def get_securities(self, search: str = None, limit: int = None) -> List[Dict[str, Any]]:
        """Get securities from master list, optionally filtered by search term."""
        with self.db_connection(commit=False) as conn:
            cursor = conn.cursor()
        
            query = "SELECT * FROM securities"
            params = []
        
            if search:
                query += " WHERE symbol LIKE ? OR name LIKE ? OR isin LIKE ?"
                params = [f"%{search}%", f"%{search}%", f"%{search}%"]
        
            query += " ORDER BY symbol"
        
            if limit:
                query += " LIMIT ?"
                params.append(limit)
        
            cursor.execute(query, params)
            securities = cursor.fetchall()

            return [dict(s) for s in securities]

    def get_security(self, security_id: int) -> Dict[str, Any]:
        """Get a single security by ID."""
        with self.db_connection(commit=False) as conn:
            cursor = conn.cursor()
        
            cursor.execute("SELECT * FROM securities WHERE id = ?", (security_id,))
            security = cursor.fetchone()
        
            return security

    def add_security(self, security_data: Dict[str, Any]) -> int:
        """Add a new security to the master list."""
        with self.db_connection(commit=True) as conn:
            cursor = conn.cursor()
        
            required_fields = ['symbol', 'name', 'investment_type', 'currency']
            for field in required_fields:
                if field not in security_data:
                    raise ValueError(f"Missing required field: {field}")
        
            cursor.execute("""
                INSERT INTO securities 
                (symbol, name, investment_type, isin, exchange, currency, sector, country, notes)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """, (
                security_data['symbol'].upper(),
                security_data['name'],
                security_data['investment_type'],
                security_data.get('isin'),
                security_data.get('exchange'),
                security_data['currency'],
                security_data.get('sector'),
                security_data.get('country'),
                security_data.get('notes', '')
            ))
        
            security_id = cursor.lastrowid
        
            logger.info(f"Added security: {security_data['symbol']} - {security_data['name']}")
            return security_id

    def update_security(self, security_id: int, update_data: Dict[str, Any]) -> bool:
        """Update security information.

        NOTE: This method appears to be duplicated in the codebase - consider removing duplicate.
        """
        # Whitelist allowed columns to prevent SQL injection
        ALLOWED_COLUMNS = {
            'symbol', 'name', 'isin', 'investment_type', 'currency',
            'current_price', 'notes', 'is_active'
        }
        update_data = {k: v for k, v in update_data.items() if k in ALLOWED_COLUMNS}
        if not update_data:
            return False

        with self.db_connection(commit=True) as conn:
            cursor = conn.cursor()

            set_clause = ", ".join([f"{key} = ?" for key in update_data.keys()])
            values = list(update_data.values()) + [security_id]

            cursor.execute(f"UPDATE securities SET {set_clause}, updated_at = CURRENT_TIMESTAMP WHERE id = ?", values)

            success = cursor.rowcount > 0

            if success:
                logger.info(f"Updated security {security_id}")
            return success

    def delete_security(self, security_id: int) -> bool:
        """Delete a security from master list (only if not used by any holdings)."""
        with self.db_connection(commit=True) as conn:
            cursor = conn.cursor()
        
            # Check if security is used by any holdings
            cursor.execute("SELECT COUNT(*) FROM investment_holdings WHERE security_id = ?", (security_id,))
            count = cursor.fetchone()[0]
        
            if count > 0:
                raise ValueError("Cannot delete security that is used by existing holdings")
        
            cursor.execute("DELETE FROM securities WHERE id = ?", (security_id,))
            success = cursor.rowcount > 0
        
            if success:
                logger.info(f"Deleted security {security_id}")
            return success

    def get_investment_holdings(self, account_id: int = None) -> List[Dict[str, Any]]:
        """Get investment holdings with quantity and average cost from their trades.

        Average cost includes buy fees, as the capital of a sale does. A holding
        without trades keeps the quantity and cost stored on it.
        """
        with self.db_connection(commit=False) as conn:
            cursor = conn.cursor()
            where, params = ("WHERE h.account_id = ?", (account_id,)) if account_id else ("", ())
            cursor.execute(f"""
                SELECT h.id,
                       h.account_id,
                       h.security_id,
                       h.currency as holding_currency,
                       h.current_price,
                       h.last_price_update,
                       h.created_at as holding_created_at,
                       s.symbol,
                       s.name,
                       s.investment_type,
                       s.isin,
                       s.exchange,
                       s.currency as security_currency,
                       s.sector,
                       s.country,
                       s.notes as security_notes,
                       a.name as account_name,
                       a.currency as account_currency,
                       COUNT(t.id) AS transaction_count,
                       {_LATEST_BUY_PRICE} AS last_buy_price,
                       {_LATEST_BUY_DATE} AS last_buy_date,
                       h.statement_value,
                       h.statement_date,
                       -- Paid in since the statement (see _holding_statement_value).
                       CASE WHEN h.statement_date IS NOT NULL THEN COALESCE((
                           SELECT SUM(CASE
                                      WHEN ps.transaction_type = 'buy'
                                      THEN ps.total_amount + COALESCE(ps.fees, 0)
                                      WHEN ps.transaction_type = 'sell' THEN -ps.total_amount
                                      ELSE 0 END)
                             FROM investment_transactions ps
                            WHERE ps.holding_id = h.id
                              AND ps.transaction_date > h.statement_date
                              AND ps.transaction_date <= DATE('now', 'localtime')), 0)
                       END AS paid_since_statement,
                       CASE
                           WHEN h.quantity IS NOT NULL AND h.quantity > 0 THEN h.quantity
                           ELSE COALESCE(SUM(CASE
                               WHEN t.transaction_type = 'buy' THEN t.shares
                               WHEN t.transaction_type = 'sell' THEN -t.shares
                               ELSE 0 END), 0)
                       END as quantity,
                       CASE
                           WHEN h.average_cost IS NOT NULL AND h.average_cost > 0 THEN h.average_cost
                           WHEN SUM(CASE WHEN t.transaction_type = 'buy' THEN t.shares ELSE 0 END) > 0
                           THEN SUM(CASE WHEN t.transaction_type = 'buy'
                                         THEN t.total_amount + COALESCE(t.fees, 0) ELSE 0 END) /
                                SUM(CASE WHEN t.transaction_type = 'buy' THEN t.shares ELSE 0 END)
                           ELSE 0
                       END as average_cost
                FROM investment_holdings h
                JOIN securities s ON h.security_id = s.id
                JOIN accounts a ON h.account_id = a.id
                LEFT JOIN investment_transactions t ON h.id = t.holding_id
                {where}
                GROUP BY h.id
                ORDER BY a.name, s.symbol
            """, params)
            return [dict(row) for row in cursor.fetchall()]

    def add_investment_holding(self, holding_data: Dict[str, Any]) -> int:
        """Add a new investment holding with optional ISIN."""
        with self.db_connection(commit=True) as conn:
            cursor = conn.cursor()

            # First, ensure the security exists in the securities table
            security_id = None
        
            # If security_id is provided directly, use it
            if 'security_id' in holding_data and holding_data['security_id']:
                security_id = holding_data['security_id']
            else:
                # Otherwise, check if security already exists by symbol
                cursor.execute("SELECT id FROM securities WHERE symbol = ?", (holding_data['symbol'].upper(),))
                existing_security = cursor.fetchone()
            
                if existing_security:
                    security_id = existing_security['id']
                else:
                    # Create new security
                    cursor.execute("""
                        INSERT INTO securities 
                        (symbol, name, investment_type, isin, currency, notes)
                        VALUES (?, ?, ?, ?, ?, ?)
                    """, (
                        holding_data['symbol'].upper(),
                        holding_data['name'],
                        holding_data['investment_type'],
                        holding_data.get('isin', '').upper() if holding_data.get('isin') else None,
                        holding_data['currency'],
                        holding_data.get('notes', '')
                    ))
                    security_id = cursor.lastrowid

            # Now create the holding
            cursor.execute("""
                INSERT INTO investment_holdings
                (account_id, security_id, currency, current_price)
                VALUES (?, ?, ?, ?)
            """, (
                holding_data['account_id'],
                security_id,
                holding_data['currency'],
                holding_data.get('current_price', 0)
            ))

            holding_id = cursor.lastrowid
        
            # Get symbol for logging if available
            symbol_for_log = holding_data.get('symbol', 'Unknown')
            if symbol_for_log == 'Unknown' and security_id:
                # If we don't have symbol but have security_id, fetch it for logging
                cursor_log = conn.cursor()
                cursor_log.execute("SELECT symbol FROM securities WHERE id = ?", (security_id,))
                security_row = cursor_log.fetchone()
                if security_row:
                    symbol_for_log = security_row['symbol']
        
            logger.info(f"Added investment holding: {symbol_for_log} (ISIN: {holding_data.get('isin', 'N/A')})")

            # A new position may already carry a quantity and price.
            self._sync_investment_account_balance(cursor, holding_data['account_id'])

            return holding_id

    def update_investment_holding(self, holding_id: int, update_data: Dict[str, Any]) -> bool:
        """Update an existing investment holding.

        A holding with trades takes its quantity and average cost from them, so
        those two are ignored here: stored, they overrode every later trade
        (buy 10, edit the notes, sell 5, and it still said 10).
        """
        with self.db_connection(commit=True) as conn:
            cursor = conn.cursor()

            before = cursor.execute(
                "SELECT account_id FROM investment_holdings WHERE id = ?", (holding_id,)).fetchone()
            if not before:
                return False
            has_trades = cursor.execute(
                "SELECT 1 FROM investment_transactions WHERE holding_id = ? LIMIT 1",
                (holding_id,)).fetchone() is not None
            if has_trades:
                update_data = {k: v for k, v in update_data.items()
                               if k not in ('quantity', 'purchase_price')}

            # Build update query dynamically based on provided fields
            update_fields = []
            update_values = []

            # Only update fields that are actually provided in update_data
            if 'security_id' in update_data:
                update_fields.append("security_id = ?")
                update_values.append(update_data['security_id'])

            if 'quantity' in update_data:
                update_fields.append("quantity = ?")
                update_values.append(update_data['quantity'])

            if 'purchase_price' in update_data:
                update_fields.append("average_cost = ?")
                update_values.append(update_data['purchase_price'])

            if 'purchase_date' in update_data:
                update_fields.append("purchase_date = ?")
                update_values.append(update_data['purchase_date'])

            if 'account_id' in update_data:
                update_fields.append("account_id = ?")
                update_values.append(update_data['account_id'])

            if 'currency' in update_data:
                update_fields.append("currency = ?")
                update_values.append(update_data['currency'])

            if 'current_price' in update_data:
                update_fields.append("current_price = ?")
                update_values.append(update_data['current_price'])

            if 'notes' in update_data:
                update_fields.append("notes = ?")
                update_values.append(update_data['notes'])
        
            if not update_fields:
                # No fields to update
                return False
        
            update_values.append(holding_id)
        
            query = f"""
                UPDATE investment_holdings
                SET {', '.join(update_fields)}
                WHERE id = ?
            """
        
            cursor.execute(query, update_values)

            success = cursor.rowcount > 0

            if success:
                if 'current_price' in update_data:
                    self._record_quote(cursor, holding_id, update_data['current_price'])

                # Build log message based on what was actually updated
                updated_fields = []
                if 'security_id' in update_data:
                    updated_fields.append(f"security_id={update_data['security_id']}")
                if 'quantity' in update_data:
                    updated_fields.append(f"quantity={update_data['quantity']}")
                if 'purchase_price' in update_data:
                    updated_fields.append(f"price={update_data['purchase_price']}")
                if 'purchase_date' in update_data:
                    updated_fields.append(f"purchase_date={update_data['purchase_date']}")
                if 'account_id' in update_data:
                    updated_fields.append(f"account_id={update_data['account_id']}")
                if 'currency' in update_data:
                    updated_fields.append(f"currency={update_data['currency']}")
                if 'notes' in update_data:
                    updated_fields.append("notes")

                logger.info(f"Updated investment holding ID {holding_id}: {', '.join(updated_fields)}")

            if success:
                # The holding may have moved account: re-price the one it left
                # as well as the one it is in now.
                for account_id in {before['account_id'], update_data.get('account_id')}:
                    if account_id:
                        self._sync_investment_account_balance(cursor, account_id)

            return success

    @staticmethod
    def _record_quote(cursor, holding_id: int, price: float) -> None:
        """Today's price in the history. A quote outranks a trade made the same day."""
        if price and price > 0:
            cursor.execute("""
                INSERT OR REPLACE INTO price_history (holding_id, price_date, price, source)
                VALUES (?, DATE('now', 'localtime'), ?, 'quote')
            """, (holding_id, price))

    def update_holding_price(self, holding_id: int, new_price: float) -> bool:
        """Update the current price of a holding."""

        with self.db_connection(commit=True) as conn:
            cursor = conn.cursor()

            cursor.execute("""
                UPDATE investment_holdings
                SET current_price = ?, last_price_update = ?
                WHERE id = ?
            """, (new_price, datetime.now().isoformat(), holding_id))

            success = cursor.rowcount > 0

            if success:
                self._record_quote(cursor, holding_id, new_price)
                account_id = cursor.execute(
                    "SELECT account_id FROM investment_holdings WHERE id = ?",
                    (holding_id,)).fetchone()['account_id']
                self._sync_investment_account_balance(cursor, account_id)

            return success

    def delete_investment_holding(self, holding_id: int) -> bool:
        """
        Delete an investment holding and all its transactions.

        This method:
        1. Gets all investment transactions for this holding
        2. Reverses balance impacts on linked accounts
        3. Deletes linked transactions in the transactions table
        4. Deletes investment transactions
        5. Deletes the holding
        """
        with self.db_connection(commit=True) as conn:
            return self._delete_investment_holding(conn, holding_id)

    def _delete_investment_holding(self, conn, holding_id: int) -> bool:
        """Body of delete_investment_holding, inside a managed connection."""
        cursor = conn.cursor()

        # Get holding info for logging
        cursor.execute("""
            SELECT h.*, s.symbol, h.account_id
            FROM investment_holdings h
            JOIN securities s ON h.security_id = s.id
            WHERE h.id = ?
        """, (holding_id,))
        holding = cursor.fetchone()

        if not holding:
            return False

        holding = dict(holding)
        investment_account_id = holding['account_id']
        symbol = holding['symbol']

        # Get the linked account (checking/savings where cash movements are recorded)
        cursor.execute("SELECT linked_account_id FROM accounts WHERE id = ?", (investment_account_id,))
        inv_account = cursor.fetchone()
        linked_account_id = inv_account['linked_account_id'] if inv_account else None

        # Get all investment transactions for this holding
        cursor.execute("""
            SELECT * FROM investment_transactions
            WHERE holding_id = ?
        """, (holding_id,))
        transactions = [dict(row) for row in cursor.fetchall()]
        ledger_row_ids = []

        # Process each transaction - reverse balance impact and delete linked transaction
        for trans in transactions:
            # Reverse balance impact on linked account (if exists and within date range)
            if linked_account_id and trans.get('linked_transaction_id'):
                cursor.execute("SELECT opening_date FROM accounts WHERE id = ?", (linked_account_id,))
                account_result = cursor.fetchone()
                account_opening_date = account_result['opening_date'] if account_result else None

                # Calculate cash impact to reverse
                transaction_type = trans['transaction_type']
                if transaction_type == 'buy':
                    # Buy reduces cash (negative), so reverse by adding back
                    cash_impact = -(trans['total_amount'] + trans.get('fees', 0) + trans.get('tax', 0))
                elif transaction_type == 'sell':
                    # Sell increases cash (positive), so reverse by subtracting
                    cash_impact = trans['total_amount'] - trans.get('fees', 0) - trans.get('tax', 0)
                elif transaction_type == 'dividend':
                    # Dividend increases cash (positive), so reverse by subtracting
                    cash_impact = trans['total_amount']
                else:
                    cash_impact = 0

                # Only reverse balance if transaction is within account's active period
                should_update_balance = True
                if account_opening_date and trans.get('transaction_date'):
                    should_update_balance = trans['transaction_date'] >= account_opening_date

                if should_update_balance and cash_impact != 0:
                    # Reverse the balance change
                    cursor.execute("""
                        UPDATE accounts
                        SET balance = ROUND(balance - ?, 2)
                        WHERE id = ?
                    """, (cash_impact, linked_account_id))

                # Collect rather than delete: investment_transactions still holds
                # a foreign key to these rows, so it has to go first. A sale wrote
                # two, and the reversal above covers the cash of both.
                ledger_row_ids += [row_id for row_id in (trans['linked_transaction_id'],
                                                         trans.get('gain_transaction_id')) if row_id]

        # Delete all investment transactions for this holding, then the cash rows
        # they referenced.
        cursor.execute("DELETE FROM investment_transactions WHERE holding_id = ?", (holding_id,))
        for row_id in ledger_row_ids:
            cursor.execute("DELETE FROM transactions WHERE id = ?", (row_id,))

        # Delete the holding itself
        cursor.execute("DELETE FROM investment_holdings WHERE id = ?", (holding_id,))

        success = cursor.rowcount > 0

        if success:
            # The position is gone; whatever remains in the account is its value.
            self._sync_investment_account_balance(cursor, investment_account_id)
            logger.info(f"Deleted investment holding: {symbol} (ID: {holding_id}) with {len(transactions)} transactions")

        return success

    def add_investment_transaction(self, trans_data: Dict[str, Any]) -> int:
        """
        Add an investment transaction (buy/sell/dividend).

        This method:
        1. Creates the investment transaction record
        2. Updates the LINKED account's cash balance (checking/savings where money comes from)
        3. Creates a corresponding regular transaction in the linked account
        4. Links the two transactions together
        """
        # Ensure required investment transaction types exist
        self.ensure_investment_types_exist()

        with self.db_connection(commit=True) as conn:
            return self._add_investment_transaction(conn, trans_data)

    def _add_investment_transaction(self, conn, trans_data: Dict[str, Any]) -> int:
        """Body of add_investment_transaction, inside a managed connection.

        Writes the investment row, the linked cash row and the holding update as
        one unit — a partial write here desynchronises the portfolio from the
        cash account.
        """
        cursor = conn.cursor()

        # Get the holding's investment account_id
        cursor.execute("""
            SELECT h.account_id, s.symbol, s.name 
            FROM investment_holdings h
            JOIN securities s ON h.security_id = s.id
            WHERE h.id = ?
        """, (trans_data['holding_id'],))
        holding_result = cursor.fetchone()
        if not holding_result:
            raise ValueError(f"Holding ID {trans_data['holding_id']} not found")

        investment_account_id = holding_result['account_id']
        symbol = holding_result['symbol']
        holding_name = holding_result['name']

        # Get the linked account (where actual cash movements happen)
        cursor.execute("SELECT linked_account_id, currency FROM accounts WHERE id = ?", (investment_account_id,))
        inv_account = cursor.fetchone()

        if not inv_account or not inv_account['linked_account_id']:
            raise ValueError(f"Investment account must have a linked account for cash movements")

        linked_account_id = inv_account['linked_account_id']

        # Get linked account currency
        cursor.execute("SELECT currency FROM accounts WHERE id = ?", (linked_account_id,))
        linked_account = cursor.fetchone()
        linked_account_currency = linked_account['currency'] if linked_account else trans_data['currency']

        transaction_type = trans_data['transaction_type']
        total_amount = trans_data['total_amount']
        fees = trans_data.get('fees', 0)
        tax = trans_data.get('tax', 0)

        # Determine transaction type and subtype for the regular transaction
        # and calculate cash impact
        if transaction_type == 'buy':
            # Expense: Securities Purchase
            cursor.execute("""
                SELECT tt.id as type_id, ts.id as subtype_id
                FROM transaction_types tt
                JOIN transaction_subtypes ts ON ts.type_id = tt.id
                WHERE tt.name = 'Investments' AND ts.name = 'Securities Purchase'
            """)
            type_info = cursor.fetchone()
            if not type_info:
                raise ValueError("Transaction type 'Investments - Securities Purchase' not found in database")

            # Cash impact: negative (money leaving linked account)
            # Whole cents: the bank moves no less, and the balance rounds at each
            # step, so fractions in the ledger drift away from it.
            cash_impact = round(-(total_amount + fees + tax), 2)
            description = f"Purchase of {trans_data.get('shares', 0)} shares of {symbol}"
            destinataire = holding_name

        elif transaction_type == 'sell':
            # Two rows, not one. The money received is part capital coming back
            # and part profit; only the profit is income. Booking the whole
            # amount as income overstated it by the cost of the shares sold.
            cursor.execute("""
                SELECT tt.id as type_id, ts.id as subtype_id
                FROM transaction_types tt
                JOIN transaction_subtypes ts ON ts.type_id = tt.id
                WHERE tt.name = 'Investments' AND ts.name = 'Securities Sale'
            """)
            type_info = cursor.fetchone()
            if not type_info:
                raise ValueError("Transaction type 'Investments - Securities Sale' not found in database")

            cursor.execute("""
                SELECT tt.id as type_id, ts.id as subtype_id
                FROM transaction_types tt
                JOIN transaction_subtypes ts ON ts.type_id = tt.id
                WHERE tt.name = 'Investment Income' AND ts.name = 'Realised Gain'
            """)
            gain_type_info = cursor.fetchone()
            if not gain_type_info:
                raise ValueError("Transaction type 'Investment Income - Realised Gain' not found in database")

            cash_impact = round(total_amount - fees - tax, 2)
            shares_sold = trans_data.get('shares') or 0
            cost_of_sold, realised_gain = self._sale_split(
                cursor, trans_data['holding_id'], trans_data['transaction_date'],
                shares_sold, cash_impact)

            description = f"Sale of {shares_sold} shares of {symbol}"
            destinataire = holding_name

        elif transaction_type == 'dividend':
            # Income: Dividends
            cursor.execute("""
                SELECT tt.id as type_id, ts.id as subtype_id
                FROM transaction_types tt
                JOIN transaction_subtypes ts ON ts.type_id = tt.id
                WHERE tt.name = 'Investment Income' AND ts.name = 'Dividends'
            """)
            type_info = cursor.fetchone()
            if not type_info:
                raise ValueError("Transaction type 'Investment Income - Dividends' not found in database")

            # Cash impact: positive (money coming into linked account)
            cash_impact = round(total_amount, 2)
            description = f"Dividend from {symbol}"
            destinataire = holding_name

        else:
            raise ValueError(f"Unknown transaction type: {transaction_type}")

        # Create the ledger row(s) in the LINKED account (not the investment one).
        # A sale writes two: the capital returned, then the gain. Everything else
        # writes one. The rows always sum to the cash that actually moved.
        ledger_rows = [(
            cost_of_sold if transaction_type == 'sell' else cash_impact,
            type_info['type_id'], type_info['subtype_id'],
            trans_data.get('notes', description),
        )]
        if transaction_type == 'sell' and realised_gain:
            ledger_rows.append((
                realised_gain,
                gain_type_info['type_id'], gain_type_info['subtype_id'],
                f"Realised {'gain' if realised_gain > 0 else 'loss'} on {symbol}",
            ))

        written_ids = []
        for amount, row_type_id, row_subtype_id, row_description in ledger_rows:
            cursor.execute("""
                INSERT INTO transactions
                (account_id, transaction_date, amount, currency, description,
                 destinataire, type_id, subtype_id, confirmed)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """, (
                linked_account_id,
                trans_data['transaction_date'],
                amount,
                linked_account_currency,
                row_description,
                destinataire,
                row_type_id,
                row_subtype_id,
                True
            ))
            written_ids.append(cursor.lastrowid)

        linked_transaction_id = written_ids[0]
        gain_transaction_id = written_ids[1] if len(written_ids) > 1 else None

        # Check if transaction is before linked account opening date
        cursor.execute("SELECT opening_date FROM accounts WHERE id = ?", (linked_account_id,))
        account_result = cursor.fetchone()
        account_opening_date = account_result['opening_date'] if account_result else None

        # Only update balance if transaction is on or after account opening date
        if account_opening_date and trans_data['transaction_date'] < account_opening_date:
            logger.info(f"Investment transaction dated {trans_data['transaction_date']} is before linked account opening date {account_opening_date} - balance not updated")
        else:
            # Update LINKED account balance (not investment account)
            cursor.execute("""
                UPDATE accounts
                SET balance = ROUND(balance + ?, 2)
                WHERE id = ?
            """, (cash_impact, linked_account_id))

        # Create the investment transaction with link to regular transaction
        cursor.execute("""
            INSERT INTO investment_transactions
            (holding_id, transaction_type, transaction_date, shares, price_per_share,
             total_amount, fees, tax, currency, notes, linked_transaction_id,
             gain_transaction_id)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """, (
            trans_data['holding_id'],
            transaction_type,
            trans_data['transaction_date'],
            trans_data.get('shares'),
            trans_data.get('price_per_share'),
            total_amount,
            fees,
            tax,
            trans_data['currency'],
            trans_data.get('notes'),
            linked_transaction_id,
            gain_transaction_id
        ))

        trans_id = cursor.lastrowid

        # A real price on a real date, unless a quote already has that day.
        if transaction_type in ('buy', 'sell') and (trans_data.get('price_per_share') or 0) > 0:
            cursor.execute("""
                INSERT OR IGNORE INTO price_history (holding_id, price_date, price, source)
                VALUES (?, ?, ?, 'trade')
            """, (trans_data['holding_id'], trans_data['transaction_date'], trans_data['price_per_share']))

        # A buy dated before an existing sale changes what that sale cost.
        self._resplit_sales(cursor, trans_data['holding_id'])

        # The trade changed the position, so the account holding it is worth
        # something different now.
        self._sync_investment_account_balance(cursor, investment_account_id)

        logger.info(f"Added investment transaction: {transaction_type}, cash impact: {cash_impact} on linked account {linked_account_id}, linked to transaction {linked_transaction_id}")
        return trans_id

    def _sale_split(self, cursor, holding_id: int, sale_date: str,
                    shares_sold: float, cash_received: float) -> Tuple[float, float]:
        """Split what a sale brought in into capital returned and gain.

        The capital is the average cost, fees included, of the buys made up to
        the sale date: a later purchase cannot change what earlier shares cost.
        Never more capital than was ever put in.
        """
        bought = cursor.execute("""
            SELECT COALESCE(SUM(total_amount + COALESCE(fees, 0)), 0) AS gross_cost,
                   COALESCE(SUM(shares), 0) AS shares_bought
              FROM investment_transactions
             WHERE holding_id = ? AND transaction_type = 'buy' AND transaction_date <= ?
        """, (holding_id, sale_date)).fetchone()
        avg_cost = bought['gross_cost'] / bought['shares_bought'] if bought['shares_bought'] else 0
        cost_of_sold = round(min(avg_cost * shares_sold, bought['gross_cost']), 2)
        return cost_of_sold, round(cash_received - cost_of_sold, 2)

    def _resplit_sales(self, cursor, holding_id: int) -> None:
        """Recompute the capital/gain split of every sale of a holding.

        Adding, editing or deleting a buy changes the cost of the shares later
        sold. Each sale keeps the cash it brought in: only the division between
        its capital row and its gain row moves, so no balance changes. Sales
        from before the split existed (booked whole as income) are left alone.
        """
        gain_type = cursor.execute("""
            SELECT tt.id AS type_id, ts.id AS subtype_id
              FROM transaction_types tt
              JOIN transaction_subtypes ts ON ts.type_id = tt.id
             WHERE tt.name = 'Investment Income' AND ts.name = 'Realised Gain'
        """).fetchone()
        symbol = (cursor.execute("""
            SELECT s.symbol FROM investment_holdings h
              JOIN securities s ON s.id = h.security_id WHERE h.id = ?
        """, (holding_id,)).fetchone() or {'symbol': ''})['symbol']
        sales = cursor.execute("""
            SELECT id, transaction_date, shares, total_amount, fees, tax,
                   linked_transaction_id, gain_transaction_id
              FROM investment_transactions
             WHERE holding_id = ? AND transaction_type = 'sell'
             ORDER BY transaction_date, id
        """, (holding_id,)).fetchall()

        for sale in sales:
            capital = cursor.execute("""
                SELECT t.*, tt.category FROM transactions t
                  JOIN transaction_types tt ON tt.id = t.type_id WHERE t.id = ?
            """, (sale['linked_transaction_id'],)).fetchone()
            if not capital or capital['category'] != 'transfer' or not gain_type:
                continue
            cash = (sale['total_amount'] or 0) - (sale['fees'] or 0) - (sale['tax'] or 0)
            cost, gain = self._sale_split(cursor, holding_id, sale['transaction_date'],
                                          sale['shares'] or 0, cash)
            cursor.execute("UPDATE transactions SET amount = ? WHERE id = ?", (cost, capital['id']))
            description = f"Realised {'gain' if gain > 0 else 'loss'} on {symbol}"
            if gain and sale['gain_transaction_id']:
                cursor.execute("UPDATE transactions SET amount = ?, description = ? WHERE id = ?",
                               (gain, description, sale['gain_transaction_id']))
            elif gain:
                cursor.execute("""
                    INSERT INTO transactions
                    (account_id, transaction_date, amount, currency, description,
                     destinataire, type_id, subtype_id, confirmed)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
                """, (capital['account_id'], capital['transaction_date'], gain, capital['currency'],
                      description, capital['destinataire'], gain_type['type_id'], gain_type['subtype_id']))
                cursor.execute("UPDATE investment_transactions SET gain_transaction_id = ? WHERE id = ?",
                               (cursor.lastrowid, sale['id']))
            elif sale['gain_transaction_id']:
                # The reference goes first: it holds a foreign key to the row.
                cursor.execute("UPDATE investment_transactions SET gain_transaction_id = NULL WHERE id = ?",
                               (sale['id'],))
                cursor.execute("DELETE FROM transactions WHERE id = ?", (sale['gain_transaction_id'],))

    def get_investment_transactions(self, holding_id: int = None) -> List[Dict[str, Any]]:
        """Get investment transactions, optionally filtered by holding."""
        with self.db_connection(commit=False) as conn:
            cursor = conn.cursor()
        
            if holding_id:
                query = """
                    SELECT it.*, s.symbol, s.name
                    FROM investment_transactions it
                    JOIN investment_holdings h ON it.holding_id = h.id
                    JOIN securities s ON h.security_id = s.id
                    WHERE it.holding_id = ?
                    ORDER BY it.transaction_date DESC
                """
                cursor.execute(query, (holding_id,))
            else:
                query = """
                    SELECT it.*, s.symbol, s.name
                    FROM investment_transactions it
                    JOIN investment_holdings h ON it.holding_id = h.id
                    JOIN securities s ON h.security_id = s.id
                    ORDER BY it.transaction_date DESC
                """
                cursor.execute(query)
        
            rows = cursor.fetchall()
            return [dict(row) for row in rows]

    def update_investment_transaction(self, transaction_id: int, trans_data: Dict[str, Any]) -> bool:
        """
        Update an existing investment transaction.

        This method:
        1. Reverses the old transaction's balance impact
        2. Updates the investment transaction record
        3. Updates the linked regular transaction
        4. Applies the new transaction's balance impact
        """
        with self.db_connection(commit=True) as conn:
            return self._update_investment_transaction(conn, transaction_id, trans_data)

    def _update_investment_transaction(self, conn, transaction_id: int,
                                       trans_data: Dict[str, Any]) -> bool:
        """Body of update_investment_transaction, inside a managed connection.

        An edit is the old trade removed and the new one added, in the same
        transaction. Adding and deleting are the only code that writes a
        trade's cash rows, so an edit cannot book them any differently — the
        hand-written reversal this replaces crashed on every call, and rewrote a
        sale as whole-proceeds income beside its gain row.
        """
        exists = conn.execute(
            "SELECT 1 FROM investment_transactions WHERE id = ?", (transaction_id,)).fetchone()
        if not exists:
            return False
        self._delete_investment_transaction(conn, transaction_id)
        new_id = self._add_investment_transaction(conn, trans_data)
        logger.info(f"Updated investment transaction {transaction_id} (now {new_id})")
        return True

    def delete_investment_transaction(self, transaction_id: int) -> bool:
        """
        Delete an investment transaction.

        This method:
        1. Reverses the transaction's balance impact
        2. Deletes the linked regular transaction
        3. Deletes the investment transaction record
        """
        with self.db_connection(commit=True) as conn:
            return self._delete_investment_transaction(conn, transaction_id)

    def _delete_investment_transaction(self, conn, transaction_id: int) -> bool:
        """Body of delete_investment_transaction, inside a managed connection."""
        cursor = conn.cursor()

        # Get the transaction data
        cursor.execute("""
            SELECT it.*, h.account_id
            FROM investment_transactions it
            JOIN investment_holdings h ON it.holding_id = h.id
            WHERE it.id = ?
        """, (transaction_id,))
        trans = cursor.fetchone()

        if not trans:
            return False

        trans = dict(trans)
        investment_account_id = trans['account_id']

        # Get the linked account
        cursor.execute("SELECT linked_account_id FROM accounts WHERE id = ?", (investment_account_id,))
        inv_account = cursor.fetchone()
        linked_account_id = inv_account['linked_account_id'] if inv_account else None

        # Reverse balance impact (if within account opening date range)
        if linked_account_id:
            cursor.execute("SELECT opening_date FROM accounts WHERE id = ?", (linked_account_id,))
            account_result = cursor.fetchone()
            account_opening_date = account_result['opening_date'] if account_result else None

            # Calculate cash impact to reverse
            transaction_type = trans['transaction_type']
            total = trans['total_amount']
            fees = trans.get('fees', 0)
            tax = trans.get('tax', 0)

            if transaction_type == 'buy':
                cash_impact = -(total + fees + tax)
            elif transaction_type == 'sell':
                cash_impact = total - fees - tax
            elif transaction_type == 'dividend':
                cash_impact = total
            else:
                cash_impact = 0

            # Only reverse if transaction was on or after opening date
            if not (account_opening_date and trans['transaction_date'] < account_opening_date):
                cursor.execute("""
                    UPDATE accounts
                    SET balance = ROUND(balance - ?, 2)
                    WHERE id = ?
                """, (cash_impact, linked_account_id))

        # Delete the investment transaction first: it holds the foreign key to
        # the linked cash row, so removing that row while the reference still
        # exists trips the constraint.
        cursor.execute("DELETE FROM investment_transactions WHERE id = ?", (transaction_id,))
        success = cursor.rowcount > 0

        # The price came from this trade, unless another one that day confirms it.
        cursor.execute("""
            DELETE FROM price_history
             WHERE holding_id = ? AND price_date = ? AND source = 'trade'
               AND NOT EXISTS (SELECT 1 FROM investment_transactions it
                                WHERE it.holding_id = price_history.holding_id
                                  AND it.transaction_date = price_history.price_date
                                  AND it.transaction_type IN ('buy', 'sell'))
        """, (trans['holding_id'], trans['transaction_date']))

        # Then the ledger rows it pointed at. A sale wrote two — the capital
        # returned and the gain — and both have to go.
        for column in ('linked_transaction_id', 'gain_transaction_id'):
            row_id = trans.get(column)
            if row_id:
                cursor.execute("DELETE FROM transactions WHERE id = ?", (row_id,))

        if success:
            self._resplit_sales(cursor, trans['holding_id'])
            self._sync_investment_account_balance(cursor, investment_account_id)
            logger.info(f"Deleted investment transaction {transaction_id}")
        return success

    def get_training_data(self, min_transactions: int = 100) -> List[Dict]:
        #"""Get transactions for ML training."""
        with self.db_connection(commit=False) as conn:
            cursor = conn.cursor()
            cursor.execute("""
                SELECT
                    t.description,
                    t.type_id,
                    t.subtype_id,
                    tt.category,
                    COUNT(*) as frequency
                FROM transactions t
                JOIN transaction_types tt ON t.type_id = tt.id
                WHERE t.description IS NOT NULL AND t.description != ''
                GROUP BY t.description, t.type_id, t.subtype_id
                HAVING frequency >= 1
                ORDER BY frequency DESC
                LIMIT ?
            """, (min_transactions * 10,))
            data = [dict(row) for row in cursor.fetchall()]
            return data
    # ==================== Machine Learning====================
    def get_transactions_for_prediction(self, months: int = 24, display_currency: str = None,
                                        confirmed_only: bool = False) -> List[Dict]:
        """Get transactions for prediction, with amounts converted to the display currency.

        All currencies are included and converted so the model trains on a single
        comparable currency rather than silently excluding non-display-currency transactions.

        Args:
            months: Number of months of history to retrieve (0 = all history).
            display_currency: Target currency for amount conversion. Falls back to the
                              user's display_currency preference.
            confirmed_only: Leave out pending transactions, which have not happened.
        """
        if not display_currency:
            display_currency = self.get_preference('display_currency', 'EUR')
        rates = self.get_rate_book()

        with self.db_connection(commit=False) as conn:
            cursor = conn.cursor()

            query = """
                SELECT
                    t.transaction_date as date,
                    t.amount,
                    t.description,
                    t.destinataire,
                    t.created_at,
                    t.type_id,
                    t.subtype_id,
                    tt.name as type_name,
                    tt.category,
                    ts.name as subtype_name,
                    COALESCE(t.owner_id, a.owner_id) as owner_id,
                    a.currency as account_currency
                FROM transactions t
                JOIN transaction_types tt ON t.type_id = tt.id
                LEFT JOIN transaction_subtypes ts ON t.subtype_id = ts.id
                JOIN accounts a ON t.account_id = a.id
                WHERE 1=1
            """

            params = []
            if months:
                query += " AND t.transaction_date >= date('now', ?)"
                params.append(f'-{months} months')
            if confirmed_only:
                query += " AND t.confirmed = 1"

            query += " ORDER BY t.transaction_date DESC"

            cursor.execute(query, params)
            rows = [dict(row) for row in cursor.fetchall()]

            # Each amount in the display currency, at the rate of its day
            for row in rows:
                acct_currency = row.pop('account_currency', 'EUR') or 'EUR'
                row['amount'] = rates.convert(row['amount'], acct_currency, display_currency, row['date'])

            return rows

    def get_category_suggestion_by_recipient(self, recipient: str) -> List[Dict[str, Any]]:
        """
        Return category/subcategory suggestions for a recipient based on past transactions.

        Looks up all past transactions whose destinataire matches the recipient
        (case-insensitive exact match), counts occurrences per (type_id, subtype_id)
        pair, and returns them sorted by frequency descending.

        # FUTURE: consider fuzzy/normalised matching here (strip trailing digits,
        # punctuation, common suffixes like store numbers) so that
        # "CARREFOUR MARKET 045" and "CARREFOUR MARKET 112" map to the same bucket.

        Args:
            recipient: The destinataire string from the transaction form.

        Returns:
            List of dicts with keys:
                type_id, type_name, subtype_id, subtype_name, count, percentage
            Sorted by count descending. Empty list if no history for this recipient.
        """
        if not recipient or not recipient.strip():
            return []

        with self.db_connection(commit=False) as conn:
            cursor = conn.cursor()

            cursor.execute("""
                SELECT
                    t.type_id,
                    tt.name  AS type_name,
                    t.subtype_id,
                    ts.name  AS subtype_name,
                    COUNT(*) AS cnt
                FROM transactions t
                JOIN transaction_types tt ON t.type_id = tt.id
                LEFT JOIN transaction_subtypes ts ON t.subtype_id = ts.id
                WHERE LOWER(t.destinataire) = LOWER(?)
                  AND t.type_id IS NOT NULL
                  AND t.id NOT IN (""" + _APP_WRITTEN_ROW_IDS + """)
                  AND COALESCE(t.subtype_id, 0) NOT IN (""" + _APP_OWNED_SUBTYPE_IDS + """)
                GROUP BY t.type_id, t.subtype_id
                ORDER BY cnt DESC
            """, (recipient.strip(),))

            rows = cursor.fetchall()

            if not rows:
                return []

            total = sum(r['cnt'] for r in rows)
            return [
                {
                    'type_id':      row['type_id'],
                    'type_name':    row['type_name'],
                    'subtype_id':   row['subtype_id'],
                    'subtype_name': row['subtype_name'],
                    'count':        row['cnt'],
                    'percentage':   round(row['cnt'] / total * 100, 1),
                }
                for row in rows
            ]
