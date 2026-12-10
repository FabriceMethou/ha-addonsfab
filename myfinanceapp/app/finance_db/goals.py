"""FinanceDatabase methods: goals."""
from typing import Optional, List, Dict, Any, Tuple
import logging
from datetime import datetime

logger = logging.getLogger(__name__)


class GoalsMixin:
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
