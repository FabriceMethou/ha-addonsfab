# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Personal finance tracker with React + TypeScript frontend and FastAPI + Python backend. The application tracks transactions across multiple accounts, owners, and currencies with features for budgeting, debt tracking, investments, and ML-based categorization.

## Development Commands

### Backend (FastAPI)

```bash
# Dev environment (from myfinanceapp/)
python3 -m venv .venv-dev
.venv-dev/bin/pip install -r requirements-dev.txt

# Run the test suite
cd app
JWT_SECRET_KEY=test PYTHONPATH=$PWD ../.venv-dev/bin/python -m pytest tests/ -q

# Run the dev server
JWT_SECRET_KEY=dev-secret-key DATA_DIR=$PWD/data \
  ../.venv-dev/bin/python -m uvicorn --app-dir backend main:app --reload
```

All runtime paths derive from `DATA_DIR` via `app/paths.py`. Never build a path
from a relative string — that is how data ended up scattered across the tree.

### Frontend (React + Vite)

```bash
# From project root
cd frontend
npm install

# Run development server
npm run dev
# Frontend runs on http://localhost:5173

# Build for production
npm run build

# Type checking and linting
npx tsc --noEmit
npm run lint
```

### Home Assistant add-on

Built from `Dockerfile` (multi-stage: Vite build, then the HA base image).
`run.sh` sets up `/data/myfinanceapp`, generates a JWT secret if none is
configured, and starts nginx + uvicorn under supervisord on port 8501.

### Database Operations

The SQLite database is auto-created at first run. Located at `data/finance.db`.

```bash
# Direct SQLite access
sqlite3 data/finance.db
```

## Architecture

### Backend Architecture

**Entry Point**: `backend/main.py` - FastAPI app with CORS, JWT auth, and API router registration

**Core Modules** (in project root, shared by backend):
- `database.py` - Database layer with `FinanceDatabase` class and `SimpleCRUD` helper
- `categorizer.py` - ML-based transaction categorization using scikit-learn
- `predictions.py` - Spending prediction and budget analysis
- `backup_manager.py` - Database backup/restore with versioning. Both go through SQLite's online backup (`_snapshot`, `restore_backup`), never a file copy: the database is live and in WAL mode. A restore checks the unpacked copy (checksum, `PRAGMA integrity_check`) before touching the live database. One `BackupManager` instance (`api/backups.py`), shared by `main.py`
- `cloud_backup.py` - Google Cloud Storage and WebDAV integration
- `alerts.py` - Budget threshold alerts by SMTP email. The apprise package is
  in requirements.txt but is not used; alerts.py imports only smtplib. There is
  also no scheduler: `POST /api/alerts/check` has to be called to run the checks.
- `auth.py` - User authentication and password management
- `isin_lookup.py` - Investment symbol lookup via yfinance
- `validators.py` - Input validation utilities
- `integrity.py` - What can be inconsistent in the data, and the repairs for it. Used by `scripts/check_integrity.py` and the Data check on the Backup page (`/api/settings/data-check`)
- `portfolio.py` - What investments did and are worth: one calculation for the Investments page, the dashboard and Reports
- `price_refresh.py` - The daily background price refresh, off with the `auto_refresh_prices` preference. `price_history` holds prices by date; past values read it
- `utils.py` - Shared utility functions

**API Routers** (`backend/api/`):
Each module follows the pattern: router definition, Pydantic models, dependency injection of `db` instance
- `auth.py` - JWT authentication, MFA, user management, login history
- `accounts.py` - Accounts, banks, owners, account validations, balance summaries
- `transactions.py` - Transaction CRUD, bulk operations, auto-categorization
- `categories.py` - Transaction types and subtypes (category hierarchy)
- `recipients.py` - Recipient catalogue: add, rename/merge (preview first), delete when unused, unify spellings
- `envelopes.py` - Savings goals (envelope budgeting system)
- `debts.py` - Debt/loan tracking with payment schedules
- `investments.py` - Investment holdings and transactions
- `budgets.py` - Budget limits and tracking
- `reports.py` - Financial reports and analytics
- `backups.py` - Backup/restore operations
- `settings.py` - User preferences and application settings
- `currencies.py` - Currency management (EUR, USD, GBP, SEK, DKK, CHF)
- `work_profiles.py` - Work hour tracking
- `alerts.py` - Alert configuration and management

**Database Pattern**:
- All API routers import and instantiate `FinanceDatabase(db_path=DB_PATH)`
- DB_PATH read from environment: `os.getenv("DATABASE_PATH", "default/path")`
- `database.py` provides `SimpleCRUD` class for simple name-based tables (banks, owners, etc.)
- Complex operations use direct SQL with context manager: `with db.db_connection(commit=True) as conn:`

**Safe Update Pattern**:
```python
# Prevents SQL injection by whitelisting allowed columns
db._safe_update(
    table='accounts',
    item_id=account_id,
    updates={'balance': new_balance, 'currency': 'EUR'},
    allowed_columns={'balance', 'currency', 'name'}
)
```

### Frontend Architecture

**Entry Point**: `frontend/src/main.tsx` → `App.tsx`

**Routing**: React Router v6 with protected routes (JWT authentication required)

**State Management**:
- TanStack Query for server state (caching, refetching)
- React Context for auth state (`contexts/AuthContext.tsx`)
- Local component state with React hooks

**API Layer**: `services/api.ts`
- Axios instance with base URL from `VITE_API_URL` env var
- Request interceptor adds JWT token from localStorage
- Response interceptor handles 401 (auto-logout and redirect to /login)
- Organized by domain: `authAPI`, `accountsAPI`, `transactionsAPI`, etc.

**UI Components**:
- shadcn/ui components in `components/shadcn/` (Radix UI + Tailwind). Material-UI
  is gone — do not reintroduce it.
- Layout: `components/Layout.tsx` - shared navigation and layout wrapper

**Pages** (`frontend/src/pages/`):
Each page is self-contained with its own data fetching (TanStack Query) and local state:
- `DashboardPage.tsx` - Overview with account balances, recent transactions, charts
- `TransactionsPage.tsx` - Transaction list, filters, create/edit forms
- `AccountsPage.tsx` - Account management, banks, owners
- `CategoriesPage.tsx` - Category hierarchy management
- `RecipientsPage.tsx` - Recipient management (add, rename, merge, delete, unify spellings)
- `EnvelopesPage.tsx` - Savings goals (envelope system)
- `DebtsPage.tsx` - Debt tracking and payment schedules
- `InvestmentsPage.tsx` - Investment portfolio. The page only lays out its parts in `components/investments/`; state and actions are in `useInvestments.ts`
- `BudgetsPage.tsx` - Budget creation and monitoring
- `ReportsPage.tsx` - Financial analytics and visualizations
- `BackupPage.tsx` - Database backup/restore UI
- `SettingsPage.tsx` - User preferences
- `SecurityPage.tsx` - Password change, MFA setup
- `NotificationsPage.tsx` - Alert configuration
- `WorkHoursPage.tsx` - Work hour tracking
- `LoginPage.tsx` - Authentication (JWT + optional MFA)

### Key Concepts

**Multi-Owner System**: Transactions tracked by owner (Me, Wife, Investor, Kids). Each account has an owner.

**Multi-Currency**: Supports EUR, USD, GBP, SEK, DKK, CHF. Each account has a base currency. Cross-currency transactions handled. In a loop, read the rates once (`get_exchange_rates_map`, then `convert_with_rates`; `_converter` in `api/reports.py`): `convert_currency` opens a connection for every amount, which made the reports slow down with each year of history.

**Category Hierarchy**: Transaction types (Income, Expense, Transfer) → Subtypes (Groceries, Salary, etc.)

**Envelope System**: Savings goals with allocations from transactions. Track progress toward goals.

**ML Categorization**: `categorizer.py` trains on historical transactions to auto-suggest categories for new transactions.

**Account Validations**: Periodic balance validations to track discrepancies between expected and actual balances.

**Recipients**: Still stored as text on each transaction (`destinataire`). The
`recipients` table is a catalogue on top, unique case-insensitively ("Lidl" =
"LIDL"); a typed payee is saved with the catalogue's spelling. Rows written by
transfers, investment trades and debt payments are not recipients (`_PAYEE_ROW`
in `database.py`) and recipient management never changes them.

## Environment Variables

**Backend**:
```
DATA_DIR=/path/to/data          # root every runtime path derives from
JWT_SECRET_KEY=your-secret-key  # required; the app refuses to start without it
DATABASE_PATH=...               # optional, overrides DATA_DIR/finance.db
SMTP_PASSWORD=...               # optional, enables email alerts
WEBDAV_PASSWORD=...             # optional, enables cloud backups
YAHOO_PROXY_PREFIX=...          # optional, off by default
```

**Frontend** (`.env` in `frontend/`):
```
VITE_API_URL=http://localhost:8000
```

## Common Workflows

### Adding a New API Endpoint

1. Define Pydantic models in the appropriate `backend/api/*.py` file
2. Add router function with `@router.get/post/put/delete` decorator
3. Add authentication dependency: `current_user: User = Depends(get_current_user)`
4. Use database instance (already imported): `db.method_name(...)`
5. Add corresponding frontend API function in `frontend/src/services/api.ts`
6. Use TanStack Query in page component to fetch/mutate data

### Testing Backend Changes

```bash
# Terminal 1: Start backend
cd backend
source venv/bin/activate
export PYTHONPATH=$PWD
export JWT_SECRET_KEY="dev-secret-key"
export DATA_DIR=$PWD/data
python main.py

# Terminal 2: Test with curl or use Swagger UI
curl http://localhost:8000/docs
```

### Database Schema Changes

Schema lives in `_init_database()` in `database.py` and is created on first run.
Migrations are `PRAGMA table_info` guarded ALTERs — idempotent, safe to re-run.
Add new ones the same way and bump `SCHEMA_VERSION`, which is stamped into
`PRAGMA user_version`. Never use a bare `except` around a migration: it makes
"column already exists" indistinguishable from a real failure.

Foreign keys **are** enforced (`PRAGMA foreign_keys=ON` in both connection
helpers). Before deploying against an existing database, run
`python3 scripts/check_integrity.py` — one that ran without enforcement may hold
orphans that will make new writes fail. It also reports balance drift and loan
payments or trades whose ledger rows no longer match. To check before an upgrade,
point `--db` at a copy of a backup: opening a database applies the migrations.

### Mutation Error Handling Pattern

Always add error handlers to mutations to display backend error messages to users:

```typescript
const deleteMutation = useMutation({
  mutationFn: (id: number) => api.deleteItem(id),
  onSuccess: () => {
    queryClient.invalidateQueries({ queryKey: ['items'] });
    alert('Item deleted successfully!');
  },
  onError: (error: any) => {
    console.error('Failed to delete item:', error);
    const errorMessage = error.response?.data?.detail || error.message || 'Unknown error';
    alert(`Failed to delete item: ${errorMessage}`);
  },
});
```

This pattern ensures backend validation errors (like "Cannot delete security that is used by existing holdings") are properly displayed to users.

## Important Notes

- **Shared modules**: Core Python modules (`database.py`, `categorizer.py`, etc.) live in `app/` and are shared by the backend API routers
- **One database instance**: routers take it from `backend/deps.py`, never by constructing their own
- **Route functions are `def`, not `async def`**: everything they call is blocking, so FastAPI must run them in its threadpool. An `async def` route without an `await` blocks every other request
- **PYTHONPATH**: Backend expects PYTHONPATH to include project root for imports to work
- **Authentication**: All API endpoints (except `/api/auth/*` and `/health`) require JWT authentication
- **Sign-in security** (2.17): lockout is per address (`AuthManager.lockout`, counted from `login_history`: 5 failures per address in 15 min, 30 per account in an hour; wrong MFA codes count). The client address is `CF-Connecting-IP` (Cloudflare tunnel), else nginx's `X-Real-IP` (`client_ip`). Tokens carry the user's `token_version` (`tv`): a password change or `/auth/logout-all` bumps it. Refresh tokens carry the sign-in time (`sess`), capped at 30 days. A TOTP code is accepted once (`mfa_last_step`). A pending password change is enforced in `get_current_user`.
- **Phone access keys** (`device_keys`, prefix `mfk_`, only a SHA-256 hash stored): created by the phone app from a signed-in session, read-only (GET only, plus `DELETE /auth/device-keys/current`), never admin, valid until revoked (Security page, or the phone itself). nginx rate-limits `/api/auth/(token|mfa/verify|refresh)` and sends a Content-Security-Policy
- **Date formats**: Backend expects ISO format strings (YYYY-MM-DD), frontend uses date-fns for parsing/formatting
- **Error handling**: Backend uses FastAPI HTTPException, frontend uses axios interceptors for global error handling
- **Database ownership**: The database file (`data/finance.db`) may be owned by root. If encountering "readonly database" errors, run: `sudo chown fab:fab "$DATA_DIR/finance.db"`

## Balance Management Architecture

The system uses a **hybrid approach** for account balance tracking:

### Stored Balance (Fast)
- Account balances are stored in the `accounts.balance` column
- Updated incrementally when transactions are created/updated/deleted via `_update_account_balance()`
- Fast for normal operations but can drift due to bugs

### Balance Recalculation (Accurate)
- **Manual**: "Recalculate Balances" button in AccountsPage UI calls `POST /api/accounts/recalculate-balances`
- **Auto (Debug)**: Enable via Settings > Debug Settings > Auto-Recalculate Balances
- Recalculates by summing all confirmed transactions: `SELECT SUM(amount) FROM transactions WHERE account_id = ? AND confirmed = 1`
- Script available: `python3 scripts/recalculate_balances.py [--dry-run]`

### Editing an Account
`update_account` never sets `balance` (the API drops it: the edit form sends back the value it loaded). A new `opening_balance` or `opening_date` rebuilds that account from its ledger (`_rebuild_account_balance`, which also re-flags historical rows); the `currency` cannot change once the account has transactions (`_ACCOUNT_USE`, also returned as `transaction_count`).

### Transaction Amount Sign Conventions
**Critical**: Transaction amounts are stored with their sign in the database:
- **Expenses**: Negative amounts (e.g., -50.00)
- **Income**: Positive amounts (e.g., +1000.00)
- **Transfers**: Sign depends on direction (negative from source, positive to destination)

The `_update_account_balance()` method applies the signed amount directly:
```python
# For all transaction types (income, expense, transfer):
cursor.execute("UPDATE accounts SET balance = balance + ? WHERE id = ?", (amount, account_id))
```

When deleting transactions, reverse the sign:
```python
self._update_account_balance(cursor, account_id, -transaction['amount'], category)
```

### Investment Transactions and Linked Accounts
Investment transactions create **two records**:
1. **Investment transaction** (`investment_transactions` table)
2. **Linked transaction** (`transactions` table) - records cash movement in the linked checking/savings account

**Critical Pattern**:
```python
# When creating investment buy transaction:
cash_impact = -(total_amount + fees + tax)  # Negative for purchases
# Store with correct sign (NOT abs value):
cursor.execute("INSERT INTO transactions (..., amount, ...) VALUES (..., ?, ...)", (cash_impact,))
```

When deleting investment transactions, the system:
1. Reverses the linked account balance by the cash impact amount
2. Deletes the linked transaction
3. Deletes the investment transaction

**Common Bug Pattern**: Using `abs(cash_impact)` when storing linked transactions causes balance reversals to go in the wrong direction.

**Locked rows**: rows written by a loan payment or a trade (`_linked_row_lock` in `database.py`) refuse changes to `_LOCKED_ROW_COLUMNS` and deletion through `update_transaction` / `delete_transaction`. Their own paths (`delete_debt_payment`, the investment transaction methods) write directly.

**The two rows of a transfer**: the sending row is written first, so it has the lower id; the list reports `transfer_side` ('sending' / 'receiving'). The receiving row is edited through its sending row (`_receiving_side_lock` refuses its `_LOCKED_ROW_COLUMNS`; deleting it still removes both). Editing it as if it were the transfer used to turn the transfer round; the Data check repair `reversed_transfers` turns such pairs back.

## Core Database Tables

Key tables for reference when implementing features:

- `users` - Authentication (username, password_hash, mfa_enabled, role)
- `accounts` - Bank accounts (bank_id, owner_id, balance, currency, account_type)
- `transactions` - Core ledger (account_id, date, amount, type_id, subtype_id, description, tags)
- `transaction_types` - Category level 1 (Income, Expense, Transfer)
- `transaction_subtypes` - Category level 2 (Groceries, Salary, etc.)
- `envelopes` - Savings goals (target_amount, current_amount, deadline)
- `debts` - Loan tracking (principal_amount, current_balance, interest_rate, payment_day)
- `investment_holdings` - Portfolio (security_id, account_id, quantity, current_price)
- `securities` - Investment master list (symbol, name, isin, investment_type, currency)
- `budgets` - Budget limits (category, limit, period)

## Field Mapping Conventions

Some API routers use field name mapping for better API semantics:

```python
# Example from debts.py - database uses different names than API
api_debt = {
    'creditor': debt.get('name'),          # DB: name → API: creditor
    'original_amount': debt.get('principal_amount'),  # DB: principal_amount → API: original_amount
    'current_balance': debt.get('current_balance'),   # Same name
}
```

When working with API endpoints, check for field mapping in the router file if database field names don't match API request/response field names.

## Debug Settings

The application includes comprehensive debug settings accessible via **Settings page > Debug Settings**:

### Master Debug Toggle
- `debug_mode` - Enables all debug features when turned on
- Settings stored in `preferences` table (per-user)
- Also cached in `localStorage` as `debug_settings` for quick access

### Individual Debug Options (visible when debug_mode = true)
1. **Auto-Recalculate Balances**: Recalculates account balances on AccountsPage load
2. **Show Debug Logs**: Enables `[DEBUG]` console logs throughout the app
3. **Log API Calls**: Logs all API requests/responses with `[DEBUG API]` prefix
4. **Log Transaction Operations**: Logs transaction CRUD operations

### Debug Log Format
```javascript
[DEBUG] Auto-recalculating balances on page load...
[DEBUG API] → POST /api/accounts/recalculate-balances
[DEBUG API] ← 200 POST /api/accounts/recalculate-balances { data: {...} }
```

### Implementation Details
- Backend: `backend/api/settings.py` stores/retrieves debug preferences
- Frontend: `frontend/src/services/api.ts` axios interceptors check `localStorage.debug_settings`
- Settings sync: `SettingsPage.tsx` syncs backend settings to localStorage on change

## Utility Scripts

Located in `scripts/` directory:

### Balance Management
- `recalculate_balances.py` - Recalculate all account balances from transactions
  - Usage: `python3 scripts/recalculate_balances.py [--dry-run]`
  - Shows which accounts have mismatches and updates them

### Investment Transaction Fixes
- `fix_investment_transaction_signs.py` - Fix incorrectly signed investment transactions
  - Finds linked transactions with wrong sign (purchases stored as positive instead of negative)
  - Interactive: asks for confirmation before making changes
  - Should be run once after fixing the investment transaction bug
- `fix_dividend_totals.py` - Repair dividends stored with a total of 0 (was an API endpoint)
  - Usage: `python3 scripts/fix_dividend_totals.py [--apply]` (reports only by default)
- `fix_refund_owners.py` - Give old refunds the owner of the expense they pay back
  - Usage: `python3 scripts/fix_refund_owners.py [--apply]` (reports only by default)

## API Interceptor Debug Logging

The axios instance in `services/api.ts` includes debug logging that can be toggled via Settings:

```typescript
// Checks localStorage for debug settings
const isDebugEnabled = () => {
  const debugSettings = localStorage.getItem('debug_settings');
  return settings.debug_show_logs || settings.debug_log_api_calls;
};

// Request interceptor logs outgoing requests
api.interceptors.request.use((config) => {
  if (isDebugEnabled()) {
    console.log(`[DEBUG API] → ${config.method.toUpperCase()} ${config.url}`);
  }
});

// Response interceptor logs responses and errors
api.interceptors.response.use((response) => {
  if (isDebugEnabled()) {
    console.log(`[DEBUG API] ← ${response.status} ${response.config.method.toUpperCase()} ${response.config.url}`);
  }
});
```

This provides comprehensive visibility into API communication without modifying code or using external tools.


## Testing

The suite lives in `app/tests/` and covers the money paths specifically:

- `test_balance_invariants.py` — `balance == opening_balance + SUM(confirmed, non-historical)`, held across create, edit, delete, transfer, retarget, and failure
- `test_investment_cash_invariants.py` — the linked cash row must match the investment in sign and magnitude
- `test_referential_integrity.py` — foreign keys and cascades as actually enforced
- `test_exchange_rate_history.py` — conversion at the transaction's own date
- `test_release_2_11_1.py` — loans, locked rows and refunds through the real API routes, using the `api` fixture in `conftest.py`
- `test_transfer_sides.py` — editing either row of a transfer, and the repair for transfers booked the other way round
- `test_account_edits.py` — account edits keep the balance, fix the currency, and rebuild after an opening change
- `test_sign_in_security.py` — lockout per address, MFA codes, token versions, the 30-day cap and phone keys, through the real auth routes
- `test_report_conversions.py` — the reports read the exchange rates once per request, not once per amount, and still convert
- `frontend/e2e/` — Playwright against the real API on invented data: `cd frontend && npm run test:e2e` (uses the installed Chrome, and `.venv-dev`)

Any change touching balances must keep these green. They exist because the
counter drifted silently for months.
