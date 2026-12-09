# MyFinance compared with the finance and investment app landscape

Reviewed on 2026-12-01 at version 2.29.0 (uncommitted work on `main`), against the brief "Finance and investment app landscape" (research date 2026-12-01). I read the code but did not change it. Paths are relative to `myfinanceapp/`.

## Summary

- **Assumed audience (not stated in the brief; inferred from `app/CLAUDE.md` and the code):** one household of two people in Europe (EUR/SEK/DKK seeded, ECB rates, Revolut and French bank CSVs, assurance-vie "fonds euros", REWE and Trade Republic). The app is self-hosted as a Home Assistant add-on, is not offered as a hosted service, and covers **both budgeting and investing**. The second user is not technical, which shapes every recommendation below.
- **It targets the market gap the brief describes**: budgeting and portfolio tracking in one self-hosted app. The budgeting half is mature: category budgets with alerts, envelopes, refunds, loans, bank-CSV reconciliation and a spending forecast. The investing half handles valuation and bookkeeping well but its analytics are basic: no time- or money-weighted return, no benchmark, no look-through, no dividend forecast.
- **Where it is ahead:** money correctness (invariant tests, an integrity checker, locked rows), multi-currency conversion at each transaction's date, simple self-hosting (1 container, SQLite, verified backups), and sign-in security.
- **Where it is behind:** investment analytics, ways to get data in (no aggregator, PDF or trade import), categorization rules, recurring bills, asset coverage (4 account kinds, no real estate or joint ownership), data export, and an API for scripts or agents.
- **Engineering:** 47 test files and CI on every push. Weak spots: the pinned 2023-era Python stack, which blocks newer base images, and Dependabot not covering this add-on.

## What CLAUDE.md tells us

The file is `app/CLAUDE.md`. The repository root has no `CLAUDE.md` or `AGENTS.md`, and the root `README.md` does not list this add-on. Rules that shape the plan:

1. **The non-technical-user test.** "A feature she cannot work out on her own is not done." Fields need everyday-word hints, there are no internal terms (`holding`, `ledger`), and no dead ends. Every gap below has to be judged by what *she* sees. TWR/IRR jargon, for example, must be shown as "your yearly return".
2. **Shared components, not copies:** `AccountOptions`, `TransactionDialog`, `SPECIAL_ENTRIES`, `TradeFields`, `StatementValueDialog`. Anything she might add must be reachable from the add-transaction dialog.
3. **Planned work comes first and needs a go:** Wallet-payment capture (step 1 shipped in 2.29.0 as `api/capture.py`) and REWE eBon reading over IMAP. "Everything in our own apps, not through Home Assistant or n8n."
4. **Workflow:** present the plan and wait; work on `main` with no branches; the user tests in production; release = bump 4 files + a changelog written for her.
5. **Web only by default.** The Flutter phone app (`ha-addonsfab-mobile`) is read-only except for the capture endpoint. Keep the API fields it reads working. No narrow-screen tweaks unless asked.
6. **Money rules:** signed amounts, the stored balance equals the ledger (`test_balance_invariants.py`), statement values override every valuation, a flow converts at its own date and a balance at today's rate, and rates are read once per request through `RateBook`.
7. **Schema:** idempotent `PRAGMA table_info`-guarded ALTERs, bump `SCHEMA_VERSION` (now 12), foreign keys enforced, never a bare `except` around a migration.
8. **Tests** go through real routes (the `api` fixture) and never touch the network (fake ECB).
9. **Security:** phone keys are read-only; every endpoint except `/api/auth/*` and `/health` needs a token.

## My app profile

| Dimension | Finding | Evidence |
|---|---|---|
| Architecture | Monolith: FastAPI (Python 3.12) and React 18 + TypeScript + Vite, in one container. Nearly all business logic is in one 7,770-line `database.py`. A separate Flutter Android app (read-only) uses the same REST API; the two share no logic. | `app/database.py`, `app/backend/main.py`, `app/backend/api/*.py` (19 routers, ~203 routes), `frontend/package.json`, `app/CLAUDE.md` § Working on this repository |
| Data model | Single-entry ledger with signed amounts. Transfers are two linked rows (`linked_transfer_id`, with `transfer_amount` across currencies); it is not double-entry. Entities: owners, banks, accounts (`cash`/`investment`/`savings`/`checking`), categories → subcategories, recipients, securities (`stock`/`etf`/`mutual_fund`/`bond`/`crypto`, with ISIN, sector, country), holdings, trades (`buy`/`sell`/`dividend`), debts with amortization, debt payments, budgets (monthly/yearly), envelopes (savings goals), refunds (`refund_of_id`), statement values, work profiles, tags (text column). Multi-currency with dated rates. | `app/database.py:661` (owners), `:739-752` (accounts CHECK), `:975-989` (securities), `:1171` (trade types), `:854` (debts), `:894` (budgets), `:812` (envelopes), `:792` (tags) |
| Storage and sync | Server-side SQLite in WAL mode under `DATA_DIR`. No local-first, offline mode or sync. Backups use SQLite's online backup with checksum and `integrity_check`, plus a `pre_restore` copy; off-site copies go to WebDAV or Google Cloud Storage. Export: transactions as CSV only. `export_to_json` exists in `database.py` but no route calls it. No import from other apps' formats. | `app/backup_manager.py`, `app/cloud_backup.py`, `app/backend/api/backups.py`, `app/backend/api/transactions.py:1063-1091` |
| Data ingestion | Manual entry through one `TransactionDialog`. Bank CSV import with saved column profiles, encoding sniffing, European and US amount formats, Revolut multi-product handling, and matching against the ledger. ML category suggestions (TF-IDF + Naive Bayes). Prices from Yahoo (`yfinance`, daily, optional proxy); ISIN lookup through OpenFIGI; ECB rates from frankfurter.dev. New in 2.29.0: the phone collects Google Wallet, Samsung Wallet and Trade Republic notifications (stored only, not turned into lines yet). No bank or broker aggregator, no PDF import, no trade CSV import. | `app/backend/api/reconciliation.py`, `app/categorizer.py`, `app/price_refresh.py`, `app/isin_lookup.py:39`, `app/exchange_rates.py`, `app/backend/api/capture.py` |
| Investment analytics | For a period: start and end value, net contributed, market gain, realised gains, dividends (by month), fees and tax, value-vs-contributed curve, allocation by security type and subcategory, weight per holding. Percentages are simple ratios: gain ÷ (start value + bought), dividend yield on average value. **No TWR, no MWR/IRR, no benchmark, no allocation by country or sector** (although `securities` stores both), no look-through, no dividend forecast, no rebalancing targets. | `app/portfolio.py:348-484`, `frontend/src/components/reports/InvestmentsReport.tsx` |
| Budgeting and cash flow | Category limits per owner, monthly or yearly (yearly counts from 1 January). Alerts at 90%, when over, and at custom levels, in-app and on Signal. Envelopes are savings goals with a target and deadline, not zero-based envelopes. Refunds, including split refunds. Next-month forecast built from detected monthly and periodic bills plus capped category averages, with its measured past error shown. Work Hours ("≈ 3 h of work"). Recurring transactions were **removed**. No rules engine. | `app/budget_alerts.py`, `app/signal_notify.py`, `app/predictions.py:1-23`, `app/database.py:1322` (recurring dropped), `app/backend/api/envelopes.py`, `frontend/src/pages/WorkHoursPage.tsx` |
| Net worth and asset coverage | Net worth now, trend and change over time, each trend point at its own date's rates. Accounts plus holdings (including crypto as a security type), debts as liabilities, statement values for contracts with no market price (fonds euros, gold savings). No real estate, vehicles, private investments or equity compensation. Each account has a single owner, so there is no joint or partial ownership and no entities. | `app/backend/api/reports.py:177-458`, `app/database.py:739-752`, `frontend/src/components/StatementValueDialog.tsx` |
| API and agent surface | Full REST API (every screen uses it), JWT access and refresh tokens, OpenAPI at `/docs` outside production. Phone access keys (`mfk_`, hashed, read-only except capture). No general API tokens for scripts, no webhooks, no MCP server, no AI assistant. | `app/backend/main.py:79-97`, `app/auth.py`, `app/backend/api/auth.py`, `app/backend/api/capture.py` |
| Extensibility | None for users: no plugins, hooks, scripting or rules. Repair and diagnostic scripts exist for the maintainer. | `app/scripts/`, `app/integrity.py` |
| Deployment | One Home Assistant add-on container: supervisord runs nginx (8501) and uvicorn, with SQLite. Supervisor builds the image locally (no `image:` key). `config.yaml` lists amd64/aarch64/armv7/armhf; the Docker label adds i386; the root README only shows amd64. Only amd64 is known to be used. Not found: RAM measurements, a standalone docker-compose for use outside HA, a managed host. Python is pinned to Alpine 3.21 because `pydantic-core 2.14.6` has no 3.14 wheel. | `config.yaml`, `build.yaml`, `Dockerfile`, `supervisord.conf`, `run.sh` |
| Platforms | Website (desktop-first) and a read-only Android Flutter app that updates itself from the server (2.29.0). No iOS app, desktop app or PWA manifest. | `frontend/`, `app/backend/api/phone_app.py`, `app/CLAUDE.md` § Web only |
| Privacy and security | Data on the user's own server. Password + TOTP MFA (single-use codes), backup codes, lockout per address and per account, `token_version` revocation, 30-day refresh cap, nginx rate limit on sign-in, strict CSP. No OIDC. **Outbound calls:** Yahoo, OpenFIGI, frankfurter.dev, and Google Fonts on every page load (`index.css` `@import`). No encryption at rest found. No telemetry found. | `app/auth.py`, `app/backend/api/auth.py`, `nginx.conf:15-34, 99-105`, `frontend/src/index.css:1` |
| UX and design | shadcn-style kit (Radix + Tailwind) in `components/shadcn/`, lucide icons, Recharts + Nivo charts. Dark "glass" theme only. Fixed dashboard (5 KPI cards + about 8 cards). Menu grouped by how often each page is used. Plain-language helper text and changelog. See Design review. | `frontend/tailwind.config.cjs`, `frontend/src/components/Layout.tsx:44-97`, `frontend/src/pages/DashboardPage.tsx:478-1472` |
| Engineering quality | 47 pytest files that pin money invariants and every release through real routes. Playwright e2e on invented data (not in CI). CI: pytest + coverage, `tsc`, eslint with 0 warnings, build, and a data-hygiene check; a pre-commit hook refuses SQLite files. TypeScript strict typing; Pydantic models. Idempotent migrations with `SCHEMA_VERSION`. A user-facing `CHANGELOG.md` (99 releases). `CLAUDE.md` acts as a partial design and product doc. Weak spots: very large files (`database.py` 7.8k lines, `ReportsPage.tsx` 3.4k), dependencies pinned in 2023 (FastAPI 0.109, Pydantic 2.5, pandas 2.1.3), Dependabot covers only `traccar-backend`, unused dependencies (`apprise`, `@tremor` in the Tailwind content path), no `DESIGN.md` or `PRODUCT.md`. | `app/tests/`, `frontend/e2e/`, `../.github/workflows/ci.yml`, `../.githooks/pre-commit`, `../.github/dependabot.yml`, `app/backend/requirements.txt` |

## Rubric table

| # | Dimension | Compared with | Verdict | Why |
|---|---|---|---|---|
| 1 | Architecture | Actual (`loot-core`), Wealthfolio (shared Rust core), Firefly III | **Behind** (by choice) | A monolith with no core shared with the Flutter client. Fine while the mobile app stays read-only. |
| 2 | Data model | Firefly III, Ghostfolio, Actual | **On par** | Not double-entry like Firefly, but the balance invariants are enforced and tested. Ahead of Ghostfolio and Actual on combining cash, budgets, debts and holdings, and on dated multi-currency conversion. |
| 3 | Storage and sync | Actual, Wealthfolio, Ghostfolio | **Behind** on export and portability; **ahead** on backup safety; local-first **not applicable** | Only a transactions CSV leaves the app in an open format. |
| 4 | Data ingestion | Actual (aggregators), Portfolio Performance (PDF), Finanzfluss Copilot (350+ providers) | **Behind** | Strong bank-CSV import, but no aggregator, PDF or trade import. The notification capture is promising. |
| 5 | Investment analytics | Wealthfolio, Portfolio Performance, Ghostfolio, Parqet | **Behind** | No TWR/MWR, no benchmark, no look-through, no forecast. Ahead only on statement-value contracts (fonds euros). |
| 6 | Budgeting and cash flow | Monarch, YNAB, Actual, Firefly III | **On par** | Alerts, yearly budgets, refunds and a forecast with measured error are good. Missing: rules, recurring bills, a zero-based mode. |
| 7 | Net worth and asset coverage | Kubera, Monarch, Sure | **Behind** | 4 account kinds; no real estate, vehicles or joint ownership. |
| 8 | API and agent surface | Firefly III, Ghostfolio (MCP), Sure | **Behind** | A complete REST API, but no user-made tokens and no MCP. |
| 9 | Extensibility | Wealthfolio add-ons, Fava hooks, Firefly rules | **Behind** | No extension points. |
| 10 | Deployment | Actual (1 container), Ghostfolio (3 containers) | **Ahead** inside Home Assistant; **behind** outside it | 1 container with SQLite, but there is no compose file for non-HA users and the ARM targets are unverified. |
| 11 | Platforms | Wealthfolio, Actual, Copilot | **Behind** (by choice) | Web + read-only Android app; no iOS or PWA. |
| 12 | Privacy and security | Ghostfolio, Firefly III, Finanzfluss | **Ahead** on sign-in security; **on par** on where data lives | Self-hosted, MFA, revocation, CSP. Google Fonts leaks each visit; no encryption at rest; no OIDC. |
| 13 | UX and design | Monarch, Copilot, Actual | **On par** for a self-hosted app; **behind** the paid apps | A consistent kit and a plain-language rule, but dark-only, a fixed dashboard and very large pages. |
| 14 | Engineering quality | Actual, Ghostfolio | **On par** | Tests on money paths are better than average. Behind on dependency upkeep and design/product docs. |

### Pattern checklist from the brief

| Pattern | State |
|---|---|
| One core shared across clients | No (Flutter client duplicates the display logic; read-only) |
| Local-first, account-free | No (server + sign-in; by design) |
| REST API covering all features, token auth | Partly: full coverage, JWT; no user-created tokens |
| MCP / agent-friendly API | No |
| Extension points | No |
| TWR and MWR | No |
| Benchmark comparison | No |
| ETF look-through | No (country and sector columns exist but are unused in reports) |
| Dividend calendar and forecast | Past dividends by month only |
| Broker/bank import, several providers + CSV/PDF fallback | CSV only (+ notification capture under way) |
| Configurable home screen | No (only sidebar groups can be folded) |
| Switchable budgeting models | Category limits + savings envelopes; not switchable |
| Entity-aware net worth | Owners only; no partial ownership |
| Wide asset coverage | No |
| Native feel or deliberate trade-off | Deliberate: web-only, desktop-first |
| Simple self-hosting | Yes (1 container) |
| Data residency stated | Implicitly (own server); not stated to the user |
| `DESIGN.md` / `PRODUCT.md` | No (`CLAUDE.md` covers part of it) |

## Top gaps

| # | What is missing | Who does it well | Effort | Where it would land |
|---|---|---|---|---|
| 1 | **Your yearly return**: money-weighted return (XIRR) per holding and portfolio, plus time-weighted return for comparisons. Today's `market_gain_pct` is a simple ratio that is distorted by the timing of buys and sells. | Portfolio Performance, Wealthfolio | M | `app/portfolio.py` (`investment_report`, new `_xirr`/`_twr` using the existing `_Position.value_on`), `frontend/src/components/reports/InvestmentsReport.tsx` |
| 2 | **Benchmark line** (e.g. an MSCI World ETF) on the value curve, using the same contributions. | Ghostfolio, Copilot | S–M (after #1) | `app/price_refresh.py` / `price_history` for the index, a `user_preferences` key for the chosen benchmark, `InvestmentsReport.tsx` |
| 3 | **Categorization rules** ("REWE → Groceries", "contains NETFLIX → Subscriptions"), applied on import, capture and manual entry, ahead of the ML suggestion. | Firefly III (rule engine), Copilot (learns from corrections) | M | New `category_rules` table in `app/database.py`, used by `app/backend/api/reconciliation.py`, `capture.py` and `categorizer.py`; edited on the Categories page |
| 4 | **Upcoming bills**: a list or calendar of expected recurring payments. Recurring transactions were removed (`database.py:1322`), but `predictions.py` already detects monthly and periodic bills. | Firefly III, Monarch | S–M | `app/predictions.py` → new `/api/reports/upcoming-bills`, a Dashboard card |
| 5 | **Allocation by country and sector** using the `securities.country`/`sector` columns, then optional ETF look-through. | Parqet X-Ray | S (columns) / L (true look-through needs holdings data with no free source) | `app/portfolio.py` (`allocation`), `InvestmentsReport.tsx`, `SecurityDialog.tsx` (fill the fields) |
| 6 | **Dividend forecast and calendar**: the next 12 months, from past payments per holding. | Finanzfluss Copilot, Parqet Plus | S–M | `app/portfolio.py` (from `dividends_by_month` per holding), `InvestmentsReport.tsx` |
| 7 | **Wider assets and joint ownership**: house, car, gold, private loans as valued items; an account owned by both partners counted at each one's share. | Kubera, Monarch, Sure | M–L | `accounts.account_type` CHECK (`database.py:743`), owner split table, statement-value logic, `AccountOptions.tsx`, net worth reports |
| 8 | **Full export in an open format** (all entities as JSON/CSV zip) for data portability, separate from SQLite backups. | Firefly III (API/CSV), Actual, Ghostfolio (JSON export) | S | Route on `app/backend/api/backups.py` using the unused `export_to_json`; a button on BackupPage |
| 9 | **Dependency upkeep**: the 2023 pins block Alpine/Python 3.14 base images, and Dependabot ignores this add-on (pip and npm). | Actual, Ghostfolio (current stacks, automated updates) | M | `app/backend/requirements.txt`, `frontend/package.json`, `build.yaml`, `../.github/dependabot.yml` |
| 10 | **Read-only token API + MCP server** so a script or an AI assistant can answer "what did we spend on food this year?" without a browser session. | Ghostfolio (`/api/v1` + experimental `/mcp`), Sure, Kubera | M | Reuse `device_keys` with a scope, new `app/backend/api/mcp.py`, Security page |

Next in line: a light theme and accessibility pass; a configurable dashboard (Monarch); PDF statement import for Trade Republic and broker documents (Portfolio Performance); a bank aggregator such as Enable Banking for Europe (Actual); a zero-based budgeting mode (YNAB, Actual); a compose file for use outside Home Assistant; splitting `database.py` and `ReportsPage.tsx`.

## Strengths

1. **Money correctness as a discipline.** Signed-amount rules, a stored balance tested against the ledger after every kind of write, locked trade and loan rows, `integrity.py` repairs with previews, and a test per release. Few of the reference apps document anything like this. Keep `test_balance_invariants.py` as the gate.
2. **Real multi-currency.** Each flow converts at its own date's ECB rate, balances at today's, through one `RateBook`. This is ahead of Actual and on par with or ahead of Ghostfolio for a SEK/DKK/EUR household.
3. **Budgeting, investing and debts in one self-hosted app**: the market gap the brief describes. Refunds, loans received, statement values for fonds euros and Work Hours are features no reference app in the brief lists.
4. **Simple, safe self-hosting.** One container with SQLite, online backups with integrity checks and a `pre_restore` copy, WebDAV/GCS off-site copies, and installation from Home Assistant.
5. **Built for the second user.** The plain-language rule, one shared dialog for every kind of entry, a changelog written for her, alerts where she already looks (bell, Signal), and serious sign-in security (MFA, lockout, revocation, read-only phone keys).

## Design review

**Method:** I read the code. I could not run the app here: the machine has only Python 3.14 and `CLAUDE.md` notes the pinned pandas does not build on it. Every judgment below comes from the code and needs checking in a browser.

What the code shows:

- **Design system:** one consistent kit (`frontend/src/components/shadcn/`, Radix + Tailwind) with tokens in `tailwind.config.cjs` (primary, success, error, warning, info, background, surface). Material-UI was removed. **However**, the pages contain 143 hard-coded hex colours that bypass the tokens, and two chart libraries (Recharts and Nivo) can drift apart in look.
- **Theme:** dark "glass" only (`background #040617`, translucent surfaces, `backdrop-blur`). `darkMode: 'class'` is set but there are 0 `dark:` variants, so a light theme would be a token rewrite, not a toggle. Monarch and Copilot both offer light themes; worth asking the second user.
- **Dashboard:** a fixed layout (greeting, 5 KPI cards, about 8 cards including the forecast). It is not configurable as Monarch's is. The page is 1,540 lines.
- **Navigation:** groups ordered by frequency (Daily, Wealth, Planning, Analysis, Organise, System), sections can be folded and are remembered. Clear and close to Monarch's approach.
- **Plain language:** `FormField` has `helperText`, and `CLAUDE.md` makes hints mandatory. Only 1 page uses the shared `EmptyState` component; the others write their own empty text (not checked one by one), which works against "same thing, same look".
- **Accessibility:** Radix gives keyboard handling and focus management in dialogs and selects. There are 43 `aria-*` attributes across `src/`; `<html lang="en">` is set. Contrast of muted text on translucent dark surfaces is the likely weak point: **not verified**.
- **Responsiveness:** desktop-first (4 breakpoint classes on the dashboard). This is by design ("no narrow-screen tweaks unless asked"), with the phone app as the mobile surface.
- **Privacy in design:** the Inter font is loaded from Google Fonts on every visit (`index.css:1`, allowed by the CSP). Bundling it would remove the only third-party request a page view makes.
- **Leftovers:** `@tremor` in the Tailwind content globs with no dependency on it; `ReportsPage.tsx` at 3,391 lines.

Not verifiable without a running UI: actual contrast and legibility, chart readability, keyboard flow through `TransactionDialog`, load time on the HA host, how long the first sign-in takes to reach useful data, and whether the second user finds her way. The last one is the real test under `CLAUDE.md`.

## Implementation plan

The ordering assumes the **planned work in `CLAUDE.md` comes first** (Wallet capture step 2, then REWE eBon), and that each step below waits for your go and ships as its own release (4-file bump, changelog written for her, tests through the API).

| Step | What she will see | Depends on | Notes / conflicts |
|---|---|---|---|
| 0 | Nothing (maintenance): Dependabot for `/myfinanceapp/app/backend` (pip) and `/myfinanceapp/frontend` (npm); unused `apprise` and `@tremor` removed; Inter bundled locally and `fonts.googleapis.com` dropped from the CSP. | – | Docs and config only, except the font change. No conflict. |
| 1 | **Planned:** Wallet notifications become lines "To review" that count towards budgets; per-shop "add automatically". | 2.29.0 capture | Already agreed in `CLAUDE.md`. Build it on step 2's rules rather than a separate per-shop setting, so there is one place to say "this shop → this category". |
| 2 | **Categorization rules**: on the Categories page, "Lines from REWE go to Groceries". A correction in the transaction window offers "Always do this for REWE?". Applied on import, capture and entry. | – | Fits the shared-component rule if the rule editor is one component, reachable from `TransactionDialog`. |
| 3 | **Planned:** REWE eBon receipts attached to the matching line. | 1, 2 | Already agreed. |
| 4 | **Upcoming bills** card on the Dashboard: "Rent €1,200 on the 1st, Car insurance €480 in March". | – | ⚠ Recurring transactions were deliberately removed. This step only *shows* what `predictions.py` already detects and writes nothing. Ask why they were removed before going further. |
| 5 | **Your yearly return** in Reports › Investments: "Your investments grew 6.2% a year (after your deposits)", per holding and in total. | – | Money rule: valuations must go through `_stated_value` (fonds euros). Never show "IRR" or "TWR" on screen; use a hint under the figure. |
| 6 | **Compared with the world market**: a second line on the value chart, "if the same deposits had gone into an MSCI World fund". | 5 | Tests need a fake price source (no network in tests, like the fake ECB). |
| 7 | **Where your money is invested**: by country and sector, then dividends expected over the next 12 months. | 5 | Needs country and sector filled for each security: offer them in `SecurityDialog` with an everyday hint; the ISIN lookup could prefill them. |
| 8 | **Download all my data** (one zip of CSV/JSON files) on the Backup page. | – | No conflict. |
| 9 | **House, car, gold and shared accounts**: new account kinds valued by a statement; an account shared 50/50 between both owners. | – | ⚠ Changing the `account_type` CHECK in SQLite needs a table rebuild, which does not fit the "ALTER-only, idempotent" migration convention. Agree a rebuild pattern first, test it on a backup copy, and ship it with `check_integrity.py`. Shared ownership touches every per-owner total (budgets, Work Hours, refunds keep owner), so it is L. |
| 10 | **Ask MyFinance** (optional): a read-only key for scripts, and an MCP endpoint, so an assistant can answer questions about her spending. | 8 | ⚠ Privacy decision for you. Keys must stay read-only like phone keys; anything that writes would conflict with that rule. Sending ledger data to a hosted LLM needs her consent too. |
| 11 | **Python stack upgrade** (FastAPI, Pydantic, pandas → current; Alpine base unpinned). | 0 | Nothing for her, but it unblocks newer base images. Run on a copy of the real database with `check_integrity.py` first. |
| 12 | **Design pass**: light theme option, hex colours → tokens, `EmptyState` everywhere, contrast check. | – | No conflict; ask her whether she wants a light theme at all. |

Out of scope by `CLAUDE.md`: local-first or offline sync, iOS/desktop clients, and a shared core with the Flutter app ("web only by default"). A bank aggregator conflicts with "everything in our own apps" only if it means a third-party service; flag it before choosing one.

### What to add to CLAUDE.md if you adopt the plan

- **Returns:** which formula backs each figure (XIRR for "yearly return", TWR for the benchmark), and that both use `_stated_value`.
- **Benchmark:** the data source, where its prices live (`price_history` or its own table), and the fake source used in tests.
- **Rules:** their order of precedence (rule > ML suggestion > none), where they apply (import, capture, manual entry), and how they relate to "add automatically" for Wallet lines.
- **Asset kinds and ownership:** the new account kinds under Money rules, how a shared account splits per owner in every total, and the agreed table-rebuild migration pattern.
- **Export contract:** which files and fields the "all my data" zip contains, so the format stays stable.
- **API keys / MCP:** scopes (read-only), how they are created and revoked, and what may be sent to an assistant.
- **Dependencies:** Dependabot now covers this add-on; the base-image pin and why.
- **Design:** a pointer to a `DESIGN.md` (tokens, no hard-coded colours, `EmptyState`, chart library choice) if you want one, as Actual keeps.

## Roadmap to par (agreed on 2026-12-02)

**Done:** steps 1 to 5 and 8 to 11 (2.29.2 to 2.37.0). **Waiting on the user:** step 6 (real Wallet notifications and the card-to-account mapping). **On hold:** step 7. **Dropped:** step 12.

Each step waits for the user's go and ships as its own release. Proposed order:

1. **Maintenance:**
   - Dependabot for this add-on (pip and npm).
   - Remove `apprise` and `@tremor`.
   - Bundle the Inter font.
2. **"Download all my data"** (all entities, open format; `export_to_json`).
3. **Python stack upgrade:** FastAPI, Pydantic and pandas to current versions; unpin the Alpine base.
4. **New look,** one release, Classic the default (see Design decisions).
5. **Categorization rules:** "REWE → Groceries", applied on import, capture and entry.
6. **Wallet payments become lines "To check"** (agreed in `CLAUDE.md`), with "add automatically" as a rule.
7. ~~REWE receipts from Gmail~~: **on hold since 2026-12-02**. The phone notifications give the amount and shop; no item details are wanted, and REWE is never paid in cash.
8. **Upcoming bills,** read-only, from what `predictions.py` detects.
9. **Yearly return** (XIRR), per holding and in total, respecting statement values.
10. **Where the money is invested,** by country and sector.
11. **Dividends expected over the next 12 months.**
12. ~~More kinds of assets and 50/50 shared accounts~~: **dropped on 2026-12-02**. There is no mortgage and no shared account, and the only loan is within the household (it does not change the household's net worth; the Debts page can hold it as a reminder). Gold already works as an investment account with a statement value.
**Taken out on 2026-12-02:** read-only keys, MCP and a local AI assistant. The user will treat it as a separate side project.

**Dropped by the user on 2026-12-02:** MSCI World comparison, rebalancing hint, Trade Republic trade import.

**Not decided:** splitting the large files and running the browser tests in CI; settling the supported processor types.

**To come back to later (noted on 2026-12-09): fewer Reports tabs.** Three tabs repeat the same figures. Monthly summary and Money flow both show income, expenses, net savings, invested, loan capital repaid, kept in cash and realised gains. Review already covers a month or a whole year. Overview's "Income vs expenses" chart repeats the three cards above it. Merging them would bring Reports from 9 tabs to about 6. The user chose to keep all the tabs for now, because a merge changes where the household looks for things.

Not chased on purpose (ruled out by `CLAUDE.md`): local-first sync, iOS or desktop apps, a code core shared with the phone app.

### Design decisions (agreed on 2026-12-02)

- **Mockup approved:** https://claude.ai/artifact/4a4WjKgaCohs9ZSjZCWDVQ (Dashboard, Transactions, Add a line, Settings › Appearance).
- **Look:**
  - Calm glass at "medium": frosted cards with blur, soft blue, violet and teal glows behind, a thin top highlight.
  - Semi-bold type at most; softened text and accent colours.
  - Smooth chart curves with fading fills; thin rounded bars with gradients.
  - No glow behind each figure and no hover wiggle.
  - Exact colour values are in the mockup's `palette()` / `SOFT` (light and dark).
- **Old and new side by side:** Settings › Appearance › Look: **New look / Classic**, chosen per user and saved with the account. The classic UI stays fully usable; switching is one click and changes nothing in the data.
- **Theme** (new look only): Same as my device / Light / Dark.
- **One release** for the whole new look, not page by page.
- **Narrow screens are in scope:** the website is also used on phones until the phone app is ready.
- **No app-wide person switcher.** Each page keeps its own "whose money" filter.
- **Default:** Classic. Each person switches to the new look when they want to.
- **Classic is kept** until the user and their wife have reviewed the new look; the user will say when it can go.
- **Parts that depend on future features** (payments to check, bills, yearly return, search, category suggestion) are hidden in the first release, and each appears when its feature is built.

## Open questions for me

1. **Audience:** is "one household, self-hosted in Home Assistant, Europe, budgeting and investing equally" right? Should the app ever serve anyone else? That changes how much a compose file, OIDC and the ARM targets matter.
2. **Recurring transactions:** why were they removed? Would a read-only "upcoming bills" list bring back what made them a problem?
3. **Joint accounts:** do you and she hold accounts or a property together that should count half for each?
4. **Benchmark:** which index makes sense to you (MSCI World, CAC 40, an OMX index for SEK), and is Yahoo acceptable as its source?
5. **AI assistant / MCP:** do you want your ledger reachable by an assistant at all, and only a local model or a hosted one too?
6. **Light theme:** does she prefer the dark theme?
7. **Architectures:** `config.yaml` advertises armv7/armhf/aarch64 (the Docker label also lists i386), but only amd64 is known to be used. Keep the claims, test them, or narrow them to amd64?
8. **This file:** I put it in `myfinanceapp/` because the repository root holds several add-ons. Should it move to the root, or be excluded from git?
