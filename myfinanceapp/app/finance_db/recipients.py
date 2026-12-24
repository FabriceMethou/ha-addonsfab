"""FinanceDatabase methods: recipients."""
from typing import Optional, List, Dict, Any
import logging
from datetime import datetime
from utils import normalise_recipient
from finance_db.base import DatabaseIntegrityError, RecordInUseError
from finance_db.sql import _APP_MANAGED_TYPE_NAMES, _APP_OWNED_SUBTYPE_IDS, _APP_WRITTEN_ROW_IDS, _PAYEE_ROW

logger = logging.getLogger(__name__)


class RecipientsMixin:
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
        the database file without running init_database again: the catalogue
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
        writes itself, which the field has always offered. Those typed on a
        line of the last 90 days come first, the latest on top; the rest
        follows by name.
        """
        with self.db_connection(commit=True) as conn:
            cursor = conn.cursor()
            self._sync_recipients(cursor)
            rows = cursor.execute(f"""
                WITH names AS (
                    SELECT name FROM recipients
                    UNION
                    SELECT TRIM(t.destinataire)
                      FROM transactions t
                     WHERE NOT {_PAYEE_ROW}
                       AND TRIM(COALESCE(t.destinataire, '')) != ''
                       AND LOWER(TRIM(t.destinataire)) NOT IN (SELECT LOWER(name) FROM recipients)
                ), recent AS (
                    SELECT LOWER(TRIM(t.destinataire)) AS name,
                           MAX(t.transaction_date) AS day, MAX(t.id) AS id
                      FROM transactions t
                     WHERE {_PAYEE_ROW}
                       AND t.transaction_date >= date('now', '-90 days')
                     GROUP BY 1
                )
                SELECT n.name FROM names n
                  LEFT JOIN recent r ON r.name = LOWER(n.name)
                 ORDER BY r.day IS NULL, r.day DESC, r.id DESC, n.name COLLATE NOCASE
                 LIMIT ?
            """, (limit,)).fetchall()
        return [row[0] for row in rows]

    def last_account_for_recipient(self, name: str) -> Optional[int]:
        """The account of the latest line typed for this recipient, if any."""
        with self.db_connection(commit=False) as conn:
            row = conn.execute(f"""
                SELECT t.account_id FROM transactions t
                 WHERE {_PAYEE_ROW} AND LOWER(TRIM(t.destinataire)) = LOWER(TRIM(?))
                 ORDER BY t.transaction_date DESC, t.id DESC LIMIT 1
            """, (name,)).fetchone()
        return row[0] if row else None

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
