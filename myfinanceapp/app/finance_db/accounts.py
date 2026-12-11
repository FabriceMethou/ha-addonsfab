"""FinanceDatabase methods: accounts."""
from typing import Optional, List, Dict, Any
import logging
from finance_db.sql import _ACCOUNT_USE, _HOLDINGLESS_INVESTMENT_ACCOUNTS, _LEDGER_BALANCE_ON, _REBUILT_BALANCE

logger = logging.getLogger(__name__)


class AccountsMixin:
    # ==================== BANKS ====================

    def get_banks(self) -> List[Dict[str, Any]]:
        """Get all banks."""
        return self._bank_crud.get_all()

    def add_bank(self, name: str) -> int:
        """Add a new bank."""
        return self._bank_crud.add(name)

    def update_bank(self, bank_id: int, name: str) -> bool:
        """Update a bank's name."""
        return self._bank_crud.update(bank_id, name)

    def delete_bank(self, bank_id: int) -> bool:
        """Delete a bank if not used."""
        return self._bank_crud.delete(bank_id)

    # ==================== OWNERS ====================

    def get_owners(self) -> List[Dict[str, Any]]:
        """Get all owners."""
        return self._owner_crud.get_all()

    def add_owner(self, name: str) -> int:
        """Add a new owner."""
        return self._owner_crud.add(name)

    def update_owner(self, owner_id: int, name: str) -> bool:
        """Update an owner's name."""
        return self._owner_crud.update(owner_id, name)

    def delete_owner(self, owner_id: int) -> bool:
        """Delete an owner if not used."""
        return self._owner_crud.delete(owner_id)

    # ==================== CURRENCIES ====================

    def get_currencies(self, active_only: bool = True) -> List[Dict[str, Any]]:
        """Get all currencies, optionally filtered by active status."""
        with self.db_connection(commit=False) as conn:
            cursor = conn.cursor()

            if active_only:
                cursor.execute("""
                    SELECT * FROM currencies
                    WHERE is_active = 1
                    ORDER BY code
                """)
            else:
                cursor.execute("""
                    SELECT * FROM currencies
                    ORDER BY code
                """)

            rows = cursor.fetchall()
            return [dict(row) for row in rows]

    def get_currency(self, code: str) -> Optional[Dict[str, Any]]:
        """Get a specific currency by code."""
        with self.db_connection(commit=False) as conn:
            cursor = conn.cursor()
            cursor.execute("SELECT * FROM currencies WHERE code = ?", (code,))
            row = cursor.fetchone()
            return dict(row) if row else None

    def add_currency(self, currency_data: Dict[str, Any]) -> int:
        """Add a new currency."""
        with self.db_connection(commit=True) as conn:
            cursor = conn.cursor()

            cursor.execute("""
                INSERT INTO currencies (code, name, symbol, exchange_rate_to_eur, is_active)
                VALUES (?, ?, ?, ?, ?)
            """, (
                currency_data['code'].upper(),
                currency_data['name'],
                currency_data.get('symbol', ''),
                currency_data.get('exchange_rate_to_eur', 1.0),
                currency_data.get('is_active', 1)
            ))

            currency_id = cursor.lastrowid
            logger.info(f"Added currency: {currency_data['code']}")
            return currency_id

    def update_currency(self, code: str, **kwargs) -> bool:
        """Update currency details, recording any rate change in the history."""
        allowed_columns = {'name', 'symbol', 'exchange_rate_to_eur', 'is_active'}
        updated = self._safe_update('currencies', code, kwargs, allowed_columns, id_column='code')

        # Snapshot the new rate so historical conversions stop using today's
        # value for every past transaction. Without this the history table only
        # ever holds its seed row.
        if updated and 'exchange_rate_to_eur' in kwargs:
            self.record_exchange_rate(code, kwargs['exchange_rate_to_eur'])

        return updated

    def delete_currency(self, code: str) -> bool:
        """Delete a currency (soft delete by setting is_active = 0)."""
        try:
            return self.update_currency(code, is_active=0)
        except Exception as e:
            logger.error(f"Failed to delete currency {code}: {e}")
            return False

    def get_account_types(self) -> List[str]:
        """Get list of valid account types."""
        return ['cash', 'investment', 'savings', 'checking']

    # ==================== ACCOUNTS ====================
    
    def get_accounts(self, owner_id: Optional[int] = None) -> List[Dict[str, Any]]:
        """Get all accounts, optionally filtered by owner."""
        with self.db_connection(commit=False) as conn:
            cursor = conn.cursor()
        
            if owner_id:
                cursor.execute(f"""
                    SELECT a.*, b.name as bank_name, o.name as owner_name,
                           {_ACCOUNT_USE} AS transaction_count,
                           -- Without holdings, an investment account can take a
                           -- value from its statement (a gold savings plan).
                           EXISTS (SELECT 1 FROM investment_holdings h
                                    WHERE h.account_id = a.id) AS has_holdings
                           , (SELECT MAX(v.validation_date) FROM balance_validations v
                               WHERE v.account_id = a.id AND v.is_match = 1) AS last_verified
                    FROM accounts a
                    LEFT JOIN banks b ON a.bank_id = b.id
                    JOIN owners o ON a.owner_id = o.id
                    WHERE a.owner_id = ?
                    ORDER BY a.name
                """, (owner_id,))
            else:
                cursor.execute(f"""
                    SELECT a.*, b.name as bank_name, o.name as owner_name,
                           {_ACCOUNT_USE} AS transaction_count,
                           -- Without holdings, an investment account can take a
                           -- value from its statement (a gold savings plan).
                           EXISTS (SELECT 1 FROM investment_holdings h
                                    WHERE h.account_id = a.id) AS has_holdings
                           , (SELECT MAX(v.validation_date) FROM balance_validations v
                               WHERE v.account_id = a.id AND v.is_match = 1) AS last_verified
                    FROM accounts a
                    LEFT JOIN banks b ON a.bank_id = b.id
                    JOIN owners o ON a.owner_id = o.id
                    ORDER BY a.name
                """)
        
            rows = cursor.fetchall()
            return [dict(row) for row in rows]

    def account_by_ending(self, number: Optional[str]) -> Optional[int]:
        """The account whose card or number ends like this one (2.69.0):
        "9786" from Google Wallet, or a statement's whole number. Only when
        exactly one account has it; a few digits more on either side match."""
        digits = ''.join(c for c in str(number or '') if c.isdigit())
        if len(digits) < 4:
            return None
        with self.db_connection(commit=False) as conn:
            rows = conn.execute("SELECT id, number_ending, card_endings FROM accounts").fetchall()
        hits = [row['id'] for row in rows
                if any(digits.endswith(e) or e.endswith(digits)
                       for e in f"{row['number_ending'] or ''},{row['card_endings'] or ''}".split(',')
                       if e)]
        return hits[0] if len(hits) == 1 else None

    def get_account(self, account_id: int) -> Optional[Dict[str, Any]]:
        """Get a single account by ID."""
        with self.db_connection(commit=False) as conn:
            cursor = conn.cursor()

            cursor.execute("""
                SELECT a.*, b.name as bank_name, o.name as owner_name
                FROM accounts a
                LEFT JOIN banks b ON a.bank_id = b.id
                JOIN owners o ON a.owner_id = o.id
                WHERE a.id = ?
            """, (account_id,))

            row = cursor.fetchone()
            return dict(row) if row else None

    def add_account(self, account_data: Dict[str, Any]) -> int:
        """
        Add a new account.

        If opening_balance is provided and create_initial_validation is True,
        an initial balance validation checkpoint will be created automatically.
        """
        with self.db_connection(commit=True) as conn:
            cursor = conn.cursor()

            account_name = (account_data.get('name') or '').strip()
            if not account_name:
                account_type_label = account_data.get('account_type', 'Account')
                account_name = f"{account_type_label.title()} Account"

            opening_balance = account_data.get('opening_balance', account_data.get('balance', 0))
            opening_date = account_data.get('opening_date')

            cursor.execute("""
                INSERT INTO accounts (bank_id, name, account_type, currency, owner_id, opening_date, balance, opening_balance, linked_account_id, number_ending, card_endings)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """, (
                account_data.get('bank_id'),
                account_name,
                account_data['account_type'],
                account_data['currency'],
                account_data['owner_id'],
                opening_date,
                opening_balance,
                opening_balance,  # opening_balance same as initial balance
                account_data.get('linked_account_id'),
                account_data.get('number_ending'),
                account_data.get('card_endings')
            ))

            account_id = cursor.lastrowid

            # Create initial balance validation if requested (and not an investment account with 0 balance)
            create_validation = account_data.get('create_initial_validation', True)
            is_investment = account_data['account_type'] == 'investment'

            if create_validation and opening_date and not (is_investment and opening_balance == 0):
                validation_data = {
                    'account_id': account_id,
                    'validation_date': opening_date,
                    'system_balance': opening_balance,
                    'actual_balance': opening_balance,
                    'notes': 'Initial opening balance checkpoint'
                }
                # On this connection: a second one would wait on the write lock
                # this one holds, until the timeout turned it into a failure.
                self._insert_balance_validation(cursor, validation_data)
                logger.info(f"Created initial balance validation checkpoint for account {account_id}: {opening_balance}")

            logger.info(f"Added account: {account_name} with opening balance: {opening_balance}")
            return account_id

    def update_account(self, account_id: int, updates: Dict[str, Any]) -> bool:
        """Update an existing account.

        The balance is not one of the columns: it is the opening balance plus
        the transactions, kept up to date by every transaction write. Setting it
        here wrote back whatever the edit form had loaded, undoing anything
        saved in between. The currency cannot change once the account has
        transactions, which are amounts in it. A new opening date or balance
        changes what the balance should be, so the account is worked out again
        from its ledger.

        Raises:
            ValueError: on a column that cannot be set, or a currency in use
        """
        ALLOWED_COLUMNS = {
            'name', 'account_type', 'currency', 'bank_id',
            'owner_id', 'opening_date', 'opening_balance', 'linked_account_id',
            'number_ending', 'card_endings'
        }
        invalid = set(updates) - ALLOWED_COLUMNS
        if invalid:
            raise ValueError(f"Invalid columns for accounts update: {invalid}")
        if not updates:
            return False

        with self.db_connection(commit=True) as conn:
            cursor = conn.cursor()
            current = cursor.execute(
                f"SELECT a.*, {_ACCOUNT_USE} AS used FROM accounts a WHERE a.id = ?",
                (account_id,)).fetchone()
            if not current:
                return False
            if updates.get('currency', current['currency']) != current['currency'] and current['used']:
                raise ValueError(
                    f"This account already has transactions in {current['currency']}: "
                    f"its currency cannot change")

            cursor.execute(
                f"UPDATE accounts SET {', '.join(f'{k} = ?' for k in updates)} WHERE id = ?",
                list(updates.values()) + [account_id])
            if any(k in updates and updates[k] != current[k]
                   for k in ('opening_date', 'opening_balance')):
                self._rebuild_account_balance(cursor, account_id)
        logger.info(f"Updated accounts {account_id}: {list(updates)}")
        return True

    def _rebuild_account_balance(self, cursor, account_id: int) -> None:
        """One account's balance worked out again from its ledger.

        Rows dated before the opening date are flagged historical (left out of
        the balance, which the opening balance already covers) and the others
        unflagged, so the flags agree with the new date. An investment account
        with holdings keeps its market value.
        """
        cursor.execute("""
            UPDATE transactions
               SET is_historical = CASE
                       WHEN transaction_date < (SELECT opening_date FROM accounts WHERE id = ?)
                       THEN 1 ELSE 0 END
             WHERE account_id = ?
        """, (account_id, account_id))
        account_type = cursor.execute(
            "SELECT account_type FROM accounts WHERE id = ?", (account_id,)).fetchone()[0]
        if account_type == 'investment':
            self._sync_investment_account_balance(cursor, account_id)
        else:
            cursor.execute(f"""
                UPDATE accounts SET balance = (SELECT {_REBUILT_BALANCE} FROM accounts a WHERE a.id = ?)
                 WHERE id = ?
            """, (account_id, account_id))

    def delete_account(self, account_id: int) -> bool:
        """Delete an account if it has no transactions."""
        with self.db_connection(commit=True) as conn:
            cursor = conn.cursor()
        
            # Check if account has transactions
            cursor.execute("SELECT COUNT(*) FROM transactions WHERE account_id = ?", (account_id,))
            if cursor.fetchone()[0] > 0:
                return False
        
            cursor.execute("DELETE FROM accounts WHERE id = ?", (account_id,))
            success = cursor.rowcount > 0
            return success

    def recalculate_all_balances(self) -> Dict[str, int]:
        """
        Recalculate all account balances from scratch based on confirmed transactions.

        This method:
        1. Resets each account to its opening_balance
        2. Processes all non-historical confirmed transactions in chronological order
        3. Updates the current balance

        Historical transactions (before opening_date) are ignored.

        Returns:
            Dictionary with statistics: {'accounts_updated': int, 'transactions_processed': int, 'historical_skipped': int}
        """
        # Resets every balance then replays the whole ledger. Doing that in
        # one transaction matters more here than anywhere else: a failure
        # part-way through would leave accounts reset to their opening
        # balance with only some transactions re-applied.
        with self.db_connection(commit=True) as conn:
            cursor = conn.cursor()

            # Get all accounts with their opening balances and dates
            cursor.execute("SELECT id, opening_balance, opening_date FROM accounts")
            accounts = cursor.fetchall()
            account_opening_dates = {acc['id']: acc['opening_date'] for acc in accounts}

            # Reset all account balances to their opening_balance
            for acc in accounts:
                opening_bal = acc['opening_balance'] if acc['opening_balance'] is not None else 0
                cursor.execute("UPDATE accounts SET balance = ? WHERE id = ?", (opening_bal, acc['id']))
                logger.info(f"Reset account {acc['id']} to opening balance: {opening_bal}")

            logger.info(f"Reset {len(accounts)} account balances to their opening balances")

            # Get all confirmed transactions ordered by date
            cursor.execute("""
                SELECT t.id, t.account_id, t.amount, t.is_transfer, t.transfer_account_id,
                       t.is_historical, t.transaction_date, t.linked_transfer_id, tt.category
                FROM transactions t
                JOIN transaction_types tt ON t.type_id = tt.id
                WHERE t.confirmed = 1
                ORDER BY t.transaction_date ASC, t.created_at ASC
            """)
            transactions = cursor.fetchall()

            transactions_processed = 0
            historical_skipped = 0
            processed_transfers = set()  # Track processed same-currency transfers

            for trans in transactions:
                trans_dict = dict(trans)

                # Skip historical transactions (they don't affect balance)
                if trans_dict.get('is_historical', False):
                    historical_skipped += 1
                    continue

                # Skip transactions that occur before the account's opening date
                account_id = trans_dict['account_id']
                account_opening_date = account_opening_dates.get(account_id)
                if account_opening_date and trans_dict['transaction_date'] < account_opening_date:
                    historical_skipped += 1
                    logger.info(f"Skipping transaction {trans_dict['id']} dated {trans_dict['transaction_date']} for account {account_id} - before opening date {account_opening_date}")
                    continue

                # Update primary account balance
                # All amounts are already correctly signed:
                # - Income: positive
                # - Expense: negative
                # - Transfer: negative (money leaving source account)
                self._update_account_balance(
                    cursor,
                    trans_dict['account_id'],
                    trans_dict['amount'],
                    trans_dict['category']
                )

                # Handle old-style single-entry transfers (update destination account too)
                # For double-entry transfers (linked_transfer_id set), the mirror transaction
                # already handles the destination side, so we skip this.
                if (trans_dict['is_transfer'] and trans_dict['transfer_account_id']
                        and trans_dict['category'] == 'transfer'
                        and not trans_dict.get('linked_transfer_id')):
                    amount = abs(trans_dict['amount'])  # Use absolute value for destination
                    trans_id = trans_dict['id']

                    # For same-currency transfers, check if it's already been processed
                    # (to avoid double-counting when both source and dest transactions exist)
                    # Also ensure we don't process historical transfers
                    if amount > 0 and trans_id not in processed_transfers and not trans_dict.get('is_historical', False):
                        # Check if transfer transaction is before destination account's opening date
                        dest_account_id = trans_dict['transfer_account_id']
                        dest_opening_date = account_opening_dates.get(dest_account_id)
                        if dest_opening_date and trans_dict['transaction_date'] < dest_opening_date:
                            logger.info(f"Skipping transfer to account {dest_account_id} dated {trans_dict['transaction_date']} - before opening date {dest_opening_date}")
                        else:
                            self._update_account_balance(cursor, trans_dict['transfer_account_id'], amount, 'transfer')
                            processed_transfers.add(trans_id)

                transactions_processed += 1

            # The ledger is the authority, to the cent. Replaying it rounds at every
            # step, which leaves old rows holding fractions of a cent a few cents
            # away from their own total.
            # Flagged rows stay out, as in the replay: re-counting them changes a
            # balance by whole amounts, which only the Data check repair may do.
            cursor.execute(f"""
                UPDATE accounts SET balance = (
                    SELECT {_REBUILT_BALANCE} FROM accounts a WHERE a.id = accounts.id)
                 WHERE account_type != 'investment'
                    OR (id IN ({_HOLDINGLESS_INVESTMENT_ACCOUNTS})
                        AND statement_date IS NULL)
            """)

            # Investment accounts with holdings carry no transactions of their
            # own — their balance is the portfolio, so replaying the ledger alone
            # would leave them at their opening balance. Re-price them once the
            # replay ends (those without holdings keep their ledger balance).
            investment_accounts = self._sync_all_investment_account_balances(cursor)

            logger.info(f"Recalculated balances for {len(accounts)} accounts "
                        f"({investment_accounts} investment account(s) re-valued)")
            logger.info(f"Processed {transactions_processed} transactions, skipped {historical_skipped} historical transactions")

            return {
                'accounts_updated': len(accounts),
                'transactions_processed': transactions_processed,
                'historical_skipped': historical_skipped
            }

    def add_balance_validation(self, validation_data: Dict[str, Any]) -> int:
        """
        Record a balance validation/check for an account.

        Args:
            validation_data: Dict with keys:
                - account_id: int
                - validation_date: str (ISO format date)
                - system_balance: float (current balance in app)
                - actual_balance: float (real balance from bank)
                - notes: str (optional)

        Returns:
            validation_id: int
        """
        with self.db_connection(commit=True) as conn:
            return self._insert_balance_validation(conn.cursor(), validation_data)

    def _insert_balance_validation(self, cursor, validation_data: Dict[str, Any]) -> int:
        """Body of add_balance_validation, running inside a managed connection."""
        system_balance = validation_data['system_balance']
        actual_balance = validation_data['actual_balance']
        difference = actual_balance - system_balance
        is_match = abs(difference) < 0.01  # Match if difference is less than 1 cent

        cursor.execute("""
            INSERT INTO balance_validations
            (account_id, validation_date, system_balance, actual_balance, difference, is_match, notes)
            VALUES (?, ?, ?, ?, ?, ?, ?)
        """, (
            validation_data['account_id'],
            validation_data['validation_date'],
            system_balance,
            actual_balance,
            difference,
            is_match,
            validation_data.get('notes', '')
        ))

        validation_id = cursor.lastrowid

        if is_match:
            logger.info(f"Balance validation {validation_id}: Match! Account {validation_data['account_id']}")
        else:
            logger.warning(f"Balance validation {validation_id}: Mismatch! Account {validation_data['account_id']}, Difference: {difference}")

        return validation_id

    def recalculate_account_balance(self, account_id: int) -> Dict[str, Any]:
        """Rebuild one account's balance from its own ledger.

        The global recalculation touches every account, which is a blunt answer
        to "this one account is off by 12 euros". Returns what changed so the
        caller can say whether it actually resolved anything.
        """
        with self.db_connection(commit=True) as conn:
            cursor = conn.cursor()
            cursor.execute(
                "SELECT account_type, balance, COALESCE(opening_balance, 0) AS opening, "
                "opening_date FROM accounts WHERE id = ?", (account_id,))
            account = cursor.fetchone()
            if not account:
                raise ValueError(f"Account {account_id} not found")

            before = round(account['balance'] or 0, 2)

            if account['account_type'] == 'investment':
                # Not a running total of transactions — it is the portfolio.
                self._sync_investment_account_balance(cursor, account_id)
            else:
                cursor.execute("""
                    SELECT COALESCE(SUM(amount), 0) AS total
                      FROM transactions
                     WHERE account_id = ? AND confirmed = 1
                       AND (? IS NULL OR transaction_date >= ?)
                """, (account_id, account['opening_date'], account['opening_date']))
                ledger = cursor.fetchone()['total']
                cursor.execute("UPDATE accounts SET balance = ROUND(?, 2) WHERE id = ?",
                               (account['opening'] + ledger, account_id))

            cursor.execute("SELECT balance FROM accounts WHERE id = ?", (account_id,))
            after = round(cursor.fetchone()['balance'], 2)

        logger.info(f"Recalculated account {account_id}: {before} -> {after}")
        return {'account_id': account_id, 'previous_balance': before,
                'new_balance': after, 'adjustment': round(after - before, 2)}

    def get_balance_validations(self, account_id: int, limit: int = 10) -> List[Dict[str, Any]]:
        """
        Get balance validation history for an account.

        Args:
            account_id: Account ID
            limit: Maximum number of validations to return (default 10)

        Returns:
            List of validation records, most recent first
        """
        with self.db_connection(commit=False) as conn:
            cursor = conn.cursor()

            cursor.execute("""
                SELECT bv.*, a.name as account_name, a.currency
                FROM balance_validations bv
                JOIN accounts a ON bv.account_id = a.id
                WHERE bv.account_id = ?
                ORDER BY bv.validation_date DESC, bv.created_at DESC
                LIMIT ?
            """, (account_id, limit))

            rows = cursor.fetchall()

            return [dict(row) for row in rows]

    def latest_matching_validation(self, account_id: int) -> Optional[Dict[str, Any]]:
        """The last check where the app agreed with the bank: the stamp a bank
        statement import starts after."""
        with self.db_connection(commit=False) as conn:
            row = conn.execute("""
                SELECT * FROM balance_validations
                 WHERE account_id = ? AND is_match = 1
                 ORDER BY validation_date DESC, created_at DESC
                 LIMIT 1
            """, (account_id,)).fetchone()
        return dict(row) if row else None

    def ledger_balance_on(self, account_id: int, day: str) -> Optional[float]:
        """The account's balance at the end of `day`, by the ledger's rules
        (`_LEDGER_BALANCE`): opening balance plus the confirmed rows from the
        opening date up to that day."""
        with self.db_connection(commit=False) as conn:
            row = conn.execute(f"SELECT {_LEDGER_BALANCE_ON} AS balance FROM accounts a WHERE a.id = ?",
                               (day, day, account_id)).fetchone()
        return row['balance'] if row else None

    def ledger_changes_by_day(self, account_id: int, after: str, until: str) -> Dict[str, float]:
        """What the ledger rows change on each day after `after` up to `until`,
        by the same rules as ledger_balance_on."""
        with self.db_connection(commit=False) as conn:
            rows = conn.execute("""
                SELECT day, ROUND(SUM(amount), 2) AS amount FROM (
                    SELECT t.transaction_date AS day, t.amount
                      FROM transactions t JOIN accounts a ON a.id = t.account_id
                     WHERE t.account_id = ? AND t.confirmed = 1
                       AND (a.opening_date IS NULL OR t.transaction_date >= a.opening_date)
                    UNION ALL
                    SELECT t.transaction_date, ABS(t.amount)
                      FROM transactions t JOIN accounts a ON a.id = t.transfer_account_id
                     WHERE t.transfer_account_id = ? AND t.is_transfer = 1
                       AND t.confirmed = 1 AND t.linked_transfer_id IS NULL
                       AND COALESCE(t.is_historical, 0) = 0
                       AND (a.opening_date IS NULL OR t.transaction_date >= a.opening_date)
                )
                 WHERE day > ? AND day <= ?
                 GROUP BY day
            """, (account_id, account_id, after, until)).fetchall()
        return {r['day']: r['amount'] for r in rows}

    def linked_investment_holdings(self, cash_account_id: int) -> List[Dict[str, Any]]:
        """Holdings of the investment accounts whose trades are paid from this
        account (`accounts.linked_account_id`), with their security's ISIN and name."""
        with self.db_connection(commit=False) as conn:
            rows = conn.execute("""
                SELECT h.id AS holding_id, h.account_id, a.name AS account_name,
                       COALESCE(NULLIF(TRIM(h.isin), ''), s.isin) AS isin,
                       s.name AS name, s.symbol AS symbol, h.quantity
                  FROM investment_holdings h
                  JOIN accounts a ON a.id = h.account_id
                  LEFT JOIN securities s ON s.id = h.security_id
                 WHERE a.linked_account_id = ?
                 ORDER BY h.id
            """, (cash_account_id,)).fetchall()
        return [dict(r) for r in rows]

    def trades_of_rows(self, row_ids: List[int]) -> Dict[int, Dict[str, Any]]:
        """For the cash rows of trades among `row_ids`: the trade, its type and
        date, and the investment account it is in."""
        if not row_ids:
            return {}
        marks = ','.join('?' * len(row_ids))
        with self.db_connection(commit=False) as conn:
            rows = conn.execute(f"""
                SELECT it.linked_transaction_id AS row_id, it.id AS trade_id,
                       it.transaction_type AS trade_type, it.transaction_date AS trade_date,
                       h.account_id AS investment_account_id, a.name AS investment_account_name
                  FROM investment_transactions it
                  JOIN investment_holdings h ON h.id = it.holding_id
                  JOIN accounts a ON a.id = h.account_id
                 WHERE it.linked_transaction_id IN ({marks})
            """, tuple(row_ids)).fetchall()
        return {r['row_id']: dict(r) for r in rows}

    def shares_traded(self, holding_ids: List[int], start: str, end: str) -> Dict[int, Dict[str, float]]:
        """Shares bought (+) and sold (-) per holding between two dates, with the
        number of trades."""
        if not holding_ids:
            return {}
        marks = ','.join('?' * len(holding_ids))
        with self.db_connection(commit=False) as conn:
            rows = conn.execute(f"""
                SELECT holding_id,
                       SUM(CASE transaction_type WHEN 'buy' THEN shares
                                                 WHEN 'sell' THEN -shares ELSE 0 END) AS shares,
                       SUM(CASE WHEN transaction_type IN ('buy', 'sell') THEN 1 ELSE 0 END) AS trades
                  FROM investment_transactions
                 WHERE holding_id IN ({marks}) AND transaction_date BETWEEN ? AND ?
                 GROUP BY holding_id
            """, (*holding_ids, start, end)).fetchall()
        return {r['holding_id']: {'shares': r['shares'] or 0.0, 'trades': r['trades'] or 0}
                for r in rows}

    def get_latest_balance_validation(self, account_id: int) -> Optional[Dict[str, Any]]:
        """
        Get the most recent balance validation for an account.

        Args:
            account_id: Account ID

        Returns:
            Validation record dict or None if no validations exist
        """
        validations = self.get_balance_validations(account_id, limit=1)
        return validations[0] if validations else None
