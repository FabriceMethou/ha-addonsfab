"""FinanceDatabase methods: schema."""
import json
import sqlite3
import logging
from finance_db.base import DatabaseError
from utils import short_number
from finance_db.sql import OLDEST_SCHEMA, OLD_DATABASE, SCHEMA_VERSION, _RETIRED_SUBTYPES

logger = logging.getLogger(__name__)


class SchemaMixin:
    def init_database(self):
        """Create database tables if they don't exist."""
        conn = self._get_connection()
        try:
            cursor = conn.cursor()

            # A new database has no tables yet; one from before OLDEST_SCHEMA
            # would need upgrades that are no longer here.
            in_use = cursor.execute(
                "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'transactions'").fetchone()
            if in_use and cursor.execute("PRAGMA user_version").fetchone()[0] < OLDEST_SCHEMA:
                raise DatabaseError(OLD_DATABASE)

            # Enable WAL mode for better concurrency
            cursor.execute("PRAGMA journal_mode=WAL")
            cursor.execute("PRAGMA busy_timeout=30000")  # 30 second timeout

            # Banks table
            cursor.execute("""
                CREATE TABLE IF NOT EXISTS banks (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    name TEXT NOT NULL UNIQUE,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                )
            """)

            # Owners table
            cursor.execute("""
                CREATE TABLE IF NOT EXISTS owners (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    name TEXT NOT NULL UNIQUE,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                )
            """)

            # Currencies table
            cursor.execute("""
                CREATE TABLE IF NOT EXISTS currencies (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    code TEXT NOT NULL UNIQUE,
                    name TEXT NOT NULL,
                    symbol TEXT,
                    exchange_rate_to_eur REAL NOT NULL DEFAULT 1.0,
                    is_active BOOLEAN DEFAULT 1,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                )
            """)

            # Insert default currencies if table is empty
            cursor.execute("SELECT COUNT(*) as count FROM currencies")
            if cursor.fetchone()['count'] == 0:
                default_currencies = [
                    ('EUR', 'Euro', '€', 1.0, 1),
                    ('SEK', 'Swedish Krona', 'kr', 0.088, 1),  # ~11.4 SEK = 1 EUR
                    ('DKK', 'Danish Krone', 'kr', 0.134, 1),  # ~7.5 DKK = 1 EUR
                ]
                cursor.executemany("""
                    INSERT INTO currencies (code, name, symbol, exchange_rate_to_eur, is_active)
                    VALUES (?, ?, ?, ?, ?)
                """, default_currencies)

            # Bank statement import profiles.
            # The CSV parser only knew two layouts, hard-coded and detected from
            # their header row. A profile records, once per bank, which of its
            # columns hold the date, amount and description — so any bank's
            # export can be imported without touching the code.
            cursor.execute("""
                CREATE TABLE IF NOT EXISTS import_profiles (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    name TEXT NOT NULL UNIQUE,
                    -- Sorted, joined header row: how a returning file is recognised.
                    header_signature TEXT NOT NULL,
                    -- JSON {our_field: their_column}
                    column_map TEXT NOT NULL,
                    -- 'european' (1.234,56) or 'us' (1,234.56)
                    amount_format TEXT NOT NULL DEFAULT 'european',
                    -- strptime pattern, or NULL to try the known formats
                    date_format TEXT,
                    -- Some banks export outgoing amounts unsigned.
                    invert_amount BOOLEAN DEFAULT 0,
                    -- Optional JSON {column: [accepted values]} row filter
                    row_filter TEXT,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                )
            """)

            # Exchange rate history.
            # currencies.exchange_rate_to_eur holds a single current rate, so
            # every report converted last year's transactions at today's rate.
            # Each row here is the rate that took effect on a given date.
            cursor.execute("""
                CREATE TABLE IF NOT EXISTS exchange_rate_history (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    code TEXT NOT NULL,
                    rate_to_eur REAL NOT NULL,
                    effective_date DATE NOT NULL,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    -- 'ecb': the daily refresh (exchange_rates.py), which replaces
                    -- the others for the dates it covers; 'manual': typed in
                    -- Settings, or a new currency's first rate.
                    source TEXT NOT NULL DEFAULT 'manual',
                    FOREIGN KEY (code) REFERENCES currencies(code),
                    UNIQUE(code, effective_date)
                )
            """)

            # Accounts table
            cursor.execute("""
                CREATE TABLE IF NOT EXISTS accounts (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    bank_id INTEGER,
                    name TEXT NOT NULL,
                    account_type TEXT NOT NULL CHECK(account_type IN ('cash', 'investment', 'savings', 'checking')),
                    currency TEXT NOT NULL,
                    owner_id INTEGER NOT NULL,
                    opening_date DATE,
                    balance REAL DEFAULT 0,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    linked_account_id INTEGER REFERENCES accounts(id),
                    opening_balance REAL,
                    -- What the provider says a savings contract is worth (schema 8)
                    statement_value REAL,
                    statement_date TEXT,
                    -- The last digits of its number and of its cards, "9786,1234" (schema 20)
                    number_ending TEXT,
                    card_endings TEXT,
                    FOREIGN KEY (bank_id) REFERENCES banks(id),
                    FOREIGN KEY (owner_id) REFERENCES owners(id),
                    FOREIGN KEY (currency) REFERENCES currencies(code)
                )
            """)

            # Transaction types
            cursor.execute("""
                CREATE TABLE IF NOT EXISTS transaction_types (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    name TEXT NOT NULL UNIQUE,
                    category TEXT NOT NULL CHECK(category IN ('income', 'expense', 'transfer')),
                    icon TEXT,
                    color TEXT,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                )
            """)

            # Transaction subtypes
            cursor.execute("""
                CREATE TABLE IF NOT EXISTS transaction_subtypes (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    type_id INTEGER NOT NULL,
                    name TEXT NOT NULL,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    FOREIGN KEY (type_id) REFERENCES transaction_types(id) ON DELETE CASCADE,
                    UNIQUE(type_id, name)
                )
            """)

            # Transactions table
            cursor.execute("""
                CREATE TABLE IF NOT EXISTS transactions (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    account_id INTEGER NOT NULL,
                    transaction_date DATE NOT NULL,
                    due_date DATE,
                    amount REAL NOT NULL,
                    currency TEXT NOT NULL,
                    description TEXT,
                    destinataire TEXT NOT NULL,
                    type_id INTEGER NOT NULL,
                    subtype_id INTEGER NOT NULL,
                    tags TEXT,
                    transfer_account_id INTEGER,
                    is_transfer BOOLEAN DEFAULT 0,
                    linked_transfer_id INTEGER,
                    is_duplicate_flag BOOLEAN DEFAULT 0,
                    recurring_template_id INTEGER,
                    confirmed BOOLEAN DEFAULT 1,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    transfer_amount REAL,
                    is_historical BOOLEAN DEFAULT 0,
                    -- NULL: the transaction has its account's owner
                    owner_id INTEGER REFERENCES owners(id),
                    -- A refund points at the expense it pays back (schema 4)
                    refund_of_id INTEGER REFERENCES transactions(id),
                    -- NULL: usual spending; else a key of OCCASIONS (schema 19)
                    occasion TEXT,
                    FOREIGN KEY (account_id) REFERENCES accounts(id),
                    FOREIGN KEY (type_id) REFERENCES transaction_types(id),
                    FOREIGN KEY (subtype_id) REFERENCES transaction_subtypes(id),
                    FOREIGN KEY (transfer_account_id) REFERENCES accounts(id),
                    FOREIGN KEY (linked_transfer_id) REFERENCES transactions(id)
                )
            """)


            # Envelopes (Savings Goals)
            cursor.execute("""   
                CREATE TABLE IF NOT EXISTS envelopes (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    name TEXT NOT NULL,
                    description TEXT,
                    target_amount REAL NOT NULL,
                    current_amount REAL DEFAULT 0,
                    deadline DATE,
                    color TEXT DEFAULT '#4ECDC4',
                    is_active BOOLEAN DEFAULT 1,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    -- Whose goal (NULL: both); its currency, that of the accounts
                    -- it is kept on.
                    owner_id INTEGER REFERENCES owners(id) ON DELETE SET NULL,
                    currency TEXT NOT NULL DEFAULT 'EUR',
                    -- The plan: put this much aside each month (NULL: what the
                    -- deadline needs), by hand or automatically on `day`, on
                    -- `account_id`; a reminder on `day` when it was not done.
                    monthly_amount REAL,
                    auto_put_aside INTEGER NOT NULL DEFAULT 0,
                    reminder INTEGER NOT NULL DEFAULT 0,
                    day INTEGER NOT NULL DEFAULT 1,
                    account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
                    -- 'save' earmarks money on an account; 'invest' follows the
                    -- buys on one investment account (`account_id`) against
                    -- `monthly_amount`, with no entries (schema 17).
                    -- `expected_return`: a yearly % for the projection.
                    -- A target_amount of 0 means "no target, keep going".
                    kind TEXT NOT NULL DEFAULT 'save',
                    expected_return REAL,
                    tags TEXT
                )
            """)

            # Envelope Transactions (Money Allocations)
            cursor.execute("""
                CREATE TABLE IF NOT EXISTS envelope_transactions (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    envelope_id INTEGER NOT NULL,
                    transaction_date DATE NOT NULL,
                    amount REAL NOT NULL,
                    account_id INTEGER,
                    description TEXT,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    transaction_id INTEGER REFERENCES transactions(id),
                    -- start (what it held before entries were kept), manual, auto
                    -- (the monthly put-aside), spent (a purchase paid from it) or
                    -- move: two entries, out of one account and into another,
                    -- each naming the other in moved_with.
                    kind TEXT NOT NULL DEFAULT 'manual',
                    moved_with INTEGER,
                    FOREIGN KEY (envelope_id) REFERENCES envelopes(id) ON DELETE CASCADE,
                    FOREIGN KEY (account_id) REFERENCES accounts(id)
                )
            """)

            # The saved amount is the sum of the entries, whatever writes them.
            for event, row in (('INSERT', 'NEW'), ('UPDATE', 'NEW'), ('DELETE', 'OLD')):
                cursor.execute(f"""
                    CREATE TRIGGER IF NOT EXISTS goal_saved_after_{event.lower()}
                    AFTER {event} ON envelope_transactions
                    BEGIN
                        UPDATE envelopes
                           SET current_amount = ROUND(COALESCE((
                                   SELECT SUM(amount) FROM envelope_transactions
                                    WHERE envelope_id = {row}.envelope_id), 0), 2)
                         WHERE id = {row}.envelope_id;
                    END
                """)
            cursor.execute("""
                CREATE TRIGGER IF NOT EXISTS goal_saved_after_move
                AFTER UPDATE OF envelope_id ON envelope_transactions
                BEGIN
                    UPDATE envelopes
                       SET current_amount = ROUND(COALESCE((
                               SELECT SUM(amount) FROM envelope_transactions
                                WHERE envelope_id = OLD.envelope_id), 0), 2)
                     WHERE id = OLD.envelope_id;
                END
            """)
            # A deleted transaction takes the goal entries linked to it along
            # (deleting a line a goal pointed at used to fail on the foreign
            # key); a deleted account leaves its goal entries without one.
            cursor.execute("""
                CREATE TRIGGER IF NOT EXISTS goal_entries_follow_transaction
                BEFORE DELETE ON transactions
                BEGIN
                    DELETE FROM envelope_transactions WHERE transaction_id = OLD.id;
                END
            """)
            # A purchase paid from a goal: changing its amount changes what it
            # took from the goal.
            cursor.execute("""
                CREATE TRIGGER IF NOT EXISTS goal_spent_follows_amount
                AFTER UPDATE OF amount ON transactions
                BEGIN
                    UPDATE envelope_transactions SET amount = NEW.amount
                     WHERE transaction_id = NEW.id AND kind = 'spent';
                END
            """)
            cursor.execute("""
                CREATE TRIGGER IF NOT EXISTS goal_entries_leave_account
                BEFORE DELETE ON accounts
                BEGIN
                    UPDATE envelope_transactions SET account_id = NULL WHERE account_id = OLD.id;
                    UPDATE envelopes SET account_id = NULL WHERE account_id = OLD.id;
                END
            """)



            # Debt tracking table
            cursor.execute("""
                CREATE TABLE IF NOT EXISTS debts (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    name TEXT NOT NULL,
                    principal_amount REAL NOT NULL,
                    current_balance REAL NOT NULL,
                    interest_rate REAL NOT NULL,
                    interest_type TEXT NOT NULL CHECK(interest_type IN ('simple', 'compound')),
                    monthly_payment REAL NOT NULL,
                    payment_day INTEGER NOT NULL,
                    start_date DATE NOT NULL,
                    linked_account_id INTEGER,
                    currency TEXT NOT NULL DEFAULT 'EUR',
                    is_active BOOLEAN DEFAULT 1,
                    notes TEXT,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    FOREIGN KEY (linked_account_id) REFERENCES accounts(id),
                    FOREIGN KEY (currency) REFERENCES currencies(code)
                )
            """)

            # Debt payments tracking
            cursor.execute("""
                CREATE TABLE IF NOT EXISTS debt_payments (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    debt_id INTEGER NOT NULL,
                    transaction_id INTEGER,
                    payment_date DATE NOT NULL,
                    amount REAL NOT NULL,
                    principal_paid REAL NOT NULL,
                    interest_paid REAL NOT NULL,
                    extra_payment REAL DEFAULT 0,
                    notes TEXT,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    -- A payment writes two ledger rows: the interest, a real cost
                    -- (transaction_id), and the principal, which just moves wealth.
                    principal_transaction_id INTEGER REFERENCES transactions(id),
                    FOREIGN KEY (debt_id) REFERENCES debts(id) ON DELETE CASCADE,
                    FOREIGN KEY (transaction_id) REFERENCES transactions(id)
                )
            """)

            # Budget table
            cursor.execute("""
                CREATE TABLE IF NOT EXISTS budgets (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    type_id INTEGER NOT NULL,
                    owner_id INTEGER,
                    amount REAL NOT NULL,
                    currency TEXT NOT NULL DEFAULT 'EUR',
                    period TEXT DEFAULT 'monthly' CHECK(period IN ('monthly', 'yearly')),
                    start_date DATE NOT NULL,
                    end_date DATE,
                    is_active BOOLEAN DEFAULT 1,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    -- The budget's own alert levels in percent, as a JSON list, on
                    -- top of the default warning level and 100%. NULL: none.
                    alert_levels TEXT,
                    FOREIGN KEY (type_id) REFERENCES transaction_types(id),
                    FOREIGN KEY (owner_id) REFERENCES owners(id)
                )
            """)

            # In-app alerts. One row per budget, period and level reached: the
            # unique key is what stops the same alert coming twice, restarts
            # included. Read state is per login.
            cursor.execute("""
                CREATE TABLE IF NOT EXISTS notifications (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    kind TEXT NOT NULL,
                    budget_id INTEGER REFERENCES budgets(id) ON DELETE CASCADE,
                    period_key TEXT NOT NULL,
                    level INTEGER NOT NULL,
                    title TEXT NOT NULL,
                    message TEXT NOT NULL,
                    link TEXT,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    -- When the alert went to Signal (signal_notify.py); NULL = not yet.
                    signal_sent_at TIMESTAMP,
                    UNIQUE (kind, budget_id, period_key, level)
                )
            """)
            # Notifications the phone app saw from payment apps (Google and
            # Samsung Wallet, Trade Republic), stored as they came. Collected
            # first, to learn their wording before reading them into lines.
            cursor.execute("""
                CREATE TABLE IF NOT EXISTS captured_notifications (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    username TEXT NOT NULL,
                    device_key_id INTEGER,
                    package TEXT NOT NULL,
                    title TEXT,
                    text TEXT,
                    big_text TEXT,
                    sub_text TEXT,
                    posted_at TIMESTAMP NOT NULL,
                    phone_key TEXT NOT NULL,
                    received_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    UNIQUE (username, phone_key)
                )
            """)
            # What each collected notification proposes (2.44.0, schema 16):
            # a line waiting for review, then added, skipped, already entered,
            # dropped (a security check, not a payment) or merged into another
            # app's report of the same payment. phone_payments.py.
            cursor.execute("""
                CREATE TABLE IF NOT EXISTS phone_proposals (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    notification_id INTEGER NOT NULL UNIQUE
                        REFERENCES captured_notifications(id) ON DELETE CASCADE,
                    username TEXT NOT NULL,
                    package TEXT NOT NULL,
                    kind TEXT NOT NULL,
                    status TEXT NOT NULL DEFAULT 'new',
                    amount REAL,
                    original TEXT,
                    payee TEXT,
                    card TEXT,
                    last4 TEXT,
                    security TEXT,
                    posted_at TIMESTAMP NOT NULL,
                    merged_into INTEGER REFERENCES phone_proposals(id) ON DELETE SET NULL,
                    result TEXT,
                    decided_by TEXT,
                    decided_at TIMESTAMP
                )
            """)
            cursor.execute("CREATE INDEX IF NOT EXISTS idx_phone_proposals_status ON phone_proposals(status)")
            # What the review taught: a card, a person or an app's account.
            # what = cash | invest (key "<user>|<app>"), card (last 4 digits),
            # transfer_to / transfer_from / loan_to (the person's name, lower case).
            cursor.execute("""
                CREATE TABLE IF NOT EXISTS phone_links (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    what TEXT NOT NULL,
                    key TEXT NOT NULL,
                    account_id INTEGER REFERENCES accounts(id) ON DELETE CASCADE,
                    debt_id INTEGER REFERENCES debts(id) ON DELETE CASCADE,
                    UNIQUE (what, key)
                )
            """)
            cursor.execute("""
                CREATE TABLE IF NOT EXISTS notification_reads (
                    notification_id INTEGER NOT NULL
                        REFERENCES notifications(id) ON DELETE CASCADE,
                    username TEXT NOT NULL,
                    read_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    PRIMARY KEY (notification_id, username)
                )
            """)

            # Securities master table
            cursor.execute("""
                CREATE TABLE IF NOT EXISTS securities (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    symbol TEXT NOT NULL UNIQUE,
                    name TEXT NOT NULL,
                    investment_type TEXT NOT NULL CHECK(investment_type IN ('stock', 'etf', 'mutual_fund', 'bond', 'crypto')),
                    isin TEXT UNIQUE,
                    exchange TEXT,
                    currency TEXT NOT NULL,
                    sector TEXT,
                    country TEXT,
                    notes TEXT,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                )
            """)

            # Investment holdings table
            cursor.execute("""
                CREATE TABLE IF NOT EXISTS investment_holdings (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    account_id INTEGER NOT NULL,
                    security_id INTEGER NOT NULL,
                    quantity REAL DEFAULT 0,
                    average_cost REAL DEFAULT 0,
                    currency TEXT NOT NULL,
                    current_price REAL DEFAULT 0,
                    last_price_update TIMESTAMP,
                    notes TEXT,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    isin TEXT,
                    -- What the provider says a savings contract is worth (schema 8)
                    statement_value REAL,
                    statement_date TEXT,
                    FOREIGN KEY (account_id) REFERENCES accounts(id),
                    FOREIGN KEY (security_id) REFERENCES securities(id),
                    UNIQUE(account_id, security_id)
                )
            """)

            # Investment transactions table
            cursor.execute("""
                CREATE TABLE IF NOT EXISTS investment_transactions (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    holding_id INTEGER NOT NULL,
                    transaction_type TEXT NOT NULL CHECK(transaction_type IN ('buy', 'sell', 'dividend')),
                    transaction_date DATE NOT NULL,
                    shares REAL,
                    price_per_share REAL,
                    total_amount REAL NOT NULL,
                    fees REAL DEFAULT 0,
                    tax REAL DEFAULT 0,
                    currency TEXT NOT NULL,
                    notes TEXT,
                    linked_transaction_id INTEGER,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    -- A sale writes two ledger rows: the capital returned
                    -- (linked_transaction_id) and the gain (this one).
                    gain_transaction_id INTEGER REFERENCES transactions(id),
                    FOREIGN KEY (holding_id) REFERENCES investment_holdings(id) ON DELETE CASCADE,
                    FOREIGN KEY (linked_transaction_id) REFERENCES transactions(id)
                )
            """)

            #User mode preference
            cursor.execute("""
                CREATE TABLE IF NOT EXISTS user_preferences (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    key TEXT NOT NULL UNIQUE,
                    value TEXT NOT NULL,
                    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                )
            """)

            # Balance validations table - for monthly account reconciliation
            cursor.execute("""
                CREATE TABLE IF NOT EXISTS balance_validations (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    account_id INTEGER NOT NULL,
                    validation_date DATE NOT NULL,
                    system_balance REAL NOT NULL,
                    actual_balance REAL NOT NULL,
                    difference REAL NOT NULL,
                    is_match BOOLEAN NOT NULL,
                    notes TEXT,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
                )
            """)

            # Work profiles table - for work hours calculator
            cursor.execute("""
                CREATE TABLE IF NOT EXISTS work_profiles (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    owner_id INTEGER NOT NULL UNIQUE,
                    monthly_salary REAL NOT NULL,
                    working_hours_per_month REAL NOT NULL,
                    hourly_rate REAL NOT NULL,
                    currency TEXT NOT NULL DEFAULT 'EUR',
                    tax_rate REAL DEFAULT 0,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    -- 'lines': the salary is the average pay received over the
                    -- last salary_months, from the Salary lines (schema 9).
                    salary_source TEXT NOT NULL DEFAULT 'manual',
                    salary_months INTEGER NOT NULL DEFAULT 12,
                    FOREIGN KEY (owner_id) REFERENCES owners(id) ON DELETE CASCADE
                )
            """)

            # Create indexes
            cursor.execute("CREATE INDEX IF NOT EXISTS idx_transactions_date ON transactions(transaction_date)")
            cursor.execute("CREATE INDEX IF NOT EXISTS idx_transactions_account ON transactions(account_id)")
            cursor.execute("CREATE INDEX IF NOT EXISTS idx_transactions_type ON transactions(type_id)")
            cursor.execute("CREATE INDEX IF NOT EXISTS idx_envelope_transactions_envelope ON envelope_transactions(envelope_id)")
            cursor.execute("CREATE INDEX IF NOT EXISTS idx_envelope_transactions_date ON envelope_transactions(transaction_date)")
            cursor.execute("CREATE INDEX IF NOT EXISTS idx_debt_payments_debt ON debt_payments(debt_id)")
            cursor.execute("CREATE INDEX IF NOT EXISTS idx_debt_payments_date ON debt_payments(payment_date)")
            cursor.execute("CREATE INDEX IF NOT EXISTS idx_budgets_type ON budgets(type_id)")
            cursor.execute("CREATE INDEX IF NOT EXISTS idx_budgets_active ON budgets(is_active)")
            cursor.execute("CREATE INDEX IF NOT EXISTS idx_investment_holdings_account ON investment_holdings(account_id)")
            cursor.execute("CREATE INDEX IF NOT EXISTS idx_investment_holdings_security ON investment_holdings(security_id)")
            cursor.execute("CREATE INDEX IF NOT EXISTS idx_securities_symbol ON securities(symbol)")
            cursor.execute("CREATE INDEX IF NOT EXISTS idx_securities_isin ON securities(isin)")
            cursor.execute("CREATE INDEX IF NOT EXISTS idx_investment_transactions_holding ON investment_transactions(holding_id)")
            cursor.execute("CREATE INDEX IF NOT EXISTS idx_investment_transactions_date ON investment_transactions(transaction_date)")
            cursor.execute("CREATE INDEX IF NOT EXISTS idx_balance_validations_account ON balance_validations(account_id)")
            cursor.execute("CREATE INDEX IF NOT EXISTS idx_balance_validations_date ON balance_validations(validation_date)")
            cursor.execute("CREATE INDEX IF NOT EXISTS idx_work_profiles_owner ON work_profiles(owner_id)")
            cursor.execute("CREATE INDEX IF NOT EXISTS idx_exchange_rate_history_lookup ON exchange_rate_history(code, effective_date)")
            cursor.execute("CREATE INDEX IF NOT EXISTS idx_import_profiles_signature ON import_profiles(header_signature)")
            cursor.execute("CREATE INDEX IF NOT EXISTS idx_transactions_refund_of ON transactions(refund_of_id)")

            # Prices by date, so a past date is valued at its own price rather
            # than today's (schema 6).
            cursor.execute("""
                CREATE TABLE IF NOT EXISTS price_history (
                    holding_id INTEGER NOT NULL,
                    price_date DATE NOT NULL,
                    price REAL NOT NULL,
                    source TEXT NOT NULL DEFAULT 'quote',
                    PRIMARY KEY (holding_id, price_date),
                    FOREIGN KEY (holding_id) REFERENCES investment_holdings(id) ON DELETE CASCADE
                )
            """)
            # Fees a broker or insurer takes from the account itself, apart
            # from any trade (2.68.0): filed by hand, counted by the investments report.
            cursor.execute("""
                INSERT INTO transaction_subtypes (type_id, name)
                SELECT id, 'Account Fees' FROM transaction_types tt WHERE name = 'Investments'
                   AND NOT EXISTS (SELECT 1 FROM transaction_subtypes
                                    WHERE type_id = tt.id AND name = 'Account Fees')
            """)
            # Retired subcategories (2.23.0), removed while unused; an emptied
            # category goes with them. Rows filed under one keep it until moved.
            for type_name, sub_name in _RETIRED_SUBTYPES:
                try:
                    cursor.execute("""
                        DELETE FROM transaction_subtypes
                         WHERE name = ? AND type_id = (SELECT id FROM transaction_types WHERE name = ?)
                           AND id NOT IN (SELECT subtype_id FROM transactions)
                    """, (sub_name, type_name))
                except sqlite3.IntegrityError as e:
                    logger.info(f"Kept {type_name} › {sub_name}: still referenced ({e})")
            try:
                cursor.execute("""
                    DELETE FROM transaction_types
                     WHERE name = 'Envelope'
                       AND id NOT IN (SELECT type_id FROM transaction_subtypes)
                       AND id NOT IN (SELECT type_id FROM transactions)
                       AND id NOT IN (SELECT type_id FROM budgets)
                """)
            except sqlite3.IntegrityError as e:
                logger.info(f"Kept the Envelope category: still referenced ({e})")

            # Re-value investment accounts at every start. Their balance used to
            # be left at whatever it was created with — almost always zero —
            # because trades move cash on the linked account. Existing databases
            # would otherwise keep reporting a net worth blind to the portfolio
            # until the next trade or price refresh happened to trigger a sync.
            # Accounts without holdings take their ledger balance, which also
            # repairs the zero that versions 2.1.0 to 2.3.0 gave them.
            cursor.execute("SELECT COUNT(*) FROM accounts WHERE account_type = 'investment'")
            if cursor.fetchone()[0]:
                repriced = self._sync_all_investment_account_balances(cursor)
                logger.info(f"Valued {repriced} investment account(s)")

            # A currency with no history gets today's rate as its baseline.
            # Only then: copying the current rate at every start filled the
            # history with the same hand-typed value, weekends included, where
            # it would shadow the real rates of the days around it.
            cursor.execute("""
                INSERT OR IGNORE INTO exchange_rate_history (code, rate_to_eur, effective_date)
                SELECT code, exchange_rate_to_eur, DATE('now') FROM currencies
                 WHERE code NOT IN (SELECT code FROM exchange_rate_history)
            """)

            # Recipient catalogue (schema 2), filled from the payees already in
            # the ledger.
            self._sync_recipients(cursor)

            # Categorization rules (schema 13, 2.33.0): "lines from REWE go to
            # Groceries". A rule goes with its subcategory when that is deleted.
            cursor.execute("""
                CREATE TABLE IF NOT EXISTS category_rules (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    match_text TEXT NOT NULL,
                    subtype_id INTEGER NOT NULL,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    FOREIGN KEY (subtype_id) REFERENCES transaction_subtypes(id) ON DELETE CASCADE
                )
            """)
            cursor.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_category_rules_text "
                           "ON category_rules (LOWER(match_text))")

            # Month close (schema 18, 2.48.0, month_close.py): who ticked "I've
            # added all my lines" for which month (YYYY-MM).
            cursor.execute("""
                CREATE TABLE IF NOT EXISTS month_close_ticks (
                    month TEXT NOT NULL,
                    username TEXT NOT NULL,
                    ticked_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    PRIMARY KEY (month, username)
                )
            """)
            # An account checked by hand (a credit card paid in one go the
            # next month): who said "I've checked it", for which month.
            cursor.execute("""
                CREATE TABLE IF NOT EXISTS month_close_account_checks (
                    month TEXT NOT NULL,
                    account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
                    username TEXT NOT NULL,
                    checked_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    PRIMARY KEY (month, account_id)
                )
            """)

            # Schema 19 (2.67.0): what an expense was for, apart from the usual.
            if 'occasion' not in {c[1] for c in cursor.execute("PRAGMA table_info(transactions)")}:
                cursor.execute("ALTER TABLE transactions ADD COLUMN occasion TEXT")

            # Schema 20 (2.69.0): the endings of each account's number and
            # cards, and no account number kept whole: the statement's saved
            # choices keep the last 4 digits.
            columns = {c[1] for c in cursor.execute("PRAGMA table_info(accounts)")}
            for column in ('number_ending', 'card_endings'):
                if column not in columns:
                    cursor.execute(f"ALTER TABLE accounts ADD COLUMN {column} TEXT")
            saved = cursor.execute(
                "SELECT value FROM user_preferences WHERE key = 'statement_accounts'").fetchone()
            try:
                choices = json.loads(saved[0]) if saved and saved[0] else {}
            except ValueError:
                choices = {}   # unreadable: the statement page reads it as nothing saved
            if isinstance(choices, dict) and choices:
                short = {short_number(k): v for k, v in choices.items()}
                if short != choices:
                    cursor.execute("UPDATE user_preferences SET value = ? WHERE key = 'statement_accounts'",
                                   (json.dumps(short),))

            # Stamp the schema revision. A migration added from now on is a
            # PRAGMA table_info guarded ALTER, and bumps SCHEMA_VERSION.
            cursor.execute(f"PRAGMA user_version = {SCHEMA_VERSION}")

            conn.commit()

            # Insert default data if tables are empty
            cursor.execute("SELECT COUNT(*) FROM owners")
            if cursor.fetchone()[0] == 0:
                self._insert_default_data(cursor)
                conn.commit()

        finally:
            conn.close()

    def _insert_default_data(self, cursor):
        """Insert default owners and transaction types."""
        logger.info("Inserting default data...")
        
        # Default owners
        default_owners = ["Me", "Wife", "Investor"]
        for owner in default_owners:
            cursor.execute("INSERT OR IGNORE INTO owners (name) VALUES (?)", (owner,))

        # Default transaction types and subtypes (keeping existing structure)
        default_types = {
            "Food": {
                "category": "expense",
                "icon": "🍔",
                "color": "#FF6B6B",
                "subtypes": ["Groceries", "Restaurant", "Bar", "Fastfood", "Bakery"]
            },
            "Housing": {
                "category": "expense",
                "icon": "🏠",
                "color": "#4ECDC4",
                "subtypes": ["Rent", "Mortgage", "Utilities", "Maintenance", "Insurance"]
            },
            "Transport": {
                "category": "expense",
                "icon": "🚗",
                "color": "#45B7D1",
                "subtypes": ["Fuel", "Public Transport", "Car Maintenance", "Parking", "Taxi/Uber"]
            },
            "Entertainment": {
                "category": "expense",
                "icon": "🎮",
                "color": "#96CEB4",
                "subtypes": ["Movies", "Games", "Sports", "Hobbies", "Subscriptions"]
            },
            "Shopping": {
                "category": "expense",
                "icon": "🛍️",
                "color": "#FFEAA7",
                "subtypes": ["Clothing", "Electronics", "Home Goods", "Gifts", "Personal Care"]
            },
            "Health": {
                "category": "expense",
                "icon": "⚕️",
                "color": "#DFE6E9",
                "subtypes": ["Doctor", "Pharmacy", "Insurance", "Gym", "Wellness"]
            },
            "Education": {
                "category": "expense",
                "icon": "📚",
                "color": "#A29BFE",
                "subtypes": ["Tuition", "Books", "Courses", "Supplies"]
            },
            "Investments": {
                # transfer, not expense: buying securities converts cash into
                # another asset, it does not consume anything.
                "category": "transfer",
                "icon": "📊",
                "color": "#6C5CE7",
                "subtypes": ["Securities Purchase", "Account Fees"]
            },
            "Salary": {
                "category": "income",
                "icon": "💰",
                "color": "#00B894",
                "subtypes": ["Monthly Salary", "Bonus", "Overtime"]
            },
            "Investment Income": {
                "category": "income",
                "icon": "📈",
                "color": "#6C5CE7",
                "subtypes": ["Dividends", "Interest"]
            },
            "Other Income": {
                "category": "income",
                "icon": "💵",
                "color": "#FDCB6E",
                "subtypes": ["Gift", "Side Hustle", "Miscellaneous"]
            },
            "Transfer": {
                "category": "transfer",
                "icon": "🔄",
                "color": "#636E72",
                "subtypes": ["Between Accounts", "To Savings", "From Savings"]
            },
            "Debt": {
                "category": "expense",
                "icon": "💳",
                "color": "#E17055",
                "subtypes": ["Credit Card"]
            }
        }

        for type_name, type_data in default_types.items():
            cursor.execute(
                "INSERT OR IGNORE INTO transaction_types (name, category, icon, color) VALUES (?, ?, ?, ?)",
                (type_name, type_data["category"], type_data["icon"], type_data["color"])
            )
            
            cursor.execute("SELECT id FROM transaction_types WHERE name = ?", (type_name,))
            result = cursor.fetchone()
            if result:
                type_id = result[0]
                for subtype_name in type_data["subtypes"]:
                    cursor.execute(
                        "INSERT OR IGNORE INTO transaction_subtypes (type_id, name) VALUES (?, ?)",
                        (type_id, subtype_name)
                    )
