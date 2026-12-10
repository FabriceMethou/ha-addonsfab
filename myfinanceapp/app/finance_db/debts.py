"""FinanceDatabase methods: debts."""
from typing import Optional, List, Dict, Any, Tuple
import logging

logger = logging.getLogger(__name__)


class DebtsMixin:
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
            rows[part] = self.add_transaction_in(conn, {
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
            self.delete_transaction_in(conn, row_id)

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
        if set(changes) == {'notes'}:
            # A note alone moves no money: no need to record the payment again.
            with self.db_connection(commit=True) as conn:
                found = conn.execute("UPDATE debt_payments SET notes = ? WHERE id = ?",
                                     (changes['notes'], payment_id)).rowcount
            return {'payment_id': payment_id} if found else None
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
