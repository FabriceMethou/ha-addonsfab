"""Errors, SimpleCRUD, RateBook and the alert-level helpers."""
from typing import Optional, List, Dict, Any, Tuple
import logging
import json
from bisect import bisect_right

logger = logging.getLogger(__name__)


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
