"""FinanceDatabase methods: reports."""
from typing import List, Dict, Any
from finance_db.base import RateBook, parse_alert_levels
from finance_db.sql import _LOAN_PAYMENT_ROW_IDS, _APP_OWNED_SUBTYPE_IDS, _APP_WRITTEN_ROW_IDS, _BOND_COST_PRICE, _LAST_BUY_PRICE


class ReportsMixin:
    # ==================== REPORTING ====================

    def get_monthly_summary(self, year: int, month: int) -> Dict[str, Any]:
        """Get monthly summary report with all amounts converted to the user's display currency."""
        from datetime import date
        import calendar

        display_currency = self.get_preference('display_currency', 'EUR')
        rates = self.get_rate_book()

        start_date = date(year, month, 1)
        last_day = calendar.monthrange(year, month)[1]
        end_date = date(year, month, last_day)

        transactions = self.get_transactions({
            'start_date': start_date.isoformat(),
            'end_date': end_date.isoformat()
        })

        def convert(t, raw_amount):
            return rates.convert(raw_amount, t.get('account_currency', 'EUR'), display_currency,
                                 t['transaction_date'])

        # By category, signed, as every income/expense total in the app (see
        # utils.income_and_expense): a refund lowers its expense category in the
        # month it arrives, a negative income row lowers income.
        def is_money_in(t):
            return t['category'] == 'income'

        def is_money_out(t):
            return t['category'] == 'expense'

        income = sum(convert(t, t['amount']) for t in transactions if is_money_in(t))
        expenses = sum(convert(t, -t['amount']) for t in transactions if is_money_out(t))

        income_by_cat = {}
        expense_by_cat = {}
        expense_by_cat_detailed = {}

        for t in transactions:
            if is_money_in(t):
                amt = convert(t, t['amount'])
                income_by_cat[t['type_name']] = income_by_cat.get(t['type_name'], 0) + amt
            elif is_money_out(t):
                amt = convert(t, -t['amount'])
                expense_by_cat[t['type_name']] = expense_by_cat.get(t['type_name'], 0) + amt

                type_name = t['type_name']
                subtype_name = t.get('subtype_name', 'Other')
                if type_name not in expense_by_cat_detailed:
                    expense_by_cat_detailed[type_name] = {'total': 0, 'subcategories': {}}
                expense_by_cat_detailed[type_name]['total'] += amt
                expense_by_cat_detailed[type_name]['subcategories'][subtype_name] = \
                    expense_by_cat_detailed[type_name]['subcategories'].get(subtype_name, 0) + amt

        return {
            'year': year,
            'month': month,
            'total_income': income,
            'total_expenses': expenses,
            'net': income - expenses,
            'income_by_category': income_by_cat,
            'expense_by_category': expense_by_cat,
            'expense_by_category_detailed': expense_by_cat_detailed,
            'transaction_count': len(transactions),
            'display_currency': display_currency
        }

    def get_budget_vs_actual(self, year: int, month: int) -> Dict[str, Any]:
        """Compare budgets vs actual spending for a month.

        Handles multi-currency transactions by converting them to each budget's
        currency before comparison. This ensures accurate budget tracking even
        when spending from accounts with different currencies.

        Returns:
            Dict with:
                - categories: List of budget vs actual comparisons
                - display_currency: The user's preferred display currency
        """
        import calendar
        from datetime import date, timedelta

        start_date = date(year, month, 1)
        last_day = calendar.monthrange(year, month)[1]
        end_date = date(year, month, last_day)

        # Get user's display currency for UI formatting
        display_currency = self.get_preference('display_currency', 'EUR')

        # Get active budgets and filter by date range
        all_budgets = self.get_budgets()
        budgets = []
        for b in all_budgets:
            # Include budget if any part of the requested month falls within its date range
            b_start = b.get('start_date')
            b_end = b.get('end_date')
            end_date_str = end_date.isoformat()
            # Skip if the entire month ends before the budget starts
            if b_start and end_date_str < b_start:
                continue  # Budget hasn't started yet this month
            # Skip if the month starts after the budget ends
            if b_end and start_date.isoformat() > b_end:
                continue  # Budget has already ended before this month
            budgets.append(b)

        # Aggregate expense spending per (type_id, owner_id) in a single query.
        # - The month runs up to the 1st of the next one, exclusive: "< last
        #   day" left the last day of every month out of every budget.
        # - Amounts are signed: a refund reduces spending (ABS counted it).
        # - The owner is the transaction's own when set, as everywhere else.
        # A yearly budget counts everything since 1 January, against its whole
        # amount, so the query starts there; monthly ones only take the month.
        next_month_start = (end_date + timedelta(days=1)).isoformat()
        year_start = date(year, 1, 1)
        month_start_text = start_date.isoformat()
        with self.db_connection(commit=False) as conn:
            cursor = conn.cursor()
            cursor.execute("""
                SELECT t.type_id, COALESCE(t.owner_id, a.owner_id) AS owner_id,
                       a.currency as account_currency, t.transaction_date, t.occasion,
                       SUM(-t.amount) as total
                FROM transactions t
                JOIN transaction_types tt ON t.type_id = tt.id
                JOIN accounts a ON t.account_id = a.id
                WHERE tt.category = 'expense'
                  AND t.transaction_date >= ?
                  AND t.transaction_date < ?
                GROUP BY t.type_id, COALESCE(t.owner_id, a.owner_id), a.currency,
                         t.transaction_date, t.occasion
            """, (year_start.isoformat(), next_month_start))
            rows = cursor.fetchall()

            # A budget on the "Debt" category also counts every loan payment,
            # both its rows (2.41.0): a payment files its interest under Debt
            # Interest and the part that pays the loan back under Debt
            # Principal, neither of which a "Debt" budget saw, so an
            # interest-free loan never showed in it at all. Rows still filed
            # under Debt itself are already counted above.
            debt_type = cursor.execute(
                "SELECT id FROM transaction_types WHERE name = 'Debt' AND category = 'expense'"
            ).fetchone()
            if debt_type:
                rows = list(rows) + cursor.execute(f"""
                    SELECT ? AS type_id, COALESCE(t.owner_id, a.owner_id) AS owner_id,
                           a.currency AS account_currency, t.transaction_date, t.occasion,
                           SUM(-t.amount) AS total
                    FROM transactions t
                    JOIN accounts a ON t.account_id = a.id
                    WHERE t.id IN ({_LOAN_PAYMENT_ROW_IDS})
                      AND t.type_id != ?
                      AND t.transaction_date >= ?
                      AND t.transaction_date < ?
                    GROUP BY COALESCE(t.owner_id, a.owner_id), a.currency, t.transaction_date,
                             t.occasion
                """, (debt_type['id'], debt_type['id'], year_start.isoformat(),
                      next_month_start)).fetchall()

            # Rates read once: spending converts at the rate of its day, the
            # budget amounts at today's.
            rates = self.get_rate_book()

            # Group budgets by (type_id, owner_id) for currency lookup
            budget_currency_map = {(b['type_id'], b.get('owner_id')): b.get('currency', 'EUR') for b in budgets}

            # Build actual spending maps with currency conversion
            # (type_id, owner_id) -> amount in that budget's currency
            actual_by_type_and_owner = {}  # owner-scoped budgets
            actual_by_type_all = {}        # unscoped budgets (all owners)
            # The same, since 1 January, for yearly budgets
            year_by_type_and_owner = {}
            year_by_type_all = {}
            # The part of each of these spent on an occasion (holiday, friends
            # & family): (bucket, key, occasion) -> amount; still counted above.
            on_occasion = {}

            for row in rows:
                type_id = row['type_id']
                owner_id = row['owner_id']
                account_currency = row['account_currency'] or 'EUR'
                amount = row['total']

                # Convert to budget currency for owner-scoped bucket
                budget_currency_owner = budget_currency_map.get((type_id, owner_id), display_currency)
                converted_owner = rates.convert(amount, account_currency, budget_currency_owner,
                                                row['transaction_date'])
                key = (type_id, owner_id)
                year_by_type_and_owner[key] = year_by_type_and_owner.get(key, 0) + converted_owner
                in_month = row['transaction_date'] >= month_start_text
                if in_month:
                    actual_by_type_and_owner[key] = actual_by_type_and_owner.get(key, 0) + converted_owner

                # Convert to budget currency for all-owners bucket
                budget_currency_all = budget_currency_map.get((type_id, None), display_currency)
                converted_all = rates.convert(amount, account_currency, budget_currency_all,
                                              row['transaction_date'])
                year_by_type_all[type_id] = year_by_type_all.get(type_id, 0) + converted_all
                if in_month:
                    actual_by_type_all[type_id] = actual_by_type_all.get(type_id, 0) + converted_all
                occasion = row['occasion']
                if occasion:
                    for bucket, k, value in (('year', key, converted_owner),
                                             ('year', type_id, converted_all),
                                             ('month', key, converted_owner if in_month else 0),
                                             ('month', type_id, converted_all if in_month else 0)):
                        on_occasion[bucket, k, occasion] = on_occasion.get((bucket, k, occasion), 0) + value

            # Compare budgets vs actual
            results = []
            for budget in budgets:
                budget_currency = budget.get('currency', 'EUR')
                budget_owner_id = budget.get('owner_id')

                # A yearly budget is its whole amount against the year so far,
                # not a twelfth of it against the month.
                yearly = budget.get('period') == 'yearly'
                budget_amount = budget['amount']
                by_owner = year_by_type_and_owner if yearly else actual_by_type_and_owner
                by_type = year_by_type_all if yearly else actual_by_type_all

                if budget_owner_id:
                    actual = by_owner.get((budget['type_id'], budget_owner_id), 0)
                else:
                    actual = by_type.get(budget['type_id'], 0)
                # Refunds larger than the month's spending leave nothing spent.
                actual = max(0.0, actual)
                scope = (budget['type_id'], budget_owner_id) if budget_owner_id else budget['type_id']
                bucket = 'year' if yearly else 'month'
                by_occasion = {occ: round(rates.convert(amount, budget_currency, display_currency), 2)
                               for (b, k, occ), amount in on_occasion.items()
                               if b == bucket and k == scope and round(amount, 2) > 0}

                difference = budget_amount - actual
                percentage = (actual / budget_amount * 100) if budget_amount > 0 else 0

                # Convert to display currency for UI if different
                budget_display = budget_amount
                actual_display = actual
                difference_display = difference
                if budget_currency != display_currency:
                    budget_display = rates.convert(budget_amount, budget_currency, display_currency)
                    actual_display = rates.convert(actual, budget_currency, display_currency)
                    difference_display = rates.convert(difference, budget_currency, display_currency)

                results.append({
                    'budget_id': budget['id'],
                    'type_id': budget['type_id'],
                    'type_name': budget['type_name'],
                    'icon': budget['icon'],
                    'color': budget['color'],
                    'owner_id': budget_owner_id,
                    'owner_name': budget.get('owner_name'),
                    'period': 'yearly' if yearly else 'monthly',
                    # What the spending covers: "2026-11" for a monthly
                    # budget, "2026" (January to this month) for a yearly one.
                    'period_key': str(year) if yearly else f"{year}-{month:02d}",
                    'alert_levels': parse_alert_levels(budget.get('alert_levels')),
                    'budget': round(budget_display, 2),
                    'actual': round(actual_display, 2),
                    'difference': round(difference_display, 2),
                    'percentage': round(percentage, 1),
                    'status': 'over' if difference < 0 else 'under' if difference > 0 else 'exact',
                    'budget_currency': budget_currency,
                    'budget_original': round(budget_amount, 2),
                    'actual_original': round(actual, 2),
                    # Of `actual`, what went on each occasion, in the display currency.
                    'by_occasion': by_occasion,
                })

            return {
                'categories': results,
                'display_currency': display_currency
            }

    def get_net_worth(self, as_of_date: str = None) -> Dict[str, Any]:
        """Calculate net worth as of a specific date, converted to dashboard currency."""
        from datetime import datetime

        if as_of_date is None:
            as_of_date = datetime.now().date().isoformat()

        # Get dashboard currency preference
        # display_currency, like every other figure in the app. This used to read
        # a separate 'display_currency' that defaulted to DKK, was used here and
        # nowhere else, and was absent from the settings whitelist — so net worth
        # was reported in a currency the user could neither see nor change.
        display_currency = self.get_preference('display_currency', 'EUR')

        # Get all accounts
        accounts = self.get_accounts()
        rates = self.get_exchange_rates_map()

        # Convert each account balance to dashboard currency
        accounts_converted = []
        total_assets = 0
        for a in accounts:
            original_balance = a['balance']
            converted_balance = self.convert_with_rates(original_balance, a['currency'], display_currency, rates)
            total_assets += converted_balance
            accounts_converted.append({
                'name': a['name'],
                'balance': converted_balance,
                'original_balance': original_balance,
                'currency': display_currency,
                'original_currency': a['currency']
            })

        # Get all active debts and convert to dashboard currency
        debts = self.get_debts()
        debts_converted = []
        total_debts = 0
        for d in debts:
            original_balance = d['current_balance']
            debt_currency = d.get('currency', 'EUR')
            converted_balance = self.convert_with_rates(original_balance, debt_currency, display_currency, rates)
            total_debts += converted_balance
            debts_converted.append({
                'name': d['name'],
                'balance': converted_balance,
                'original_balance': original_balance,
                'currency': display_currency,
                'original_currency': debt_currency
            })

        # Net worth
        net_worth = total_assets - total_debts

        return {
            'as_of_date': as_of_date,
            'total_assets': total_assets,
            'total_debts': total_debts,
            'net_worth': net_worth,
            'currency': display_currency,
            'accounts': accounts_converted,
            'debts': debts_converted
        }

    def get_net_worth_trend(self, start_date: str = None, end_date: str = None, frequency: str = 'monthly', owner_id: int = None) -> Dict[str, Any]:
        """Calculate net worth trend over time.

        Args:
            start_date: Start date (ISO format). If None, uses earliest transaction date
            end_date: End date (ISO format). If None, uses today
            frequency: 'monthly' or 'yearly'
            owner_id: Optional owner ID to filter by

        Returns:
            Dictionary with dates and net worth values
        """
        from datetime import datetime, date, timedelta
        from dateutil.relativedelta import relativedelta

        display_currency = self.get_preference('display_currency', 'EUR')

        # Determine date range
        if end_date is None:
            end_date = date.today().isoformat()

        if start_date is None:
            # Find earliest transaction or account opening date
            with self.db_connection(commit=False) as conn:
                cursor = conn.cursor()
                cursor.execute("SELECT MIN(transaction_date) FROM transactions")
                earliest_txn = cursor.fetchone()[0]
                cursor.execute("SELECT MIN(opening_date) FROM accounts")
                earliest_acc = cursor.fetchone()[0]

            if earliest_txn and earliest_acc:
                start_date = min(earliest_txn, earliest_acc)
            elif earliest_txn:
                start_date = earliest_txn
            elif earliest_acc:
                start_date = earliest_acc
            else:
                # No data, use one year ago
                start_date = (date.today() - relativedelta(years=1)).isoformat()

        # Build list of dates to calculate net worth for
        calculation_dates = []
        current = datetime.fromisoformat(start_date).date()
        end = datetime.fromisoformat(end_date).date()

        if frequency == 'monthly':
            # First day of each month
            while current <= end:
                calculation_dates.append(current.replace(day=1).isoformat())
                current = current + relativedelta(months=1)
        else:  # yearly
            # First day of each year
            while current <= end:
                calculation_dates.append(current.replace(month=1, day=1).isoformat())
                current = current + relativedelta(years=1)

        # Add end date if not already included
        if end.isoformat() not in calculation_dates:
            calculation_dates.append(end.isoformat())

        # Calculate net worth at each date
        trend_data = []
        accounts = self.get_accounts(owner_id=owner_id)
        debts = self.debts_of_owner(owner_id, include_inactive=True)
        rates = self.get_rate_book()
        with self.db_connection(commit=False) as conn:
            cursor = conn.cursor()
            for calc_date in calculation_dates:
                trend_data.append({
                    'date': calc_date,
                    **self._net_worth_on(cursor, calc_date, accounts, debts, display_currency, rates),
                })

        return {
            'start_date': start_date,
            'end_date': end_date,
            'frequency': frequency,
            'currency': display_currency,
            'data': trend_data
        }

    def get_net_worth_at(self, as_of: str, owner_id: int = None) -> Dict[str, Any]:
        """Net worth at the end of the day `as_of` (ISO date), rebuilt from the
        ledger the same way as each point of get_net_worth_trend."""
        display_currency = self.get_preference('display_currency', 'EUR')
        accounts = self.get_accounts(owner_id=owner_id)
        debts = self.debts_of_owner(owner_id, include_inactive=True)
        rates = self.get_rate_book()
        with self.db_connection(commit=False) as conn:
            return self._net_worth_on(conn.cursor(), as_of, accounts, debts, display_currency, rates)

    def debts_of_owner(self, owner_id: int = None, include_inactive: bool = False) -> List[Dict]:
        """Debts of one owner, or all of them. A debt has no owner of its own:
        it belongs to whoever owns the account that pays it."""
        debts = self.get_debts(include_inactive=include_inactive)
        if owner_id:
            debts = [d for d in debts if d.get('owner_id') == owner_id]
        return debts

    def _net_worth_on(self, cursor, calc_date: str, accounts, debts, display_currency: str,
                      rates: 'RateBook') -> Dict[str, float]:
        """Assets (cash and investments), debts and net worth at the end of `calc_date`,
        in the display currency at that date's rates: what it was worth then.

        `rates` from get_rate_book, read once by the caller for every date."""
        total_cash = 0
        total_investments = 0

        # Calculate balance for each account at this date
        for account in accounts:
            opening_date = account.get('opening_date')
            opening_balance = account.get('opening_balance', 0) or 0

            # If account was opened after calc_date, skip it
            if opening_date and opening_date > calc_date:
                continue

            # An investment account carries no transactions of its own —
            # its worth is the portfolio. Replaying the ledger would show
            # it as empty, which is why the trend disagreed with current
            # net worth by exactly the value of the holdings.
            #
            # Quantity is reconstructed from the trades up to this date, and the
            # price is the latest known on that date.
            if account.get('account_type') == 'investment':
                cursor.execute(f"""
                    SELECT COALESCE(SUM(
                               CASE WHEN it.transaction_type = 'buy'  THEN it.shares
                                    WHEN it.transaction_type = 'sell' THEN -it.shares
                                    ELSE 0 END), 0) AS quantity,
                           -- Same fallback as _sync_investment_account_balance:
                           -- an unquoted holding is worth its latest purchase
                           -- price on that date, not zero.
                           -- Life insurance and similar have no market price, and
                           -- treating them as worthless made the trend disagree
                           -- with current net worth by tens of thousands.
                           -- Today is worth today's quote, even with a trade since it.
                           CASE WHEN h.current_price > 0 AND ? >= DATE('now', 'localtime')
                                THEN h.current_price
                                WHEN h.current_price > 0 AND EXISTS (
                                    SELECT 1 FROM price_history ph
                                     WHERE ph.holding_id = h.id AND ph.price_date <= ?)
                                THEN (SELECT ph.price FROM price_history ph
                                       WHERE ph.holding_id = h.id AND ph.price_date <= ?
                                       ORDER BY ph.price_date DESC LIMIT 1)
                                WHEN s.investment_type = 'bond'
                                THEN COALESCE({_BOND_COST_PRICE.format(t="it")},
                                              NULLIF(h.current_price, 0),
                                              h.average_cost, 0)
                                ELSE COALESCE({_LAST_BUY_PRICE.format(on="?")},
                                              NULLIF(h.current_price, 0),
                                              h.average_cost, 0)
                           END AS price,
                           COALESCE(h.currency, s.currency) AS currency,
                           h.id, h.statement_value, h.statement_date
                      FROM investment_holdings h
                      JOIN securities s ON h.security_id = s.id
                      LEFT JOIN investment_transactions it
                             ON it.holding_id = h.id AND it.transaction_date <= ?
                     WHERE h.account_id = ?
                     GROUP BY h.id
                """, (calc_date, calc_date, calc_date, calc_date, calc_date, account['id']))
                holdings = cursor.fetchall()
                for holding in holdings:
                    held = self._holding_statement_value(cursor, holding, calc_date)
                    if held is None:
                        held = (holding['quantity'] or 0) * (holding['price'] or 0)
                    if held:
                        total_investments += rates.convert(
                            held, holding['currency'], display_currency, calc_date)
                # One with no holdings, such as a gold account fed by transfers,
                # is worth its ledger like any other account.
                if holdings:
                    continue
                # Or, once its provider has said what it is worth, that value
                # plus the payments since.
                stated = self._account_statement_value(cursor, account, calc_date)
                if stated is not None:
                    total_investments += rates.convert(
                        stated, account['currency'], display_currency, calc_date)
                    continue

            # Start with opening balance
            balance = opening_balance

            # Add all confirmed transactions up to this date. Summed by SQLite:
            # fetching every row for every date grew with the whole history.
            if opening_date:
                # If we have an opening date, only count transactions after it
                cursor.execute("""
                    SELECT COALESCE(SUM(amount), 0)
                    FROM transactions
                    WHERE account_id = ?
                      AND transaction_date <= ?
                      AND transaction_date >= ?
                      AND confirmed = 1
                """, (account['id'], calc_date, opening_date))
            else:
                # No opening date: count all transactions up to calc_date
                cursor.execute("""
                    SELECT COALESCE(SUM(amount), 0)
                    FROM transactions
                    WHERE account_id = ?
                      AND transaction_date <= ?
                      AND confirmed = 1
                """, (account['id'], calc_date))
            balance += cursor.fetchone()[0]

            # Convert to display currency
            converted_balance = rates.convert(balance, account['currency'], display_currency, calc_date)
            if account.get('account_type') == 'investment':
                total_investments += converted_balance
            else:
                total_cash += converted_balance

        # Debt balances at this snapshot date: what is owed now, plus whatever
        # has been repaid since. Working forward from the original amount was
        # wrong for a loan entered part-way through its life, which showed the
        # whole original amount as owed until its first recorded payment.
        total_debts = 0
        for debt in debts:
            # A paid-off loan stays in history. One deleted with money still on
            # it was a mistake or is no longer owed, so it leaves history too.
            if not debt.get('is_active') and (debt.get('current_balance') or 0) > 0.005:
                continue
            # You owe the money from the day you borrow it. No contract date
            # is stored, so take the earliest sign the loan existed: when it
            # was entered, its first instalment date, or a recorded payment.
            # The entry date alone showed no debt at all for the months before
            # a loan was typed in (2.75.1).
            first_paid = cursor.execute(
                "SELECT MIN(payment_date) FROM debt_payments WHERE debt_id = ?",
                (debt['id'],)).fetchone()[0]
            known = [day[:10] for day in
                     (debt.get('created_at'), debt.get('start_date'), first_paid) if day]
            if known and min(known) > calc_date:
                continue
            cursor.execute("""
                SELECT COALESCE(SUM(principal_paid + extra_payment), 0)
                FROM debt_payments
                WHERE debt_id = ? AND payment_date > ?
            """, (debt['id'], calc_date))
            repaid_since = cursor.fetchone()[0] or 0
            debt_balance = max(0, (debt.get('current_balance') or 0) + repaid_since)
            if debt_balance > 0:
                debt_currency = debt.get('currency', 'EUR')
                converted_debt = rates.convert(debt_balance, debt_currency, display_currency, calc_date)
                total_debts += converted_debt

        total_assets = total_cash + total_investments
        return {
            'assets': total_assets,
            'cash': total_cash,
            'investments': total_investments,
            'debts': total_debts,
            'net_worth': total_assets - total_debts,
        }

    # ==================== Machine Learning====================
    def get_transactions_for_prediction(self, months: int = 24, display_currency: str = None,
                                        confirmed_only: bool = False) -> List[Dict]:
        """Get transactions for prediction, with amounts converted to the display currency.

        All currencies are included and converted so the model trains on a single
        comparable currency rather than silently excluding non-display-currency transactions.

        Args:
            months: Number of months of history to retrieve (0 = all history).
            display_currency: Target currency for amount conversion. Falls back to the
                              user's display_currency preference.
            confirmed_only: Leave out pending transactions, which have not happened.
        """
        if not display_currency:
            display_currency = self.get_preference('display_currency', 'EUR')
        rates = self.get_rate_book()

        with self.db_connection(commit=False) as conn:
            cursor = conn.cursor()

            query = """
                SELECT
                    t.transaction_date as date,
                    t.amount,
                    t.description,
                    t.destinataire,
                    t.created_at,
                    t.type_id,
                    t.subtype_id,
                    tt.name as type_name,
                    tt.category,
                    ts.name as subtype_name,
                    COALESCE(t.owner_id, a.owner_id) as owner_id,
                    a.currency as account_currency
                FROM transactions t
                JOIN transaction_types tt ON t.type_id = tt.id
                LEFT JOIN transaction_subtypes ts ON t.subtype_id = ts.id
                JOIN accounts a ON t.account_id = a.id
                WHERE 1=1
            """

            params = []
            if months:
                query += " AND t.transaction_date >= date('now', ?)"
                params.append(f'-{months} months')
            if confirmed_only:
                query += " AND t.confirmed = 1"

            query += " ORDER BY t.transaction_date DESC"

            cursor.execute(query, params)
            rows = [dict(row) for row in cursor.fetchall()]

            # Each amount in the display currency, at the rate of its day
            for row in rows:
                acct_currency = row.pop('account_currency', 'EUR') or 'EUR'
                row['amount'] = rates.convert(row['amount'], acct_currency, display_currency, row['date'])

            return rows

    def get_category_suggestion_by_recipient(self, recipient: str) -> List[Dict[str, Any]]:
        """
        Return category/subcategory suggestions for a recipient based on past transactions.

        Looks up all past transactions whose destinataire matches the recipient
        (case-insensitive exact match), counts occurrences per (type_id, subtype_id)
        pair, and returns them sorted by frequency descending.

        # FUTURE: consider fuzzy/normalised matching here (strip trailing digits,
        # punctuation, common suffixes like store numbers) so that
        # "CARREFOUR MARKET 045" and "CARREFOUR MARKET 112" map to the same bucket.

        Args:
            recipient: The destinataire string from the transaction form.

        Returns:
            List of dicts with keys:
                type_id, type_name, subtype_id, subtype_name, count, percentage
            Sorted by count descending. Empty list if no history for this recipient.
        """
        if not recipient or not recipient.strip():
            return []

        with self.db_connection(commit=False) as conn:
            cursor = conn.cursor()

            cursor.execute("""
                SELECT
                    t.type_id,
                    tt.name  AS type_name,
                    t.subtype_id,
                    ts.name  AS subtype_name,
                    COUNT(*) AS cnt
                FROM transactions t
                JOIN transaction_types tt ON t.type_id = tt.id
                LEFT JOIN transaction_subtypes ts ON t.subtype_id = ts.id
                WHERE LOWER(t.destinataire) = LOWER(?)
                  AND t.type_id IS NOT NULL
                  AND t.id NOT IN (""" + _APP_WRITTEN_ROW_IDS + """)
                  AND COALESCE(t.subtype_id, 0) NOT IN (""" + _APP_OWNED_SUBTYPE_IDS + """)
                GROUP BY t.type_id, t.subtype_id
                ORDER BY cnt DESC
            """, (recipient.strip(),))

            rows = cursor.fetchall()

            if not rows:
                return []

            total = sum(r['cnt'] for r in rows)
            return [
                {
                    'type_id':      row['type_id'],
                    'type_name':    row['type_name'],
                    'subtype_id':   row['subtype_id'],
                    'subtype_name': row['subtype_name'],
                    'count':        row['cnt'],
                    'percentage':   round(row['cnt'] / total * 100, 1),
                }
                for row in rows
            ]
