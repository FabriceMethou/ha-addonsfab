"""FinanceDatabase methods: work profiles."""
from typing import Optional, List, Dict, Any
import logging

logger = logging.getLogger(__name__)


class WorkProfilesMixin:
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
