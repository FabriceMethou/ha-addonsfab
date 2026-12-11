"""FinanceDatabase methods: investments."""
from typing import List, Dict, Any, Tuple
import logging
from datetime import datetime
from finance_db.sql import _LATEST_BUY_DATE, _LATEST_BUY_PRICE

logger = logging.getLogger(__name__)


class InvestmentsMixin:
    # ==================== INVESTMENTS ====================


    # Securities (master list of investment instruments)
    def get_securities(self, search: str = None, limit: int = None) -> List[Dict[str, Any]]:
        """Get securities from master list, optionally filtered by search term."""
        with self.db_connection(commit=False) as conn:
            cursor = conn.cursor()
        
            query = "SELECT * FROM securities"
            params = []
        
            if search:
                query += " WHERE symbol LIKE ? OR name LIKE ? OR isin LIKE ?"
                params = [f"%{search}%", f"%{search}%", f"%{search}%"]
        
            query += " ORDER BY symbol"
        
            if limit:
                query += " LIMIT ?"
                params.append(limit)
        
            cursor.execute(query, params)
            securities = cursor.fetchall()

            return [dict(s) for s in securities]

    def get_security(self, security_id: int) -> Dict[str, Any]:
        """Get a single security by ID."""
        with self.db_connection(commit=False) as conn:
            cursor = conn.cursor()
        
            cursor.execute("SELECT * FROM securities WHERE id = ?", (security_id,))
            security = cursor.fetchone()
        
            return security

    def add_security(self, security_data: Dict[str, Any]) -> int:
        """Add a new security to the master list."""
        with self.db_connection(commit=True) as conn:
            cursor = conn.cursor()
        
            required_fields = ['symbol', 'name', 'investment_type', 'currency']
            for field in required_fields:
                if field not in security_data:
                    raise ValueError(f"Missing required field: {field}")
        
            cursor.execute("""
                INSERT INTO securities 
                (symbol, name, investment_type, isin, exchange, currency, sector, country, notes)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """, (
                security_data['symbol'].upper(),
                security_data['name'],
                security_data['investment_type'],
                security_data.get('isin'),
                security_data.get('exchange'),
                security_data['currency'],
                security_data.get('sector'),
                security_data.get('country'),
                security_data.get('notes', '')
            ))
        
            security_id = cursor.lastrowid
        
            logger.info(f"Added security: {security_data['symbol']} - {security_data['name']}")
            return security_id

    def update_security(self, security_id: int, update_data: Dict[str, Any]) -> bool:
        """Update security information.

        NOTE: This method appears to be duplicated in the codebase - consider removing duplicate.
        """
        # Whitelist allowed columns to prevent SQL injection
        ALLOWED_COLUMNS = {
            'symbol', 'name', 'isin', 'investment_type', 'currency',
            'current_price', 'notes', 'is_active'
        }
        update_data = {k: v for k, v in update_data.items() if k in ALLOWED_COLUMNS}
        if not update_data:
            return False

        with self.db_connection(commit=True) as conn:
            cursor = conn.cursor()

            set_clause = ", ".join([f"{key} = ?" for key in update_data.keys()])
            values = list(update_data.values()) + [security_id]

            cursor.execute(f"UPDATE securities SET {set_clause}, updated_at = CURRENT_TIMESTAMP WHERE id = ?", values)

            success = cursor.rowcount > 0

            if success:
                logger.info(f"Updated security {security_id}")
            return success

    def delete_security(self, security_id: int) -> bool:
        """Delete a security from master list (only if not used by any holdings)."""
        with self.db_connection(commit=True) as conn:
            cursor = conn.cursor()
        
            # Check if security is used by any holdings
            cursor.execute("SELECT COUNT(*) FROM investment_holdings WHERE security_id = ?", (security_id,))
            count = cursor.fetchone()[0]
        
            if count > 0:
                raise ValueError("Cannot delete security that is used by existing holdings")
        
            cursor.execute("DELETE FROM securities WHERE id = ?", (security_id,))
            success = cursor.rowcount > 0
        
            if success:
                logger.info(f"Deleted security {security_id}")
            return success

    def get_investment_holdings(self, account_id: int = None) -> List[Dict[str, Any]]:
        """Get investment holdings with quantity and average cost from their trades.

        Average cost includes buy fees, as the capital of a sale does. A holding
        without trades keeps the quantity and cost stored on it.
        """
        with self.db_connection(commit=False) as conn:
            cursor = conn.cursor()
            where, params = ("WHERE h.account_id = ?", (account_id,)) if account_id else ("", ())
            cursor.execute(f"""
                SELECT h.id,
                       h.account_id,
                       h.security_id,
                       h.currency as holding_currency,
                       h.current_price,
                       h.last_price_update,
                       h.created_at as holding_created_at,
                       s.symbol,
                       s.name,
                       s.investment_type,
                       s.isin,
                       s.exchange,
                       s.currency as security_currency,
                       s.sector,
                       s.country,
                       s.notes as security_notes,
                       a.name as account_name,
                       a.currency as account_currency,
                       COUNT(t.id) AS transaction_count,
                       {_LATEST_BUY_PRICE} AS last_buy_price,
                       {_LATEST_BUY_DATE} AS last_buy_date,
                       h.statement_value,
                       h.statement_date,
                       -- Paid in since the statement (see _holding_statement_value).
                       CASE WHEN h.statement_date IS NOT NULL THEN COALESCE((
                           SELECT SUM(CASE
                                      WHEN ps.transaction_type = 'buy'
                                      THEN ps.total_amount + COALESCE(ps.fees, 0)
                                      WHEN ps.transaction_type = 'sell' THEN -ps.total_amount
                                      ELSE 0 END)
                             FROM investment_transactions ps
                            WHERE ps.holding_id = h.id
                              AND ps.transaction_date > h.statement_date
                              AND ps.transaction_date <= DATE('now', 'localtime')), 0)
                       END AS paid_since_statement,
                       CASE
                           WHEN h.quantity IS NOT NULL AND h.quantity > 0 THEN h.quantity
                           ELSE COALESCE(SUM(CASE
                               WHEN t.transaction_type = 'buy' THEN t.shares
                               WHEN t.transaction_type = 'sell' THEN -t.shares
                               ELSE 0 END), 0)
                       END as quantity,
                       CASE
                           WHEN h.average_cost IS NOT NULL AND h.average_cost > 0 THEN h.average_cost
                           WHEN SUM(CASE WHEN t.transaction_type = 'buy' THEN t.shares ELSE 0 END) > 0
                           THEN SUM(CASE WHEN t.transaction_type = 'buy'
                                         THEN t.total_amount + COALESCE(t.fees, 0) ELSE 0 END) /
                                SUM(CASE WHEN t.transaction_type = 'buy' THEN t.shares ELSE 0 END)
                           ELSE 0
                       END as average_cost
                FROM investment_holdings h
                JOIN securities s ON h.security_id = s.id
                JOIN accounts a ON h.account_id = a.id
                LEFT JOIN investment_transactions t ON h.id = t.holding_id
                {where}
                GROUP BY h.id
                ORDER BY a.name, s.symbol
            """, params)
            return [dict(row) for row in cursor.fetchall()]

    def add_investment_holding(self, holding_data: Dict[str, Any]) -> int:
        """Add a new investment holding with optional ISIN."""
        with self.db_connection(commit=True) as conn:
            cursor = conn.cursor()

            # First, ensure the security exists in the securities table
            security_id = None
        
            # If security_id is provided directly, use it
            if 'security_id' in holding_data and holding_data['security_id']:
                security_id = holding_data['security_id']
            else:
                # Otherwise, check if security already exists by symbol
                cursor.execute("SELECT id FROM securities WHERE symbol = ?", (holding_data['symbol'].upper(),))
                existing_security = cursor.fetchone()
            
                if existing_security:
                    security_id = existing_security['id']
                else:
                    # Create new security
                    cursor.execute("""
                        INSERT INTO securities 
                        (symbol, name, investment_type, isin, currency, notes)
                        VALUES (?, ?, ?, ?, ?, ?)
                    """, (
                        holding_data['symbol'].upper(),
                        holding_data['name'],
                        holding_data['investment_type'],
                        holding_data.get('isin', '').upper() if holding_data.get('isin') else None,
                        holding_data['currency'],
                        holding_data.get('notes', '')
                    ))
                    security_id = cursor.lastrowid

            # Now create the holding
            cursor.execute("""
                INSERT INTO investment_holdings
                (account_id, security_id, currency, current_price)
                VALUES (?, ?, ?, ?)
            """, (
                holding_data['account_id'],
                security_id,
                holding_data['currency'],
                holding_data.get('current_price', 0)
            ))

            holding_id = cursor.lastrowid
        
            # Get symbol for logging if available
            symbol_for_log = holding_data.get('symbol', 'Unknown')
            if symbol_for_log == 'Unknown' and security_id:
                # If we don't have symbol but have security_id, fetch it for logging
                cursor_log = conn.cursor()
                cursor_log.execute("SELECT symbol FROM securities WHERE id = ?", (security_id,))
                security_row = cursor_log.fetchone()
                if security_row:
                    symbol_for_log = security_row['symbol']
        
            logger.info(f"Added investment holding: {symbol_for_log} (ISIN: {holding_data.get('isin', 'N/A')})")

            # A new position may already carry a quantity and price.
            self._sync_investment_account_balance(cursor, holding_data['account_id'])

            return holding_id

    def update_investment_holding(self, holding_id: int, update_data: Dict[str, Any]) -> bool:
        """Update an existing investment holding.

        A holding with trades takes its quantity and average cost from them, so
        those two are ignored here: stored, they overrode every later trade
        (buy 10, edit the notes, sell 5, and it still said 10).
        """
        with self.db_connection(commit=True) as conn:
            cursor = conn.cursor()

            before = cursor.execute(
                "SELECT account_id FROM investment_holdings WHERE id = ?", (holding_id,)).fetchone()
            if not before:
                return False
            has_trades = cursor.execute(
                "SELECT 1 FROM investment_transactions WHERE holding_id = ? LIMIT 1",
                (holding_id,)).fetchone() is not None
            if has_trades:
                update_data = {k: v for k, v in update_data.items()
                               if k not in ('quantity', 'purchase_price')}

            # Build update query dynamically based on provided fields
            update_fields = []
            update_values = []

            # Only update fields that are actually provided in update_data
            if 'security_id' in update_data:
                update_fields.append("security_id = ?")
                update_values.append(update_data['security_id'])

            if 'quantity' in update_data:
                update_fields.append("quantity = ?")
                update_values.append(update_data['quantity'])

            if 'purchase_price' in update_data:
                update_fields.append("average_cost = ?")
                update_values.append(update_data['purchase_price'])

            if 'purchase_date' in update_data:
                update_fields.append("purchase_date = ?")
                update_values.append(update_data['purchase_date'])

            if 'account_id' in update_data:
                update_fields.append("account_id = ?")
                update_values.append(update_data['account_id'])

            if 'currency' in update_data:
                update_fields.append("currency = ?")
                update_values.append(update_data['currency'])

            if 'current_price' in update_data:
                update_fields.append("current_price = ?")
                update_values.append(update_data['current_price'])

            if 'notes' in update_data:
                update_fields.append("notes = ?")
                update_values.append(update_data['notes'])
        
            if not update_fields:
                # No fields to update
                return False
        
            update_values.append(holding_id)
        
            query = f"""
                UPDATE investment_holdings
                SET {', '.join(update_fields)}
                WHERE id = ?
            """
        
            cursor.execute(query, update_values)

            success = cursor.rowcount > 0

            if success:
                if 'current_price' in update_data:
                    self._record_quote(cursor, holding_id, update_data['current_price'])

                # Build log message based on what was actually updated
                updated_fields = []
                if 'security_id' in update_data:
                    updated_fields.append(f"security_id={update_data['security_id']}")
                if 'quantity' in update_data:
                    updated_fields.append(f"quantity={update_data['quantity']}")
                if 'purchase_price' in update_data:
                    updated_fields.append(f"price={update_data['purchase_price']}")
                if 'purchase_date' in update_data:
                    updated_fields.append(f"purchase_date={update_data['purchase_date']}")
                if 'account_id' in update_data:
                    updated_fields.append(f"account_id={update_data['account_id']}")
                if 'currency' in update_data:
                    updated_fields.append(f"currency={update_data['currency']}")
                if 'notes' in update_data:
                    updated_fields.append("notes")

                logger.info(f"Updated investment holding ID {holding_id}: {', '.join(updated_fields)}")

            if success:
                # The holding may have moved account: re-price the one it left
                # as well as the one it is in now.
                for account_id in {before['account_id'], update_data.get('account_id')}:
                    if account_id:
                        self._sync_investment_account_balance(cursor, account_id)

            return success

    @staticmethod
    def _record_quote(cursor, holding_id: int, price: float) -> None:
        """Today's price in the history. A quote outranks a trade made the same day."""
        if price and price > 0:
            cursor.execute("""
                INSERT OR REPLACE INTO price_history (holding_id, price_date, price, source)
                VALUES (?, DATE('now', 'localtime'), ?, 'quote')
            """, (holding_id, price))

    def update_holding_price(self, holding_id: int, new_price: float) -> bool:
        """Update the current price of a holding."""

        with self.db_connection(commit=True) as conn:
            cursor = conn.cursor()

            cursor.execute("""
                UPDATE investment_holdings
                SET current_price = ?, last_price_update = ?
                WHERE id = ?
            """, (new_price, datetime.now().isoformat(), holding_id))

            success = cursor.rowcount > 0

            if success:
                self._record_quote(cursor, holding_id, new_price)
                account_id = cursor.execute(
                    "SELECT account_id FROM investment_holdings WHERE id = ?",
                    (holding_id,)).fetchone()['account_id']
                self._sync_investment_account_balance(cursor, account_id)

            return success

    def delete_investment_holding(self, holding_id: int) -> bool:
        """
        Delete an investment holding and all its transactions.

        This method:
        1. Gets all investment transactions for this holding
        2. Reverses balance impacts on linked accounts
        3. Deletes linked transactions in the transactions table
        4. Deletes investment transactions
        5. Deletes the holding
        """
        with self.db_connection(commit=True) as conn:
            return self._delete_investment_holding(conn, holding_id)

    def _delete_investment_holding(self, conn, holding_id: int) -> bool:
        """Body of delete_investment_holding, inside a managed connection."""
        cursor = conn.cursor()

        # Get holding info for logging
        cursor.execute("""
            SELECT h.*, s.symbol, h.account_id
            FROM investment_holdings h
            JOIN securities s ON h.security_id = s.id
            WHERE h.id = ?
        """, (holding_id,))
        holding = cursor.fetchone()

        if not holding:
            return False

        holding = dict(holding)
        investment_account_id = holding['account_id']
        symbol = holding['symbol']

        # Get the linked account (checking/savings where cash movements are recorded)
        cursor.execute("SELECT linked_account_id FROM accounts WHERE id = ?", (investment_account_id,))
        inv_account = cursor.fetchone()
        linked_account_id = inv_account['linked_account_id'] if inv_account else None

        # Get all investment transactions for this holding
        cursor.execute("""
            SELECT * FROM investment_transactions
            WHERE holding_id = ?
        """, (holding_id,))
        transactions = [dict(row) for row in cursor.fetchall()]
        ledger_row_ids = []

        # Process each transaction - reverse balance impact and delete linked transaction
        for trans in transactions:
            # Reverse balance impact on linked account (if exists and within date range)
            if linked_account_id and trans.get('linked_transaction_id'):
                cursor.execute("SELECT opening_date FROM accounts WHERE id = ?", (linked_account_id,))
                account_result = cursor.fetchone()
                account_opening_date = account_result['opening_date'] if account_result else None

                # Calculate cash impact to reverse
                transaction_type = trans['transaction_type']
                if transaction_type == 'buy':
                    # Buy reduces cash (negative), so reverse by adding back
                    cash_impact = -(trans['total_amount'] + trans.get('fees', 0) + trans.get('tax', 0))
                elif transaction_type == 'sell':
                    # Sell increases cash (positive), so reverse by subtracting
                    cash_impact = trans['total_amount'] - trans.get('fees', 0) - trans.get('tax', 0)
                elif transaction_type == 'dividend':
                    # Dividend increases cash (positive), so reverse by subtracting
                    cash_impact = trans['total_amount']
                else:
                    cash_impact = 0

                # Only reverse balance if transaction is within account's active period
                should_update_balance = True
                if account_opening_date and trans.get('transaction_date'):
                    should_update_balance = trans['transaction_date'] >= account_opening_date

                if should_update_balance and cash_impact != 0:
                    # Reverse the balance change
                    cursor.execute("""
                        UPDATE accounts
                        SET balance = ROUND(balance - ?, 2)
                        WHERE id = ?
                    """, (cash_impact, linked_account_id))

                # Collect rather than delete: investment_transactions still holds
                # a foreign key to these rows, so it has to go first. A sale wrote
                # two, and the reversal above covers the cash of both.
                ledger_row_ids += [row_id for row_id in (trans['linked_transaction_id'],
                                                         trans.get('gain_transaction_id')) if row_id]

        # Delete all investment transactions for this holding, then the cash rows
        # they referenced.
        cursor.execute("DELETE FROM investment_transactions WHERE holding_id = ?", (holding_id,))
        for row_id in ledger_row_ids:
            cursor.execute("DELETE FROM transactions WHERE id = ?", (row_id,))

        # Delete the holding itself
        cursor.execute("DELETE FROM investment_holdings WHERE id = ?", (holding_id,))

        success = cursor.rowcount > 0

        if success:
            # The position is gone; whatever remains in the account is its value.
            self._sync_investment_account_balance(cursor, investment_account_id)
            logger.info(f"Deleted investment holding: {symbol} (ID: {holding_id}) with {len(transactions)} transactions")

        return success

    def add_account_fee(self, account_id: int, on: str, amount: float, notes: str = '') -> int:
        """A fee an investment account charges outside any trade (2.68.0): a
        line under Investments › Account Fees on the bank account it is linked
        to (where the money leaves), else on the account itself. Returns its id."""
        if not amount or amount <= 0:
            raise ValueError("The fee must be more than zero")
        with self.db_connection(commit=False) as conn:
            account = conn.execute("""
                SELECT a.id, a.name, a.account_type, a.linked_account_id, b.name AS bank
                  FROM accounts a LEFT JOIN banks b ON b.id = a.bank_id WHERE a.id = ?""",
                (account_id,)).fetchone()
            if not account or account['account_type'] != 'investment':
                raise ValueError("Choose an investment account")
            target = account['linked_account_id'] or account['id']
            currency = conn.execute("SELECT currency FROM accounts WHERE id = ?",
                                    (target,)).fetchone()['currency']
        with self.db_connection(commit=True) as conn:
            # Made again if it was deleted: the form always has somewhere to file it.
            conn.execute("""
                INSERT INTO transaction_subtypes (type_id, name)
                SELECT id, 'Account Fees' FROM transaction_types tt WHERE name = 'Investments'
                   AND NOT EXISTS (SELECT 1 FROM transaction_subtypes
                                    WHERE type_id = tt.id AND name = 'Account Fees')""")
            kind = conn.execute("""
                SELECT tt.id AS type_id, ts.id AS subtype_id FROM transaction_subtypes ts
                  JOIN transaction_types tt ON tt.id = ts.type_id
                 WHERE tt.name = 'Investments' AND ts.name = 'Account Fees'""").fetchone()
        if not kind:
            raise ValueError("The Investments category is missing")
        return self.add_transaction({
            'account_id': target, 'transaction_date': on, 'amount': -round(amount, 2),
            'currency': currency, 'type_id': kind['type_id'], 'subtype_id': kind['subtype_id'],
            'destinataire': account['bank'] or '',
            'description': notes.strip() or f"Account fee · {account['name']}",
        })

    def add_investment_transaction(self, trans_data: Dict[str, Any]) -> int:
        """
        Add an investment transaction (buy/sell/dividend).

        This method:
        1. Creates the investment transaction record
        2. Updates the LINKED account's cash balance (checking/savings where money comes from)
        3. Creates a corresponding regular transaction in the linked account
        4. Links the two transactions together
        """
        # Ensure required investment transaction types exist
        self.ensure_investment_types_exist()

        with self.db_connection(commit=True) as conn:
            return self._add_investment_transaction(conn, trans_data)

    def _add_investment_transaction(self, conn, trans_data: Dict[str, Any]) -> int:
        """Body of add_investment_transaction, inside a managed connection.

        Writes the investment row, the linked cash row and the holding update as
        one unit — a partial write here desynchronises the portfolio from the
        cash account.
        """
        cursor = conn.cursor()

        # Get the holding's investment account_id
        cursor.execute("""
            SELECT h.account_id, s.symbol, s.name 
            FROM investment_holdings h
            JOIN securities s ON h.security_id = s.id
            WHERE h.id = ?
        """, (trans_data['holding_id'],))
        holding_result = cursor.fetchone()
        if not holding_result:
            raise ValueError(f"Holding ID {trans_data['holding_id']} not found")

        investment_account_id = holding_result['account_id']
        symbol = holding_result['symbol']
        holding_name = holding_result['name']

        # Get the linked account (where actual cash movements happen)
        cursor.execute("SELECT linked_account_id, currency FROM accounts WHERE id = ?", (investment_account_id,))
        inv_account = cursor.fetchone()

        if not inv_account or not inv_account['linked_account_id']:
            raise ValueError(f"Investment account must have a linked account for cash movements")

        linked_account_id = inv_account['linked_account_id']

        # Get linked account currency
        cursor.execute("SELECT currency FROM accounts WHERE id = ?", (linked_account_id,))
        linked_account = cursor.fetchone()
        linked_account_currency = linked_account['currency'] if linked_account else trans_data['currency']

        transaction_type = trans_data['transaction_type']
        total_amount = trans_data['total_amount']
        fees = trans_data.get('fees', 0)
        tax = trans_data.get('tax', 0)

        # Determine transaction type and subtype for the regular transaction
        # and calculate cash impact
        if transaction_type == 'buy':
            # Expense: Securities Purchase
            cursor.execute("""
                SELECT tt.id as type_id, ts.id as subtype_id
                FROM transaction_types tt
                JOIN transaction_subtypes ts ON ts.type_id = tt.id
                WHERE tt.name = 'Investments' AND ts.name = 'Securities Purchase'
            """)
            type_info = cursor.fetchone()
            if not type_info:
                raise ValueError("Transaction type 'Investments - Securities Purchase' not found in database")

            # Cash impact: negative (money leaving linked account)
            # Whole cents: the bank moves no less, and the balance rounds at each
            # step, so fractions in the ledger drift away from it.
            cash_impact = round(-(total_amount + fees + tax), 2)
            description = f"Purchase of {trans_data.get('shares', 0)} shares of {symbol}"
            destinataire = holding_name

        elif transaction_type == 'sell':
            # Two rows, not one. The money received is part capital coming back
            # and part profit; only the profit is income. Booking the whole
            # amount as income overstated it by the cost of the shares sold.
            cursor.execute("""
                SELECT tt.id as type_id, ts.id as subtype_id
                FROM transaction_types tt
                JOIN transaction_subtypes ts ON ts.type_id = tt.id
                WHERE tt.name = 'Investments' AND ts.name = 'Securities Sale'
            """)
            type_info = cursor.fetchone()
            if not type_info:
                raise ValueError("Transaction type 'Investments - Securities Sale' not found in database")

            cursor.execute("""
                SELECT tt.id as type_id, ts.id as subtype_id
                FROM transaction_types tt
                JOIN transaction_subtypes ts ON ts.type_id = tt.id
                WHERE tt.name = 'Investment Income' AND ts.name = 'Realised Gain'
            """)
            gain_type_info = cursor.fetchone()
            if not gain_type_info:
                raise ValueError("Transaction type 'Investment Income - Realised Gain' not found in database")

            cash_impact = round(total_amount - fees - tax, 2)
            shares_sold = trans_data.get('shares') or 0
            cost_of_sold, realised_gain = self._sale_split(
                cursor, trans_data['holding_id'], trans_data['transaction_date'],
                shares_sold, cash_impact)

            description = f"Sale of {shares_sold} shares of {symbol}"
            destinataire = holding_name

        elif transaction_type == 'dividend':
            # Income: Dividends
            cursor.execute("""
                SELECT tt.id as type_id, ts.id as subtype_id
                FROM transaction_types tt
                JOIN transaction_subtypes ts ON ts.type_id = tt.id
                WHERE tt.name = 'Investment Income' AND ts.name = 'Dividends'
            """)
            type_info = cursor.fetchone()
            if not type_info:
                raise ValueError("Transaction type 'Investment Income - Dividends' not found in database")

            # Cash impact: positive (money coming into linked account)
            cash_impact = round(total_amount, 2)
            description = f"Dividend from {symbol}"
            destinataire = holding_name

        else:
            raise ValueError(f"Unknown transaction type: {transaction_type}")

        # Create the ledger row(s) in the LINKED account (not the investment one).
        # A sale writes two: the capital returned, then the gain. Everything else
        # writes one. The rows always sum to the cash that actually moved.
        ledger_rows = [(
            cost_of_sold if transaction_type == 'sell' else cash_impact,
            type_info['type_id'], type_info['subtype_id'],
            trans_data.get('notes', description),
        )]
        if transaction_type == 'sell' and realised_gain:
            ledger_rows.append((
                realised_gain,
                gain_type_info['type_id'], gain_type_info['subtype_id'],
                f"Realised {'gain' if realised_gain > 0 else 'loss'} on {symbol}",
            ))

        written_ids = []
        for amount, row_type_id, row_subtype_id, row_description in ledger_rows:
            cursor.execute("""
                INSERT INTO transactions
                (account_id, transaction_date, amount, currency, description,
                 destinataire, type_id, subtype_id, confirmed)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """, (
                linked_account_id,
                trans_data['transaction_date'],
                amount,
                linked_account_currency,
                row_description,
                destinataire,
                row_type_id,
                row_subtype_id,
                True
            ))
            written_ids.append(cursor.lastrowid)

        linked_transaction_id = written_ids[0]
        gain_transaction_id = written_ids[1] if len(written_ids) > 1 else None

        # Check if transaction is before linked account opening date
        cursor.execute("SELECT opening_date FROM accounts WHERE id = ?", (linked_account_id,))
        account_result = cursor.fetchone()
        account_opening_date = account_result['opening_date'] if account_result else None

        # Only update balance if transaction is on or after account opening date
        if account_opening_date and trans_data['transaction_date'] < account_opening_date:
            logger.info(f"Investment transaction dated {trans_data['transaction_date']} is before linked account opening date {account_opening_date} - balance not updated")
        else:
            # Update LINKED account balance (not investment account)
            cursor.execute("""
                UPDATE accounts
                SET balance = ROUND(balance + ?, 2)
                WHERE id = ?
            """, (cash_impact, linked_account_id))

        # Create the investment transaction with link to regular transaction
        cursor.execute("""
            INSERT INTO investment_transactions
            (holding_id, transaction_type, transaction_date, shares, price_per_share,
             total_amount, fees, tax, currency, notes, linked_transaction_id,
             gain_transaction_id)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """, (
            trans_data['holding_id'],
            transaction_type,
            trans_data['transaction_date'],
            trans_data.get('shares'),
            trans_data.get('price_per_share'),
            total_amount,
            fees,
            tax,
            trans_data['currency'],
            trans_data.get('notes'),
            linked_transaction_id,
            gain_transaction_id
        ))

        trans_id = cursor.lastrowid

        # A real price on a real date, unless a quote already has that day.
        if transaction_type in ('buy', 'sell') and (trans_data.get('price_per_share') or 0) > 0:
            cursor.execute("""
                INSERT OR IGNORE INTO price_history (holding_id, price_date, price, source)
                VALUES (?, ?, ?, 'trade')
            """, (trans_data['holding_id'], trans_data['transaction_date'], trans_data['price_per_share']))

        # A buy dated before an existing sale changes what that sale cost.
        self.resplit_sales(cursor, trans_data['holding_id'])

        # The trade changed the position, so the account holding it is worth
        # something different now.
        self._sync_investment_account_balance(cursor, investment_account_id)

        logger.info(f"Added investment transaction: {transaction_type}, cash impact: {cash_impact} on linked account {linked_account_id}, linked to transaction {linked_transaction_id}")
        return trans_id

    def _sale_split(self, cursor, holding_id: int, sale_date: str,
                    shares_sold: float, cash_received: float) -> Tuple[float, float]:
        """Split what a sale brought in into capital returned and gain.

        The capital is the average cost, fees included, of the buys made up to
        the sale date: a later purchase cannot change what earlier shares cost.
        Never more capital than was ever put in.
        """
        bought = cursor.execute("""
            SELECT COALESCE(SUM(total_amount + COALESCE(fees, 0)), 0) AS gross_cost,
                   COALESCE(SUM(shares), 0) AS shares_bought
              FROM investment_transactions
             WHERE holding_id = ? AND transaction_type = 'buy' AND transaction_date <= ?
        """, (holding_id, sale_date)).fetchone()
        avg_cost = bought['gross_cost'] / bought['shares_bought'] if bought['shares_bought'] else 0
        cost_of_sold = round(min(avg_cost * shares_sold, bought['gross_cost']), 2)
        return cost_of_sold, round(cash_received - cost_of_sold, 2)

    def resplit_sales(self, cursor, holding_id: int) -> None:
        """Recompute the capital/gain split of every sale of a holding.

        Adding, editing or deleting a buy changes the cost of the shares later
        sold. Each sale keeps the cash it brought in: only the division between
        its capital row and its gain row moves, so no balance changes. Sales
        from before the split existed (booked whole as income) are left alone.
        """
        gain_type = cursor.execute("""
            SELECT tt.id AS type_id, ts.id AS subtype_id
              FROM transaction_types tt
              JOIN transaction_subtypes ts ON ts.type_id = tt.id
             WHERE tt.name = 'Investment Income' AND ts.name = 'Realised Gain'
        """).fetchone()
        symbol = (cursor.execute("""
            SELECT s.symbol FROM investment_holdings h
              JOIN securities s ON s.id = h.security_id WHERE h.id = ?
        """, (holding_id,)).fetchone() or {'symbol': ''})['symbol']
        sales = cursor.execute("""
            SELECT id, transaction_date, shares, total_amount, fees, tax,
                   linked_transaction_id, gain_transaction_id
              FROM investment_transactions
             WHERE holding_id = ? AND transaction_type = 'sell'
             ORDER BY transaction_date, id
        """, (holding_id,)).fetchall()

        for sale in sales:
            capital = cursor.execute("""
                SELECT t.*, tt.category FROM transactions t
                  JOIN transaction_types tt ON tt.id = t.type_id WHERE t.id = ?
            """, (sale['linked_transaction_id'],)).fetchone()
            if not capital or capital['category'] != 'transfer' or not gain_type:
                continue
            cash = (sale['total_amount'] or 0) - (sale['fees'] or 0) - (sale['tax'] or 0)
            cost, gain = self._sale_split(cursor, holding_id, sale['transaction_date'],
                                          sale['shares'] or 0, cash)
            cursor.execute("UPDATE transactions SET amount = ? WHERE id = ?", (cost, capital['id']))
            description = f"Realised {'gain' if gain > 0 else 'loss'} on {symbol}"
            if gain and sale['gain_transaction_id']:
                cursor.execute("UPDATE transactions SET amount = ?, description = ? WHERE id = ?",
                               (gain, description, sale['gain_transaction_id']))
            elif gain:
                cursor.execute("""
                    INSERT INTO transactions
                    (account_id, transaction_date, amount, currency, description,
                     destinataire, type_id, subtype_id, confirmed)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
                """, (capital['account_id'], capital['transaction_date'], gain, capital['currency'],
                      description, capital['destinataire'], gain_type['type_id'], gain_type['subtype_id']))
                cursor.execute("UPDATE investment_transactions SET gain_transaction_id = ? WHERE id = ?",
                               (cursor.lastrowid, sale['id']))
            elif sale['gain_transaction_id']:
                # The reference goes first: it holds a foreign key to the row.
                cursor.execute("UPDATE investment_transactions SET gain_transaction_id = NULL WHERE id = ?",
                               (sale['id'],))
                cursor.execute("DELETE FROM transactions WHERE id = ?", (sale['gain_transaction_id'],))

    def get_investment_transactions(self, holding_id: int = None) -> List[Dict[str, Any]]:
        """Get investment transactions, optionally filtered by holding."""
        with self.db_connection(commit=False) as conn:
            cursor = conn.cursor()
        
            if holding_id:
                query = """
                    SELECT it.*, s.symbol, s.name
                    FROM investment_transactions it
                    JOIN investment_holdings h ON it.holding_id = h.id
                    JOIN securities s ON h.security_id = s.id
                    WHERE it.holding_id = ?
                    ORDER BY it.transaction_date DESC
                """
                cursor.execute(query, (holding_id,))
            else:
                query = """
                    SELECT it.*, s.symbol, s.name
                    FROM investment_transactions it
                    JOIN investment_holdings h ON it.holding_id = h.id
                    JOIN securities s ON h.security_id = s.id
                    ORDER BY it.transaction_date DESC
                """
                cursor.execute(query)
        
            rows = cursor.fetchall()
            return [dict(row) for row in rows]

    def update_investment_transaction(self, transaction_id: int, trans_data: Dict[str, Any]) -> bool:
        """
        Update an existing investment transaction.

        This method:
        1. Reverses the old transaction's balance impact
        2. Updates the investment transaction record
        3. Updates the linked regular transaction
        4. Applies the new transaction's balance impact
        """
        with self.db_connection(commit=True) as conn:
            return self._update_investment_transaction(conn, transaction_id, trans_data)

    def _update_investment_transaction(self, conn, transaction_id: int,
                                       trans_data: Dict[str, Any]) -> bool:
        """Body of update_investment_transaction, inside a managed connection.

        An edit is the old trade removed and the new one added, in the same
        transaction. Adding and deleting are the only code that writes a
        trade's cash rows, so an edit cannot book them any differently — the
        hand-written reversal this replaces crashed on every call, and rewrote a
        sale as whole-proceeds income beside its gain row.
        """
        exists = conn.execute(
            "SELECT 1 FROM investment_transactions WHERE id = ?", (transaction_id,)).fetchone()
        if not exists:
            return False
        self._delete_investment_transaction(conn, transaction_id)
        new_id = self._add_investment_transaction(conn, trans_data)
        logger.info(f"Updated investment transaction {transaction_id} (now {new_id})")
        return True

    def delete_investment_transaction(self, transaction_id: int) -> bool:
        """
        Delete an investment transaction.

        This method:
        1. Reverses the transaction's balance impact
        2. Deletes the linked regular transaction
        3. Deletes the investment transaction record
        """
        with self.db_connection(commit=True) as conn:
            return self._delete_investment_transaction(conn, transaction_id)

    def _delete_investment_transaction(self, conn, transaction_id: int) -> bool:
        """Body of delete_investment_transaction, inside a managed connection."""
        cursor = conn.cursor()

        # Get the transaction data
        cursor.execute("""
            SELECT it.*, h.account_id
            FROM investment_transactions it
            JOIN investment_holdings h ON it.holding_id = h.id
            WHERE it.id = ?
        """, (transaction_id,))
        trans = cursor.fetchone()

        if not trans:
            return False

        trans = dict(trans)
        investment_account_id = trans['account_id']

        # Get the linked account
        cursor.execute("SELECT linked_account_id FROM accounts WHERE id = ?", (investment_account_id,))
        inv_account = cursor.fetchone()
        linked_account_id = inv_account['linked_account_id'] if inv_account else None

        # Reverse balance impact (if within account opening date range)
        if linked_account_id:
            cursor.execute("SELECT opening_date FROM accounts WHERE id = ?", (linked_account_id,))
            account_result = cursor.fetchone()
            account_opening_date = account_result['opening_date'] if account_result else None

            # Calculate cash impact to reverse
            transaction_type = trans['transaction_type']
            total = trans['total_amount']
            fees = trans.get('fees', 0)
            tax = trans.get('tax', 0)

            if transaction_type == 'buy':
                cash_impact = -(total + fees + tax)
            elif transaction_type == 'sell':
                cash_impact = total - fees - tax
            elif transaction_type == 'dividend':
                cash_impact = total
            else:
                cash_impact = 0

            # Only reverse if transaction was on or after opening date
            if not (account_opening_date and trans['transaction_date'] < account_opening_date):
                cursor.execute("""
                    UPDATE accounts
                    SET balance = ROUND(balance - ?, 2)
                    WHERE id = ?
                """, (cash_impact, linked_account_id))

        # Delete the investment transaction first: it holds the foreign key to
        # the linked cash row, so removing that row while the reference still
        # exists trips the constraint.
        cursor.execute("DELETE FROM investment_transactions WHERE id = ?", (transaction_id,))
        success = cursor.rowcount > 0

        # The price came from this trade, unless another one that day confirms it.
        cursor.execute("""
            DELETE FROM price_history
             WHERE holding_id = ? AND price_date = ? AND source = 'trade'
               AND NOT EXISTS (SELECT 1 FROM investment_transactions it
                                WHERE it.holding_id = price_history.holding_id
                                  AND it.transaction_date = price_history.price_date
                                  AND it.transaction_type IN ('buy', 'sell'))
        """, (trans['holding_id'], trans['transaction_date']))

        # Then the ledger rows it pointed at. A sale wrote two — the capital
        # returned and the gain — and both have to go.
        for column in ('linked_transaction_id', 'gain_transaction_id'):
            row_id = trans.get(column)
            if row_id:
                cursor.execute("DELETE FROM transactions WHERE id = ?", (row_id,))

        if success:
            self.resplit_sales(cursor, trans['holding_id'])
            self._sync_investment_account_balance(cursor, investment_account_id)
            logger.info(f"Deleted investment transaction {transaction_id}")
        return success
