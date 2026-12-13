"""FinanceDatabase methods: settings."""
from typing import Optional, List, Dict, Any, Tuple
import logging
from datetime import datetime
import json
from finance_db.base import DatabaseError, RateBook

logger = logging.getLogger(__name__)


class SettingsMixin:
    # ==================== MODE PREFERENCES ====================
    def get_not_bills(self) -> set:
        """(recipient, category) hidden from "Bills coming up" (2.75.0)."""
        try:
            return {(payee, category) for payee, category
                    in json.loads(self.get_preference('not_bills') or '[]')}
        except (ValueError, TypeError):
            logger.warning("Unreadable 'not_bills' preference, ignored")
            return set()

    def set_not_bill(self, payee: str, category: str, hidden: bool):
        keys = self.get_not_bills()
        (keys.add if hidden else keys.discard)((payee, category))
        self.set_preference('not_bills', json.dumps(sorted(keys)))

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
