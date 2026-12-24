"""FinanceDatabase methods: transactions."""
from typing import Optional, List, Dict, Any
import logging
from datetime import datetime
import json
from utils import cents_searched, fold, normalise_recipient
from finance_db.base import DatabaseError
from finance_db.sql import FLOW_CLAUSES, _APP_OWNED_SUBTYPE_IDS, _BOND_COST_PRICE, _HOLDINGLESS_INVESTMENT_ACCOUNTS, _LATEST_BUY_PRICE, _LEDGER_BALANCE, _LOAN_PAYMENT_ROW_IDS, _LOCKED_ROW_COLUMNS, _TRADE_ROW_IDS, OCCASIONS

logger = logging.getLogger(__name__)


def _filter_sql(filters: Optional[Dict[str, Any]]):
    """The WHERE conditions of the transaction list, its count and its summary,
    for `t` (transactions) joined to `a` (its account): one place, so the three
    always describe the same lines."""
    query, params = "", []
    if not filters:
        return query, params
    if 'account_id' in filters:
        query += " AND t.account_id = ?"
        params.append(filters['account_id'])
    if 'account_with_trades' in filters:
        # The Transactions page: an investment account's trades are booked on
        # its linked bank account, so they are shown with it as well.
        # Its account fees too, booked on that linked account (as the report counts them).
        # shortcut: a bank account linked to two investment accounts shows its fees in both.
        query += (f" AND (t.account_id = ? OR t.id IN ({_TRADE_ROW_IDS} AND holding_id IN"
                  " (SELECT id FROM investment_holdings WHERE account_id = ?))"
                  " OR (t.account_id = (SELECT linked_account_id FROM accounts WHERE id = ?)"
                  "     AND t.subtype_id IN (SELECT ts.id FROM transaction_subtypes ts"
                  "       JOIN transaction_types tt ON tt.id = ts.type_id"
                  "      WHERE tt.name = 'Investments' AND ts.name = 'Account Fees')))")
        params += [filters['account_with_trades']] * 3
    if 'start_date' in filters:
        query += " AND t.transaction_date >= ?"
        params.append(filters['start_date'])
    if 'end_date' in filters:
        query += " AND t.transaction_date <= ?"
        params.append(filters['end_date'])
    if 'type_id' in filters:
        # The household "Debt" category also shows every loan payment, both
        # its rows (filed under Debt Interest and Debt Principal), as the Debt
        # budget counts them (2.67.0: picking Debt found none of them).
        query += f""" AND (t.type_id = ? OR (t.id IN ({_LOAN_PAYMENT_ROW_IDS})
                     AND ? IN (SELECT id FROM transaction_types
                                WHERE name = 'Debt' AND category = 'expense')))"""
        params += [filters['type_id'], filters['type_id']]
    if 'subtype_id' in filters:
        query += " AND t.subtype_id = ?"
        params.append(filters['subtype_id'])
    if 'destinataire' in filters:
        # Case-insensitive and partial: the field invites free text but
        # matched exactly, so typing "carref" found nothing and
        # "CARREFOUR" and "Carrefour" behaved as different payees.
        query += " AND LOWER(t.destinataire) LIKE LOWER(?)"
        params.append(f"%{filters['destinataire']}%")
    if 'search' in filters:
        # The search box: the shop, the note or the amount.
        wanted = fold(filters['search'])
        found = "INSTR(FOLD(t.destinataire), ?) OR INSTR(FOLD(t.description), ?)"
        params += [wanted, wanted]
        cents = cents_searched(filters['search'])
        if cents:
            found += " OR CAST(ROUND(ABS(t.amount) * 100) AS INTEGER) BETWEEN ? AND ?"
            params += cents
        query += f" AND ({found})"
    if 'tags' in filters:
        query += " AND t.tags LIKE ?"
        params.append(f"%{filters['tags']}%")
    if 'occasion' in filters:
        # 'usual' = no occasion; 'exceptional' = any of them.
        if filters['occasion'] == 'usual':
            query += " AND t.occasion IS NULL"
        elif filters['occasion'] == 'exceptional':
            query += " AND t.occasion IS NOT NULL"
        else:
            query += " AND t.occasion = ?"
            params.append(filters['occasion'])
    if 'flow' in filters:
        query += f" AND ({FLOW_CLAUSES[filters['flow']]})"
    if 'owner_id' in filters:
        query += " AND COALESCE(t.owner_id, a.owner_id) = ?"
        params.append(filters['owner_id'])
    if 'transfer_account_id' in filters:
        query += " AND t.transfer_account_id = ?"
        params.append(filters['transfer_account_id'])
    if filters.get('trades_only'):
        query += f" AND t.id IN ({_TRADE_ROW_IDS})"
    if 'holding_id' in filters:
        query += f" AND t.id IN ({_TRADE_ROW_IDS} AND holding_id = ?)"
        params.append(filters['holding_id'])
    return query, params


class TransactionsMixin:
    # ==================== TRANSACTIONS ====================

    def _update_account_balance(self, cursor, account_id: int, amount: float, transaction_category: str) -> None:
        """
        Helper method to update account balance based on transaction.

        Args:
            cursor: Database cursor
            account_id: Account to update
            amount: Transaction amount (already signed: negative for expenses, positive for income)
            transaction_category: 'income', 'expense', or 'transfer'
        """
        if transaction_category not in ('income', 'expense', 'transfer'):
            return

        # The amount already carries its sign for all three categories, so the
        # update is the same in each case: add it.
        #
        # ROUND to 2 decimals keeps the running counter on exact cent values.
        # Float error alone is tiny — measured at ~5e-9 EUR over 4000 writes, so
        # it would take billions of operations to reach a single cent — but
        # rounding means any non-zero difference between this counter and the
        # ledger is a logic bug rather than accumulated noise, which is what
        # makes verify_balances() a usable signal.
        cursor.execute("""
            UPDATE accounts
            SET balance = ROUND(balance + ?, 2)
            WHERE id = ?
        """, (amount, account_id))

        logger.debug(f"Updated balance for account {account_id}: {transaction_category} {amount}")

    # ── Statement values ─────────────────────────────────────────────────
    #
    # A savings contract (a fonds euros, a gold savings plan) has no market
    # price: its provider says what it is worth. That value is typed now and
    # then with its date; until the next one, what was paid in since is added
    # to it, so a monthly payment counts the day it is made. Before the first
    # statement, the usual rule applies (what was paid). Every valuation goes
    # through these two: the balance, the net worth trend, the holdings list,
    # portfolio.py.

    @staticmethod
    def _statement_applies(row, on: str) -> bool:
        return (row['statement_value'] is not None and row['statement_date'] is not None
                and row['statement_date'] <= on)

    def _holding_statement_value(self, cursor, holding, on: str) -> Optional[float]:
        """A holding's statement value plus what was paid into it after that
        date, up to `on` (sales taken off); None without a statement by then."""
        if not self._statement_applies(holding, on):
            return None
        since = cursor.execute("""
            SELECT COALESCE(SUM(CASE
                       WHEN transaction_type = 'buy'  THEN total_amount + COALESCE(fees, 0)
                       WHEN transaction_type = 'sell' THEN -total_amount
                       ELSE 0 END), 0)
              FROM investment_transactions
             WHERE holding_id = ? AND transaction_date > ? AND transaction_date <= ?
        """, (holding['id'], holding['statement_date'], on)).fetchone()[0]
        return holding['statement_value'] + since

    def _account_statement_value(self, cursor, account, on: str) -> Optional[float]:
        """An account without holdings: its statement value plus its ledger rows
        (the transfers in, less any out) after that date, up to `on`."""
        if not self._statement_applies(account, on):
            return None
        since = cursor.execute("""
            SELECT COALESCE(SUM(amount), 0) FROM transactions
             WHERE account_id = ? AND confirmed = 1
               AND transaction_date > ? AND transaction_date <= ?
        """, (account['id'], account['statement_date'], on)).fetchone()[0]
        return account['statement_value'] + since

    def set_holding_statement(self, holding_id: int, value: Optional[float],
                              on: Optional[str]) -> None:
        """Record (or, with None, clear) what a holding is worth on a date."""
        with self.db_connection(commit=True) as conn:
            cursor = conn.cursor()
            row = cursor.execute("SELECT account_id FROM investment_holdings WHERE id = ?",
                                 (holding_id,)).fetchone()
            if not row:
                raise ValueError("Holding not found")
            cursor.execute("""UPDATE investment_holdings
                                 SET statement_value = ?, statement_date = ? WHERE id = ?""",
                           (value, on if value is not None else None, holding_id))
            self._sync_investment_account_balance(cursor, row['account_id'])

    def set_account_statement(self, account_id: int, value: Optional[float],
                              on: Optional[str]) -> None:
        """Record (or, with None, clear) what an investment account without
        holdings is worth on a date."""
        with self.db_connection(commit=True) as conn:
            cursor = conn.cursor()
            row = cursor.execute("SELECT account_type FROM accounts WHERE id = ?",
                                 (account_id,)).fetchone()
            if not row:
                raise ValueError("Account not found")
            if row['account_type'] != 'investment':
                raise ValueError("Only an investment account takes a value from a statement")
            if cursor.execute("SELECT 1 FROM investment_holdings WHERE account_id = ? LIMIT 1",
                              (account_id,)).fetchone():
                raise ValueError("This account holds securities: give the value of the holding instead")
            cursor.execute("UPDATE accounts SET statement_value = ?, statement_date = ? WHERE id = ?",
                           (value, on if value is not None else None, account_id))
            self._sync_investment_account_balance(cursor, account_id)

    def _sync_investment_account_balance(self, cursor, account_id: int) -> None:
        """Set an investment account's balance to the market value it holds.

        Trades move cash on the *linked* account, never on this one, so this
        balance is not a running total of transactions — it is the portfolio,
        priced. Anything else leaves net worth blind to what you own.

        Holdings priced in another currency are converted at today's rate: a
        position's value is a present-day figure, so a present-day rate is the
        right one.
        """
        cursor.execute(
            "SELECT id, account_type, currency, statement_value, statement_date"
            " FROM accounts WHERE id = ?", (account_id,)
        )
        account = cursor.fetchone()
        if not account or account['account_type'] != 'investment':
            return
        today = datetime.now().date().isoformat()

        # Quantity and price follow the same rules as get_investment_holdings():
        # the stored columns are only trusted when set, otherwise both are derived
        # from the trades. A position with no quoted price is valued at its
        # latest purchase price (_LAST_BUY_PRICE) — better than valuing it at
        # zero, which is what made a fresh purchase vanish from net worth.
        cursor.execute(f"""
            SELECT
                CASE WHEN h.quantity IS NOT NULL AND h.quantity > 0 THEN h.quantity
                     ELSE COALESCE(SUM(CASE
                              WHEN t.transaction_type = 'buy'  THEN t.shares
                              WHEN t.transaction_type = 'sell' THEN -t.shares
                              ELSE 0 END), 0)
                END AS quantity,
                CASE WHEN h.current_price IS NOT NULL AND h.current_price > 0
                     THEN h.current_price
                     WHEN s.investment_type = 'bond'
                     THEN COALESCE({_BOND_COST_PRICE.format(t="t")}, h.average_cost, 0)
                     ELSE COALESCE({_LATEST_BUY_PRICE}, h.average_cost, 0)
                END AS price,
                COALESCE(h.currency, s.currency) AS currency,
                h.id, h.statement_value, h.statement_date
            FROM investment_holdings h
            JOIN securities s ON h.security_id = s.id
            LEFT JOIN investment_transactions t ON t.holding_id = h.id
            WHERE h.account_id = ?
            GROUP BY h.id
        """, (account_id,))
        holdings = cursor.fetchall()

        if not holdings:
            # Nothing to price — a gold account fed by transfers, say. Its
            # balance is what went in and out, which market value would zero,
            # or what its provider last said it is worth plus the payments since.
            balance = self._account_statement_value(cursor, account, today)
            if balance is None:
                balance = cursor.execute(
                    f"SELECT {_LEDGER_BALANCE} FROM accounts a WHERE a.id = ?",
                    (account_id,)).fetchone()[0]
            cursor.execute("UPDATE accounts SET balance = ? WHERE id = ?", (balance, account_id))
            logger.debug(f"Investment account {account_id} has no holdings; ledger balance {balance:.2f}")
            return

        rates = self.get_exchange_rates_map()
        total = 0.0
        for holding in holdings:
            value = self._holding_statement_value(cursor, holding, today)
            if value is None:
                value = (holding['quantity'] or 0) * (holding['price'] or 0)
            if value:
                total += self.convert_with_rates(
                    value, holding['currency'], account['currency'], rates)

        cursor.execute(
            "UPDATE accounts SET balance = ROUND(?, 2) WHERE id = ?", (total, account_id)
        )
        logger.debug(f"Investment account {account_id} valued at {total:.2f}")

    def _sync_all_investment_account_balances(self, cursor) -> int:
        """Re-value every investment account. Used after a full rebuild."""
        cursor.execute("SELECT id FROM accounts WHERE account_type = 'investment'")
        account_ids = [row['id'] for row in cursor.fetchall()]
        for account_id in account_ids:
            self._sync_investment_account_balance(cursor, account_id)
        return len(account_ids)

    def find_stale_historical_flags(self) -> List[Dict[str, Any]]:
        """Transactions flagged historical that are not.

        is_historical is set once, at insert, by comparing the date to the
        account's opening date. Change the opening date afterwards — or import a
        row before it is set — and the flag stays wrong for good.

        It matters because the two ways a balance is produced disagree about it:
        the incremental update skips a transaction on the flag, while
        recalculate_all_balances() and verify_balances() judge by the date. A
        stale flag therefore shows up as drift that no edit explains.
        """
        with self.db_connection(commit=False) as conn:
            rows = conn.execute("""
                SELECT t.id, t.account_id, a.name AS account_name, a.opening_date,
                       t.transaction_date, t.amount, t.destinataire, t.description
                  FROM transactions t
                  JOIN accounts a ON a.id = t.account_id
                 WHERE COALESCE(t.is_historical, 0) = 1
                   AND a.opening_date IS NOT NULL
                   AND t.transaction_date >= a.opening_date
                 ORDER BY a.name, t.transaction_date
            """).fetchall()
        return [dict(row) for row in rows]

    def clear_stale_historical_flags(self) -> int:
        """Unset the flag where the date says the transaction is not historical.

        Balances are left alone: run a recalculation afterwards, which is the
        authority anyway.
        """
        with self.db_connection(commit=True) as conn:
            cleared = conn.execute("""
                UPDATE transactions
                   SET is_historical = 0
                 WHERE COALESCE(is_historical, 0) = 1
                   AND account_id IN (SELECT id FROM accounts WHERE opening_date IS NOT NULL)
                   AND transaction_date >= (
                        SELECT opening_date FROM accounts WHERE id = transactions.account_id)
            """).rowcount
        if cleared:
            logger.info(f"Cleared {cleared} stale historical flag(s)")
        return cleared

    def verify_balances(self) -> List[Dict[str, Any]]:
        """Compare each account's stored balance against its own ledger.

        The stored balance is a running counter mutated on every write, so a bug
        in any of those writes leaves a permanent discrepancy. This reports them
        instead of waiting for someone to notice an implausible total.

        Uses the same rules as recalculate_all_balances(): confirmed transactions
        only, and nothing dated before the account's opening date.

        Returns one entry per drifting account; an empty list means all agree.
        """
        with self.db_connection(commit=False) as conn:
            rows = conn.execute(f"""
                SELECT
                    a.id,
                    a.name,
                    a.currency,
                    ROUND(COALESCE(a.balance, 0), 2) AS stored,
                    {_LEDGER_BALANCE} AS derived
                FROM accounts a
                -- Investment accounts with holdings are excluded: their balance
                -- is the market value of what they hold, not a sum of
                -- transactions, so this comparison would flag every one of them.
                -- So are those valued from a statement: worth what the
                -- provider said, plus the payments since.
                WHERE a.account_type != 'investment'
                   OR (a.id IN ({_HOLDINGLESS_INVESTMENT_ACCOUNTS})
                       AND a.statement_date IS NULL)
                ORDER BY a.name
            """).fetchall()

        return [
            {
                'account_id': row['id'],
                'name': row['name'],
                'currency': row['currency'],
                'stored_balance': row['stored'],
                'ledger_balance': row['derived'],
                'difference': round(row['stored'] - row['derived'], 2),
            }
            for row in rows
            if round(row['stored'] - row['derived'], 2) != 0
        ]

    def add_transaction(self, transaction_data: Dict[str, Any]) -> int:
        """
        Add a new transaction.

        Transactions dated before the account's opening_date are marked as historical
        and do not affect the account balance.
        """
        with self.db_connection(commit=True) as conn:
            return self.add_transaction_in(conn, transaction_data)

    def add_transaction_in(self, conn, transaction_data: Dict[str, Any]) -> int:
        """Body of add_transaction, running inside a managed connection.

        A transfer writes two rows and touches two balances; all of it has to
        commit together or not at all.
        """
        cursor = conn.cursor()

        # Check if transaction is historical (before account opening date)
        cursor.execute("SELECT opening_date FROM accounts WHERE id = ?", (transaction_data['account_id'],))
        account = cursor.fetchone()

        is_historical = False
        if account and account['opening_date']:
            transaction_date = transaction_data['transaction_date']
            opening_date = account['opening_date']
            is_historical = transaction_date < opening_date
            if is_historical:
                logger.info(f"Transaction dated {transaction_date} is before account opening {opening_date} - marking as historical")

        # A typed payee takes the spelling the recipient catalogue already has,
        # so "LIDL" is filed under "Lidl". Transfers and debt payments carry an
        # account or creditor name and keep theirs.
        if (transaction_data.get('is_transfer') or transaction_data.get('transfer_account_id')
                or transaction_data.get('linked_transfer_id')
                or transaction_data.get('keep_recipient_spelling')):
            destinataire = normalise_recipient(transaction_data['destinataire'])
        else:
            destinataire = self._recipient_spelling(cursor, transaction_data['destinataire'])

        # Check for potential duplicates
        cursor.execute("""
            SELECT id FROM transactions
            WHERE account_id = ? AND transaction_date = ? AND amount = ? AND destinataire = ?
            AND created_at > datetime('now', '-5 minutes')
        """, (
            transaction_data['account_id'],
            transaction_data['transaction_date'],
            transaction_data['amount'],
            destinataire
        ))

        duplicate = cursor.fetchone()
        is_duplicate = bool(duplicate)

        cursor.execute("""
            INSERT INTO transactions
            (account_id, transaction_date, due_date, amount, currency, description,
             destinataire, type_id, subtype_id, tags, transfer_account_id,
             is_transfer, linked_transfer_id, is_duplicate_flag, recurring_template_id, confirmed, is_historical, transfer_amount, owner_id,
             refund_of_id, occasion)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """, (
            transaction_data['account_id'],
            transaction_data['transaction_date'],
            transaction_data.get('due_date'),
            transaction_data['amount'],
            transaction_data['currency'],
            transaction_data.get('description', ''),
            destinataire,
            transaction_data['type_id'],
            transaction_data['subtype_id'],
            transaction_data.get('tags', ''),
            transaction_data.get('transfer_account_id'),
            transaction_data.get('is_transfer', False),
            transaction_data.get('linked_transfer_id'),
            is_duplicate,
            transaction_data.get('recurring_template_id'),
            transaction_data.get('confirmed', True),
            is_historical,
            transaction_data.get('transfer_amount'),
            transaction_data.get('owner_id'),
            transaction_data.get('refund_of_id'),
            transaction_data.get('occasion')
        ))

        transaction_id = cursor.lastrowid

        # Update account balance if transaction is confirmed AND not historical
        confirmed = transaction_data.get('confirmed', True)
        if confirmed and not is_historical:
            # Get transaction category
            cursor.execute("SELECT category FROM transaction_types WHERE id = ?", (transaction_data['type_id'],))
            category_row = cursor.fetchone()
            if category_row:
                category = category_row['category']

                # Update primary account balance
                self._update_account_balance(
                    cursor,
                    transaction_data['account_id'],
                    transaction_data['amount'],
                    category
                )

                # Handle transfers: create mirror transaction in destination account
                is_transfer = transaction_data.get('is_transfer', False)
                transfer_account_id = transaction_data.get('transfer_account_id')
                transfer_amount = transaction_data.get('transfer_amount')
                # Only create mirror if this is not already a mirror (no linked_transfer_id set)
                is_mirror = transaction_data.get('linked_transfer_id') is not None

                if is_transfer and transfer_account_id and category == 'transfer' and not is_mirror:
                    # Determine the destination amount
                    source_amount = transaction_data['amount']

                    if transfer_amount is not None:
                        destination_amount = abs(transfer_amount)
                    else:
                        destination_amount = abs(source_amount)

                    # Get destination account info
                    cursor.execute("SELECT name, currency FROM accounts WHERE id = ?", (transfer_account_id,))
                    dest_account = cursor.fetchone()
                    dest_currency = dest_account['currency'] if dest_account else transaction_data['currency']

                    # Get source account name for the mirror's destinataire
                    cursor.execute("SELECT name FROM accounts WHERE id = ?", (transaction_data['account_id'],))
                    source_account = cursor.fetchone()
                    source_account_name = source_account['name'] if source_account else ''

                    # Create mirror transaction in destination account (positive amount = money arriving)
                    cursor.execute("""
                        INSERT INTO transactions
                        (account_id, transaction_date, due_date, amount, currency, description,
                         destinataire, type_id, subtype_id, tags, transfer_account_id,
                         is_transfer, linked_transfer_id, is_duplicate_flag, recurring_template_id,
                         confirmed, is_historical, transfer_amount)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """, (
                        transfer_account_id,
                        transaction_data['transaction_date'],
                        transaction_data.get('due_date'),
                        destination_amount,  # Positive: money arriving
                        dest_currency,
                        transaction_data.get('description', ''),
                        normalise_recipient(source_account_name),  # Destinataire = source account
                        transaction_data['type_id'],
                        transaction_data['subtype_id'],
                        transaction_data.get('tags', ''),
                        transaction_data['account_id'],  # Points back to source account
                        True,
                        transaction_id,  # Link to source transaction
                        False,
                        transaction_data.get('recurring_template_id'),
                        transaction_data.get('confirmed', True),
                        is_historical,
                        abs(source_amount) if transfer_amount is not None else None
                    ))

                    mirror_id = cursor.lastrowid

                    # Link source transaction to mirror
                    cursor.execute("UPDATE transactions SET linked_transfer_id = ? WHERE id = ?", (mirror_id, transaction_id))

                    # Update destination account balance
                    self._update_account_balance(cursor, transfer_account_id, destination_amount, 'transfer')
                    logger.info(f"Double-entry transfer: source={transaction_id} (account {transaction_data['account_id']}), mirror={mirror_id} (account {transfer_account_id})")

        if is_duplicate:
            logger.warning(f"Transaction {transaction_id} flagged as potential duplicate")
        else:
            logger.info(f"Added transaction {transaction_id}")

        return transaction_id

    def get_transactions(self, filters: Optional[Dict[str, Any]] = None) -> List[Dict[str, Any]]:
        """Get transactions with optional filters."""
        with self.db_connection(commit=False) as conn:
            cursor = conn.cursor()

            query = """
                SELECT t.*,
                       tt.name as type_name, tt.category, tt.icon, tt.color,
                       ts.name as subtype_name,
                       a.name as account_name, a.account_type, a.currency as account_currency,
                       b.name as bank_name,
                       COALESCE(t.owner_id, a.owner_id) as effective_owner_id,
                       CASE
                           WHEN EXISTS (SELECT 1 FROM debt_payments dp
                                         WHERE t.id IN (dp.transaction_id, dp.principal_transaction_id)) THEN 'loan_payment'
                           WHEN EXISTS (SELECT 1 FROM investment_transactions it
                                         WHERE t.id IN (it.linked_transaction_id, it.gain_transaction_id)) THEN 'trade'
                           WHEN t.refund_of_id IS NOT NULL THEN 'refund'
                           WHEN t.linked_transfer_id IS NOT NULL OR COALESCE(t.is_transfer, 0) = 1 THEN 'transfer'
                       END as origin,
                       -- The trade a row belongs to: edited and deleted as a whole
                       -- from the Transactions page.
                       (SELECT it.id FROM investment_transactions it
                         WHERE t.id IN (it.linked_transaction_id, it.gain_transaction_id)
                         LIMIT 1) as trade_id,
                       -- The sending row of a transfer is written first, so it
                       -- has the lower id; the receiving row is edited from it.
                       CASE
                           WHEN t.linked_transfer_id IS NULL THEN NULL
                           WHEN t.linked_transfer_id < t.id THEN 'receiving'
                           ELSE 'sending'
                       END as transfer_side,
                       COALESCE(ot.name, o.name) as owner_name,
                       ta.name as transfer_account_name, ta.account_type as transfer_account_type,
                       tb.name as transfer_bank_name
                FROM transactions t
                JOIN transaction_types tt ON t.type_id = tt.id
                JOIN transaction_subtypes ts ON t.subtype_id = ts.id
                JOIN accounts a ON t.account_id = a.id
                LEFT JOIN banks b ON a.bank_id = b.id
                JOIN owners o ON a.owner_id = o.id
                LEFT JOIN owners ot ON t.owner_id = ot.id
                LEFT JOIN accounts ta ON t.transfer_account_id = ta.id
                LEFT JOIN banks tb ON ta.bank_id = tb.id
                WHERE 1=1
            """

            where, params = _filter_sql(filters)
            query += where

            query += " ORDER BY t.transaction_date DESC, t.created_at DESC"

            if filters:
                if 'limit' in filters:
                    query += " LIMIT ?"
                    params.append(filters['limit'])
                if 'offset' in filters:
                    query += " OFFSET ?"
                    params.append(filters['offset'])

            cursor.execute(query, params)
            rows = cursor.fetchall()

            return [dict(row) for row in rows]

    def count_transactions(self, filters: Optional[Dict[str, Any]] = None) -> int:
        """Count transactions matching filters (ignores limit/offset)."""
        with self.db_connection(commit=False) as conn:
            cursor = conn.cursor()

            query = "SELECT COUNT(*) FROM transactions t JOIN accounts a ON t.account_id = a.id WHERE 1=1"

            where, params = _filter_sql(filters)
            query += where

            cursor.execute(query, params)
            count = cursor.fetchone()[0]
            return count

    def set_occasion(self, transaction_ids: List[int], occasion: Optional[str]) -> int:
        """What these lines were for (a key of OCCASIONS, None = usual
        spending). Changes nothing else, so any line may take it."""
        if occasion is not None and occasion not in OCCASIONS:
            raise ValueError("Unknown occasion")
        if not transaction_ids:
            return 0
        with self.db_connection(commit=True) as conn:
            marks = ",".join("?" * len(transaction_ids))
            return conn.execute(f"UPDATE transactions SET occasion = ? WHERE id IN ({marks})",
                                [occasion, *transaction_ids]).rowcount

    def get_transaction(self, transaction_id: int) -> Optional[Dict[str, Any]]:
        """Get a single transaction by ID."""
        with self.db_connection(commit=False) as conn:
            cursor = conn.cursor()

            query = """
                SELECT t.*,
                       tt.name as type_name, tt.category, tt.icon, tt.color,
                       ts.name as subtype_name,
                       a.name as account_name, a.account_type, a.currency as account_currency,
                       b.name as bank_name,
                       COALESCE(t.owner_id, a.owner_id) as effective_owner_id,
                       CASE
                           WHEN EXISTS (SELECT 1 FROM debt_payments dp
                                         WHERE t.id IN (dp.transaction_id, dp.principal_transaction_id)) THEN 'loan_payment'
                           WHEN EXISTS (SELECT 1 FROM investment_transactions it
                                         WHERE t.id IN (it.linked_transaction_id, it.gain_transaction_id)) THEN 'trade'
                           WHEN t.refund_of_id IS NOT NULL THEN 'refund'
                           WHEN t.linked_transfer_id IS NOT NULL OR COALESCE(t.is_transfer, 0) = 1 THEN 'transfer'
                       END as origin,
                       -- The trade a row belongs to: edited and deleted as a whole
                       -- from the Transactions page.
                       (SELECT it.id FROM investment_transactions it
                         WHERE t.id IN (it.linked_transaction_id, it.gain_transaction_id)
                         LIMIT 1) as trade_id,
                       -- The sending row of a transfer is written first, so it
                       -- has the lower id; the receiving row is edited from it.
                       CASE
                           WHEN t.linked_transfer_id IS NULL THEN NULL
                           WHEN t.linked_transfer_id < t.id THEN 'receiving'
                           ELSE 'sending'
                       END as transfer_side,
                       COALESCE(ot.name, o.name) as owner_name,
                       ta.name as transfer_account_name, ta.account_type as transfer_account_type,
                       tb.name as transfer_bank_name
                FROM transactions t
                JOIN transaction_types tt ON t.type_id = tt.id
                JOIN transaction_subtypes ts ON t.subtype_id = ts.id
                JOIN accounts a ON t.account_id = a.id
                LEFT JOIN banks b ON a.bank_id = b.id
                JOIN owners o ON a.owner_id = o.id
                LEFT JOIN owners ot ON t.owner_id = ot.id
                LEFT JOIN accounts ta ON t.transfer_account_id = ta.id
                LEFT JOIN banks tb ON ta.bank_id = tb.id
                WHERE t.id = ?
            """

            cursor.execute(query, (transaction_id,))
            row = cursor.fetchone()

            return dict(row) if row else None

    def last_line_of_bill(self, payee: str, category: str) -> Optional[int]:
        """The latest payment of a bill, which "Add it" copies (2.79.0). None when
        the app wrote its lines itself: a copy would have no trade or loan behind it."""
        with self.db_connection(commit=False) as conn:
            row = conn.execute(f"""
                SELECT t.id FROM transactions t
                  JOIN transaction_types tt ON tt.id = t.type_id
                 WHERE TRIM(t.destinataire) = ? AND tt.name = ?
                   AND t.amount < 0 AND t.confirmed = 1 AND t.refund_of_id IS NULL
                   AND t.subtype_id NOT IN ({_APP_OWNED_SUBTYPE_IDS})
                   AND t.id NOT IN ({_LOAN_PAYMENT_ROW_IDS})
                   AND t.id NOT IN ({_TRADE_ROW_IDS})
                 ORDER BY t.transaction_date DESC, t.id DESC LIMIT 1
            """, (payee, category)).fetchone()
            return row['id'] if row else None

    def last_line_entered(self) -> Optional[str]:
        """When a line was last typed in (UTC), whatever its own date. Trades are
        left out: correcting an old one writes its lines again."""
        with self.db_connection(commit=False) as conn:
            return conn.execute(f"""
                SELECT MAX(created_at) FROM transactions WHERE id NOT IN ({_TRADE_ROW_IDS})
            """).fetchone()[0]

    def _linked_row_lock(self, cursor, transaction_id: int) -> Optional[Dict[str, str]]:
        """What a ledger row belongs to, when a loan payment or trade wrote it.

        Their own delete paths write to the table directly and are not affected.
        """
        loan = cursor.execute("""
            SELECT d.name FROM debt_payments dp
              JOIN debts d ON d.id = dp.debt_id
             WHERE ? IN (dp.transaction_id, dp.principal_transaction_id)
        """, (transaction_id,)).fetchone()
        if loan:
            return {'part_of': f'a payment on the loan "{loan["name"]}"',
                    'remedy': "Otherwise the loan balance would no longer match the cash."}
        trade = cursor.execute("""
            SELECT s.symbol FROM investment_transactions it
              JOIN investment_holdings h ON h.id = it.holding_id
              JOIN securities s ON s.id = h.security_id
             WHERE ? IN (it.linked_transaction_id, it.gain_transaction_id)
        """, (transaction_id,)).fetchone()
        if trade:
            return {'part_of': f'a {trade["symbol"]} trade',
                    'remedy': "Change the trade on the Investments page."}
        return None

    def _receiving_side_lock(self, cursor, transaction_id: int) -> Optional[Dict[str, str]]:
        """The lock on the receiving row of a transfer, edited from its sending row.

        The two rows of a transfer point at each other, and the sending row is
        always written first, so it has the lower id. Editing the receiving row
        as if it were the transfer turned the transfer round: its amount became
        negative, and keeping the other row in step made the sending one
        positive. Deleting it stays allowed: that removes both sides correctly.
        """
        sender = cursor.execute("""
            SELECT a.name FROM transactions r
              JOIN transactions s ON s.id = r.linked_transfer_id
              JOIN accounts a ON a.id = s.account_id
             WHERE r.id = ? AND s.id < r.id
        """, (transaction_id,)).fetchone()
        if sender:
            return {'part_of': f'a transfer from "{sender["name"]}"',
                    'remedy': "Edit the transfer from that account, where it was entered."}
        return None

    @staticmethod
    def _same_locked_value(column: str, old: Any, new: Any) -> bool:
        """Whether an edit leaves a locked column as it is."""
        if column in ('amount', 'transfer_amount'):
            # By magnitude: the API signs amounts by category, and would make the
            # positive capital row of a sale negative because it is a transfer.
            return abs(abs(old or 0) - abs(new or 0)) < 0.005
        if column == 'transaction_date':
            return str(old)[:10] == str(new)[:10]
        return (old or None) == (new or None)

    def update_transaction(self, transaction_id: int, updates: Dict[str, Any]) -> bool:
        """Update an existing transaction."""
        with self.db_connection(commit=True) as conn:
            return self._update_transaction(conn, transaction_id, updates)

    def _update_transaction(self, conn, transaction_id: int, updates: Dict[str, Any]) -> bool:
        """Body of update_transaction, running inside a managed connection.

        Balance reversal and re-application must land in the same transaction:
        the old code committed unconditionally, so a run that reversed the old
        balance and then failed to apply the new one persisted the reversal.
        """
        cursor = conn.cursor()

        # Get old transaction data including category
        cursor.execute("""
            SELECT t.*, tt.category
            FROM transactions t
            JOIN transaction_types tt ON t.type_id = tt.id
            WHERE t.id = ?
        """, (transaction_id,))
        old_transaction = cursor.fetchone()

        if not old_transaction:
            return False

        old_transaction = dict(old_transaction)

        # Whitelist allowed columns to prevent SQL injection
        ALLOWED_COLUMNS = {
            'account_id', 'transaction_date', 'due_date', 'amount', 'type_id', 'subtype_id',
            'description', 'destinataire', 'tags', 'confirmed', 'is_transfer',
            'transfer_account_id', 'transfer_amount', 'linked_transfer_id', 'is_historical', 'notes',
            'currency', 'original_amount', 'original_currency', 'exchange_rate', 'owner_id',
            'refund_of_id', 'occasion'
        }
        updates = {k: v for k, v in updates.items() if k in ALLOWED_COLUMNS}
        if not updates:
            return False

        # The edit form sends every field back, so only a real change is refused.
        lock = (self._linked_row_lock(cursor, transaction_id)
                or self._receiving_side_lock(cursor, transaction_id))
        if lock:
            changed = [k for k, v in updates.items() if k in _LOCKED_ROW_COLUMNS
                       and not self._same_locked_value(k, old_transaction.get(k), v)]
            if changed:
                raise ValueError(
                    f"This row is part of {lock['part_of']}: its amount, account, date and "
                    f"category cannot be changed here. {lock['remedy']}")
            updates = {k: v for k, v in updates.items() if k not in _LOCKED_ROW_COLUMNS}
            if not updates:
                return True

        # Same tidy-up as on insert, so editing a payee cannot reintroduce the
        # stray casing and whitespace that fragment the recipient list.
        if 'destinataire' in updates:
            final = {**old_transaction, **updates}
            if (final.get('is_transfer') or final.get('transfer_account_id')
                    or final.get('linked_transfer_id')
                    or self._is_app_written_row(cursor, transaction_id)):
                updates['destinataire'] = normalise_recipient(updates['destinataire'])
            else:
                updates['destinataire'] = self._recipient_spelling(cursor, updates['destinataire'])

        # A locked row keeps the columns that move money (checked above), so no
        # balance changes: write the rest and stop. Going on would run the
        # transfer sync below, which from a receiving row rewrites the sending
        # one and turns the transfer round.
        if lock:
            cursor.execute(
                f"UPDATE transactions SET {', '.join(f'{k} = ?' for k in updates)} WHERE id = ?",
                list(updates.values()) + [transaction_id])
            return True

        # Refunds: a refund keeps the category of the expense it pays back and
        # stays within it; an expense keeps covering the refunds made on it.
        refund_of = updates.get('refund_of_id', old_transaction.get('refund_of_id'))
        if refund_of:
            original = self._check_refund(
                cursor, refund_of, updates.get('amount', old_transaction['amount']),
                updates.get('account_id', old_transaction['account_id']),
                refund_id=transaction_id,
                on=updates.get('transaction_date', old_transaction['transaction_date']))
            updates['type_id'], updates['subtype_id'] = original['type_id'], original['subtype_id']
        else:
            refunded = self._refunded_total(cursor, transaction_id)
            if refunded:
                if 'amount' in updates and abs(updates['amount']) < refunded - 0.005:
                    raise ValueError(
                        f"This expense has {refunded:.2f} refunded; it cannot become smaller than that")
                new_type = updates.get('type_id', old_transaction['type_id'])
                category = cursor.execute(
                    "SELECT category FROM transaction_types WHERE id = ?", (new_type,)).fetchone()
                if not category or category['category'] != 'expense':
                    raise ValueError("This expense has refunds: it has to stay an expense")

        linked_transfer_id = old_transaction.get('linked_transfer_id')

        # Reverse old balance if transaction was confirmed and not historical
        if old_transaction['confirmed'] and not old_transaction.get('is_historical', False):
            # Reverse the balance change (negate the amount)
            self._update_account_balance(
                cursor,
                old_transaction['account_id'],
                -old_transaction['amount'],
                old_transaction['category']
            )

            # Reverse mirror transaction balance if linked
            if linked_transfer_id and old_transaction['category'] == 'transfer':
                cursor.execute("SELECT amount, account_id, confirmed FROM transactions WHERE id = ?", (linked_transfer_id,))
                mirror_row = cursor.fetchone()
                if mirror_row and mirror_row['confirmed']:
                    self._update_account_balance(cursor, mirror_row['account_id'], -mirror_row['amount'], 'transfer')
            elif not linked_transfer_id and old_transaction['is_transfer'] and old_transaction['transfer_account_id'] and old_transaction['category'] == 'transfer':
                # Legacy transfer without mirror
                if old_transaction.get('transfer_amount') is not None:
                    self._update_account_balance(cursor, old_transaction['transfer_account_id'], -abs(old_transaction['transfer_amount']), 'transfer')
                else:
                    self._update_account_balance(cursor, old_transaction['transfer_account_id'], -abs(old_transaction['amount']), 'transfer')

        # Apply updates
        set_clause = ", ".join([f"{key} = ?" for key in updates.keys()])
        values = list(updates.values()) + [transaction_id]

        cursor.execute(f"UPDATE transactions SET {set_clause} WHERE id = ?", values)
        success = cursor.rowcount > 0

        if success:
            # Get updated transaction data including category
            cursor.execute("""
                SELECT t.*, tt.category
                FROM transactions t
                JOIN transaction_types tt ON t.type_id = tt.id
                WHERE t.id = ?
            """, (transaction_id,))
            new_transaction = dict(cursor.fetchone())

            # Apply new balance if transaction is confirmed and not historical
            if new_transaction['confirmed'] and not new_transaction.get('is_historical', False):
                self._update_account_balance(
                    cursor,
                    new_transaction['account_id'],
                    new_transaction['amount'],
                    new_transaction['category']
                )

                # Update mirror transaction if linked
                if linked_transfer_id and new_transaction['category'] == 'transfer':
                    new_transfer_amount = new_transaction.get('transfer_amount')
                    new_amount = new_transaction['amount']
                    dest_amount = abs(new_transfer_amount) if new_transfer_amount is not None else abs(new_amount)

                    # Get source account name for mirror's destinataire
                    cursor.execute("SELECT name FROM accounts WHERE id = ?", (new_transaction['account_id'],))
                    src_acct = cursor.fetchone()
                    src_name = src_acct['name'] if src_acct else ''

                    # Sync mirror transaction fields.
                    # account_id must be part of this: the balance below is applied
                    # to new_transaction['transfer_account_id'], so if the user
                    # retargets the transfer the mirror row has to move with the
                    # money. Leaving it behind credits the new account while the
                    # ledger still shows the amount in the old one — a drift that
                    # recalculate_all_balances() then "fixes" the wrong way.
                    mirror_updates = {
                        'account_id': new_transaction['transfer_account_id'],
                        'transaction_date': new_transaction['transaction_date'],
                        'due_date': new_transaction.get('due_date'),
                        'amount': dest_amount,
                        'description': new_transaction.get('description', ''),
                        'destinataire': src_name,
                        'type_id': new_transaction['type_id'],
                        'subtype_id': new_transaction['subtype_id'],
                        'tags': new_transaction.get('tags', ''),
                        'confirmed': new_transaction['confirmed'],
                        'transfer_account_id': new_transaction['account_id'],
                    }
                    mirror_set = ", ".join([f"{k} = ?" for k in mirror_updates.keys()])
                    mirror_vals = list(mirror_updates.values()) + [linked_transfer_id]
                    cursor.execute(f"UPDATE transactions SET {mirror_set} WHERE id = ?", mirror_vals)

                    # Apply mirror balance
                    self._update_account_balance(cursor, new_transaction['transfer_account_id'], dest_amount, 'transfer')
                elif not linked_transfer_id and new_transaction['is_transfer'] and new_transaction['transfer_account_id'] and new_transaction['category'] == 'transfer':
                    # Legacy transfer without mirror
                    if new_transaction.get('transfer_amount') is not None:
                        self._update_account_balance(cursor, new_transaction['transfer_account_id'], abs(new_transaction['transfer_amount']), 'transfer')
                    else:
                        self._update_account_balance(cursor, new_transaction['transfer_account_id'], abs(new_transaction['amount']), 'transfer')

        if not success:
            # The UPDATE matched no row, so the balance reversal above describes a
            # state that never happened. Undo it rather than commit a half-applied
            # edit — the old code committed here regardless.
            raise DatabaseError(
                f"Transaction {transaction_id} vanished during update; rolled back"
            )

        # An expense that changed category takes its refunds along.
        if 'type_id' in updates or 'subtype_id' in updates:
            cursor.execute("""
                UPDATE transactions SET type_id = ?, subtype_id = ?
                 WHERE refund_of_id = ?
            """, (updates.get('type_id', old_transaction['type_id']),
                  updates.get('subtype_id', old_transaction['subtype_id']), transaction_id))

        logger.info(f"Updated transaction {transaction_id}")
        return success

    # ==================== EXPORT ====================
