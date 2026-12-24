"""
Finance Tracker - Database Layer
Handles all database operations using SQLite
"""
import logging
import sqlite3
from contextlib import contextmanager
from pathlib import Path
from typing import Dict, Any

import paths
# Every name other files import from `database` stays importable from here.
from finance_db.base import (DatabaseError, DatabaseConnectionError, DatabaseIntegrityError,  # noqa: F401
                             RecordInUseError, SimpleCRUD, RateBook, parse_alert_levels,
                             dump_alert_levels)
from finance_db.sql import SCHEMA_VERSION, FLOW_CLAUSES, REFUNDS_MISSING_OWNER, _APP_MANAGED_TYPE_NAMES  # noqa: F401
from finance_db.schema import SchemaMixin
from finance_db.settings import SettingsMixin
from finance_db.accounts import AccountsMixin
from finance_db.work_profiles import WorkProfilesMixin
from finance_db.categories import CategoriesMixin
from finance_db.recipients import RecipientsMixin
from finance_db.transactions import TransactionsMixin
from finance_db.refunds import RefundsMixin
from finance_db.goals import GoalsMixin
from finance_db.debts import DebtsMixin
from finance_db.budgets import BudgetsMixin
from finance_db.reports import ReportsMixin
from finance_db.investments import InvestmentsMixin
from utils import fold

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)


class FinanceDatabase(SchemaMixin, SettingsMixin, AccountsMixin, WorkProfilesMixin,
                      CategoriesMixin, RecipientsMixin, TransactionsMixin, RefundsMixin,
                      GoalsMixin, DebtsMixin, BudgetsMixin, ReportsMixin, InvestmentsMixin):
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
        self.init_database()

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
        # SQLite's own LOWER leaves É as it is.
        conn.create_function("FOLD", 1, fold, deterministic=True)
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
