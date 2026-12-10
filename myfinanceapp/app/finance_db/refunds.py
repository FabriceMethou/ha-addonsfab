"""FinanceDatabase methods: refunds."""
from typing import Optional, List, Dict, Any, Tuple
from finance_db.base import RateBook
import logging
from finance_db.sql import _PAYEE_ROW

logger = logging.getLogger(__name__)


class RefundsMixin:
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
            return self.add_transaction_in(conn, {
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
                ids.append(self.add_transaction_in(conn, {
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
            return self.add_transaction_in(conn, {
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
            return self.delete_transaction_in(conn, transaction_id)

    def delete_transaction_in(self, conn, transaction_id: int) -> bool:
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
