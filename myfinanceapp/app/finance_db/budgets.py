"""FinanceDatabase methods: budgets."""
from typing import Optional, List, Dict, Any, Tuple
import logging
from finance_db.base import dump_alert_levels, parse_alert_levels

logger = logging.getLogger(__name__)


class BudgetsMixin:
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
