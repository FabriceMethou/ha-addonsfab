"""FinanceDatabase methods: categories."""
from typing import Optional, List, Dict, Any
from finance_db.sql import _APP_MANAGED_TYPE_NAMES, _APP_OWNED_SUBTYPE_IDS


class CategoriesMixin:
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
