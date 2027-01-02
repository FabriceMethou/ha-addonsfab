# CLAUDE.md

MyFinance: a personal finance tracker shipped as a Home Assistant add-on.
FastAPI + SQLite backend in `app/`, React + TypeScript frontend in `../frontend/`.
Multi-owner, multi-currency accounts, budgets, loans, investments, refunds.

## Who uses it: a requirement

The app is used by the user **and by the user's wife**, who is not technical and
discovers each screen without explanation. Every change must be easy for her
to understand and use; a feature she cannot work out on her own is not done.

- **Say what a field is for**, in everyday words: a hint under it ("The account
  the money was paid from"), placeholders that say what to pick. No internal
  terms (`subtype`, `holding`, `ledger`) on screen.
- **No dead ends:** an empty list says why and where to go ("No investment
  account yet: create one on the Accounts page").
- **Same thing, same look, everywhere.** One shared component per kind of
  picker or form, never a copy per page: accounts through `AccountOptions`,
  transactions through `TransactionDialog`, special category entries through
  `SPECIAL_ENTRIES` (`Refunds.tsx`), trades through `TradeFields`.
- **Anything she might add is reachable from the add-transaction dialog**
  (refunds, loan payments, investment trades), not only from its own page.
- In a plan, say what she will see; in the changelog, write so she understands it.

## Planned work (agreed with the user)

Part of this is built; ask before starting the rest.

- **Budgets that follow themselves**, what is left of it. Budget alerts are in
  the app since 2.27.0 (`budget_alerts.py`, the bell; the user chose in-app
  over e-mail), and on **Signal** since 2.28.0 (`signal_notify.py`, to the
  user's own signal-cli-rest-api on TrueNAS, linked to their own account).
  Still to do, agreed: **everything in our own apps, not through Home
  Assistant or n8n.**
  - **Wallet payments**: step 1 (2.29.0) collects the phone's raw
    notifications (`captured_notifications`); **step 2 is built (2.44.0)**
    for Trade Republic and Google Wallet, see *Phone payments* below. The
    user chose to **review every line before it is added** at first; since
    2.67.0 also from the phone app (see *Phone payments*). Still to do,
    agreed: per-shop "add automatically" once trusted; Samsung Wallet once a
    real notification has been collected.
  - **REWE eBon: on hold** (2026-12-02). The Wallet notifications give the
    amount and shop, and the user wants no item details and never pays cash
    at REWE. If it comes back: the server reads Gmail over IMAP (app password
    in the add-on options); the receipt is a text PDF attached to the mail
    (date, SUMME, payment, items); attach it to the matching line, never
    change an amount.

## Working on this repository

- **Present the plan, then wait.** Explore, run tests and scratch experiments
  freely, but show the plan or the findings and wait for the user's go before
  editing any file in the repository.
- **Work on `main`, no branches.** The add-on installs from GitHub `main`, and
  the user tests in production, so a branch is invisible to them. Run
  `git fetch` first: the local `main` has been found commits behind.
- **This is the live copy.** `~/Documents/Development/myfinanceapp/` is an
  older, separate lineage (v2.12). Never fix anything there.
- **Web only by default.** Features target this backend and the website. The
  Flutter app (`myfinance-mobile/`, branch `feature/mobile-app`, in
  the worktree `ha-addonsfab-mobile` beside this repository; never check that
  branch out here) changes only when the user asks for "the mobile". Keep the
  API fields it reads working. No narrow-screen tweaks to web pages unless asked.
- **No bytecode in the tree:** run Python with `PYTHONDONTWRITEBYTECODE=1`, and
  pytest with `-p no:cacheprovider`.
- **graphify is a map, not proof.** `graphify-out/` (local, may be stale) is
  handy for frontend imports (`graphify importers FILE`). It misses calls made
  through `db.`, so find the callers of a backend method with a text search
  before changing or removing it.
- **Commit messages in English** (from 2.19.0 on; older ones are in French),
  ending with the `Co-Authored-By: Claude …` line.

### Shipping a release

1. Bump the version in **four** files: `../config.yaml`, `../Dockerfile`
   (`io.hass.version`), `backend/main.py` (`version=`), `../frontend/package.json`.
   Home Assistant offers the update only when `config.yaml` changes.
2. Add an entry at the top of `../CHANGELOG.md`, written for the user (what
   changes for them, not the code).
3. Commit on `main`, push once the user has approved the change, then check CI:
   `https://api.github.com/repos/FabriceMethou/ha-addonsfab/actions/runs?branch=main`
   (`gh` is not logged in; job logs need auth).

A docs-only change needs no version bump.

**CI** (`.github/workflows/ci.yml`) runs on every push to `main`: pytest on
Python 3.14, `tsc --noEmit`, `npm run lint`, `npm run build`, and a check that
no database, dump, model, virtualenv or `.pyc` is tracked. `.githooks/pre-commit`
(active through `core.hooksPath`) refuses staged SQLite files by their header.

## Commands

```bash
# Backend tests, from app/. Python 3.14, as the add-on image (Alpine 3.24).
# There is no .venv-dev; make a throwaway one outside the repo ($VENV):
#   uv venv --python 3.14 $VENV && uv pip install -p $VENV/bin/python -r ../requirements-dev.txt
PYTHONDONTWRITEBYTECODE=1 JWT_SECRET_KEY=test PYTHONPATH=$PWD \
  $VENV/bin/python -m pytest -p no:cacheprovider tests/ -q

# Backend dev server on :8000 (DATA_DIR holds finance.db and the backups)
JWT_SECRET_KEY=dev DATA_DIR=$PWD/data ENVIRONMENT=dev \
  $VENV/bin/python -m uvicorn --app-dir backend main:app --reload

# Frontend, from ../frontend: dev server on :3000, proxies /api to :8000
npm install && npm run dev
npx tsc --noEmit && npm run lint && npm run build
npm run test:e2e     # Playwright on invented data; uses the installed Chrome, not run in CI
```

Never test against the real database: work on a copy. Opening a database
applies the migrations.

**Environment:** `DATA_DIR` (every runtime path derives from it, via
`paths.py`; never build a path from a relative string), `JWT_SECRET_KEY`
(required), and optionally `DATABASE_PATH`, `ENVIRONMENT` (anything but
`production` serves `/docs`), `ADMIN_DEFAULT_PASSWORD`, `SMTP_PASSWORD`,
`WEBDAV_PASSWORD`, `YAHOO_PROXY_PREFIX`, `PRICE_UPDATE_DELAY_SECONDS`. The
frontend calls the same origin (`VITE_API_URL` is empty).

**The add-on:** `../Dockerfile` builds the frontend (Node 22), then the HA base
image: Alpine 3.24, Python 3.14, amd64 and aarch64 only (Home Assistant no
longer publishes armv7/armhf bases). pandas, numpy, scikit-learn and joblib
come from Alpine's packages, the rest from pip; a new requirement must have a
musllinux wheel for Python 3.14 on both, so that nothing has to be compiled.
The image copies `app/*.py`, `app/backend`, `app/scripts` and
`app/finance_db` one by one: a new folder under `app/` needs its own `COPY`.
`../run.sh` prepares `/data/myfinanceapp` and a JWT secret; supervisord runs
nginx on 8501 (`../nginx.conf`: static files, `/api` → uvicorn on
127.0.0.1:8000, rate limit on sign-in routes, Content-Security-Policy).

## Architecture

### Backend

- `backend/main.py` — the app, its routers, startup tasks.
- `backend/deps.py` — **the one** `FinanceDatabase` (`lazy_db`) and
  `AuthManager`. Routers use `db = lazy_db`; never construct another.
- `backend/api/*.py` — one router per area: `accounts`, `transactions`,
  `categories`, `recipients`, `reconciliation` (bank statement import: CSV with saved
  column profiles, Revolut's or Caisse d'Épargne's, or the PDF of Trade Republic or Caisse d'Épargne), `envelopes`, `debts`, `investments`, `budgets`, `reports`,
  `backups`, `settings` (also the Data check), `currencies`, `work_profiles`,
  `alerts`, `auth`, `notifications`, `capture` (notifications sent by the
  phone), `phone` (their review), `phone_app` (app updates), `closing` (month
  close).
- **Routes are `def`, not `async def`:** everything they call blocks, so they
  must run in FastAPI's threadpool.
- `database.py` — `FinanceDatabase`, nearly all business logic. Since 2.60.0
  it holds only the core (connections, `_safe_update`) and is built from one
  mixin per area in `finance_db/`: `schema` (tables, migrations), `settings`,
  `accounts`, `work_profiles`, `categories`, `recipients`, `transactions`,
  `refunds`, `goals`, `debts`, `budgets`, `reports`, `investments`; `base.py`
  holds the errors, `SimpleCRUD` (name-only tables) and `RateBook`, `sql.py`
  the shared SQL snippets and constants. Always import from `database`, which
  re-exports them; put a new method in its area's mixin, and never define one
  name in two mixins. Writes use `with self.db_connection(commit=True) as conn:`;
  updates go through `_safe_update` with a column whitelist.
- `integrity.py` — what can be inconsistent and its repairs (`REPAIRS`, each
  with the `items` it would change). Used by the Data check on the Backup page
  and by `scripts/check_integrity.py`.
- `portfolio.py` — what investments did and are worth, for the Investments
  page, the dashboard and Reports. **Yearly return** (2.35.0): money-weighted
  (`_xirr`, bisection) on the period's flows: the value at the start as put
  in, buys in, sales and dividends out, the value at the end out; per year
  only over a year or more (`_money_weighted`), else for the period.
  `yearly_return_since_start` for the dashboard. `by_country` / `by_sector`
  (2.36.0) group end values by the security's free-text fields.
  `dividends_ahead` (2.37.0): last 12 months' dividends per share, again a
  year later, for today's shares. `price_refresh.py` — the daily price refresh
  (`auto_refresh_prices`); `price_history` holds prices by date.
  `exchange_rates.py` — the daily ECB rates (`auto_refresh_rates`), through the
  same once-a-day check.
- `predictions.py` — next-month spending prediction (`SpendingPredictor`), and
  `upcoming_bills()` (2.34.0, `/api/reports/upcoming-bills`, the shared
  `UpcomingBills` list under the dashboard's dial): bills from the same detection,
  read-only. ✕ "Not a bill" (2.75.0): preference `not_bills`, (recipient,
  category) pairs skipped in `_find_bills`; pass `not_bills=db.get_not_bills()`
  to every `SpendingPredictor`. Recurring transactions stay removed.
  `income_to_come()` (2.80.0): income seen in each of the last months, grouped
  by owner + category + subcategory (not payee), median of the last 3 with 2
  agreeing within 20%; else `not_counted` (salaries only). Investment income
  and refunds never.
- `review.py` — Reports › Review (2.39.0, `/api/reports/review`, the
  first tab, `components/reports/ReviewReport.tsx`): a month or a year,
  compared with the month before and the same period last year (a running
  period with the same dates). Built only from the other tabs' rules, and
  `test_release_2_39_0.py` holds its totals equal to Overview's and Money
  Flow's. "Unusual purchases" = not a bill (`SpendingPredictor.bills_during`),
  above the year's 90th percentile of purchases (bills left out) and at least
  3 times its category's median. Printing uses `styles/print.css`.
  A period with no income or spending line is "not tracked" (2.39.1:
  investment buys were entered for 2025, before tracking began in January
  2026): never compared with, nor counted in the usual month.
  Charts (2.40.0, `ReviewCharts.tsx`): `monthly`, `by_category`, `pace`,
  budgets' `by_month`, `net_worth.series`, each pinned to the page's totals
  by `test_release_2_40_0.py`. Their colours are per theme
  (`lib/chartColors.ts`, shared by every chart), checked with the dataviz palette validator; chart animations
  stay off so printing never catches one halfway.
  2.42.1: in the category views (`_Lines.categories()`: What changed most,
  By category, the usual month), "Debt" counts every loan payment, both rows,
  its interest moved from Debt Interest, as the Debt budget does
  (`debt_with_loans` labels it); so these add up to money out plus loans
  paid back. `where_money_went` = spent / invested / loan_repaid / kept, held
  equal to `/where-money-went` by `test_release_2_42_1.py`.
- **Loans in the reports** (2.43.0): every view that shows "Debt" counts
  loan payments (both rows) under it — Review, Spending Trends
  (`debt_with_loans`), By Category › Debt ("<loan> (paid back)"), the
  forecast's Debt budget line (`_debt_budget_with_loans`) — while spending
  totals stay spending. `reports.loan_bills` puts each active loan in Bills
  coming up from its monthly payment and day; the forecast gives `loans`;
  the flow `loan_repaid` lists capital rows. Every category list (also
  dashboard, Money flow, Monthly summary, Tags) goes through
  `reports._debt_view`; totals never do, and each response gives
  `loans_listed` for `LoansListedNote` (2.75.1). In net worth over time a loan is
  owed from the earliest of `created_at`, `start_date` and its first payment
  (2.75.1); Overview's cash flow and the
  dashboard show loans paid back apart. `test_release_2_43_0.py`.
- `savings_goals.py` — savings goals (2.42.0; "envelopes" in the code and
  tables, "Savings goals" on screen). A goal earmarks money that stays on an
  account. **Its saved amount (`envelopes.current_amount`) is the sum of its
  entries**, kept by SQLite triggers (`goal_saved_after_*`), never written by
  hand; entries have a `kind`: start, manual, auto (monthly put-aside), spent
  (an expense "Paid from a savings goal", linked by `transaction_id`).
  Triggers also delete a transaction's goal entries with it, follow an edited
  expense's amount (`goal_spent_follows_amount`), and detach entries from a
  deleted account. `plan()` says what this month asks (`monthly_amount`, or
  what is left over the months to the deadline) and a status; `check()` runs
  the automatic put-aside, reminders and "goal reached" from the hourly loop,
  the bell and `GET /api/envelopes/`. An entry's account holds the goal's
  `currency`. Goal alerts use `kind = 'goal'`, `budget_id` NULL and dedupe on
  `period_key` themselves (NULLs never collide in the UNIQUE index).
  `test_release_2_42_0.py`. 2.43.1 (schema 15): `goal_by_account` (each
  goal's `by_account` in the API), each account's `goals` in the
  allocations, and moves (`move_goal_money`, POST /envelopes/{id}/move):
  two entries of kind 'move', each naming the other in `moved_with`,
  edited and deleted as one, shown as one line, never "put aside".
  2.45.0 (schema 17): `envelopes.kind` ('save' | 'invest') and
  `expected_return` (yearly %). A 'save' goal with `target_amount` 0 has no
  target: it needs a monthly amount, a date changes nothing, it is never
  reached, and its auto put-aside adds the whole month. An 'invest' goal
  (monthly investment) needs `monthly_amount` and an investment
  `account_id`, whose currency it takes; no target, date or auto put-aside;
  it has **no entries** (`add_envelope_transaction` refuses them, so it
  never counts in allocations). `goal_plan` dispatches: `invest_plan` from
  `invested_on(account, start, end)` (buys with fees and tax, or transfers
  into a holdingless account: the same money as Monthly Invested),
  `account_value` and `has_holdings`. `check()` only reminds it. The kind
  never changes after creation. `projection(db, years)` (GET
  /envelopes/projection): invest goals and no-target goals grow monthly at
  their `expected_return` from today's value (account value / saved
  amount), in their currency; `total` at today's rates. UI:
  `GoalProjection` (Review's chart colours), the kind choice in the goal
  window; the add window's goal pickers leave invest goals out.
  `test_release_2_45_0.py`, `e2e/goals.spec.ts`.
- **Bank statement import** (2.46.0, `api/reconciliation.py`, page
  `ReconcilePage`, `test_release_2_46_0.py`, `e2e/statement.spec.ts`). A CSV
  (saved layouts or the built-in Trade Republic / Revolut ones) or a PDF:
  `statement_readers.py` reads Trade Republic's "Relevé de compte" (and since
  2.74.0 the German "Kontoauszug": `_GERMAN` maps its titles to the French
  ones, German months and types added) from word
  positions (pypdf, pure Python): columns from the title row of each page, a
  line starts at a day number in the date column; it refuses a file whose
  lines do not add up to their running balance or to the summary. Lines carry
  `kind` (card, transfer_in/out, buy/sell with `isin` + `quantity`,
  dividend, interest, bonus, tax, direct_debit). `match_transactions`:
  **signed** amounts, closest date first over the whole statement, within
  `DATE_TOLERANCE_DAYS` = 5 (TR books cards up to 5 days late); then loan /
  trade groups; then an IPO subscription (`kind` 'ipo') + its later refund
  ('ipo_refund', ≤ 31 days) = one app row, the trade's cash row with its tax,
  near the refund's date;
  then one app row = 2–3 bank lines of the same shop (`combined`). Incoming transfers count once: only legacy single-row
  transfers get a "virtual" receiving side (before, every two-row transfer
  was counted twice). `explain_unmatched`: cancels_out / ipo (with `net`) /
  trade_cost / duplicate / amount_differs. **trade_cost is OUR rule, not the
  bank's** (`TRADE_COST_RULE`, the one place to change it; the page says "Our
  rule (not the bank's)"): a purchase's cash row (`trade_id`, buys and IPO
  pairs only, sales left out because of their gain row) short of the bank's
  amount by ≤ 5 € or 2 %, ≤ 5 days → savings plan = tax, exactly 1.00 =
  fees (TR order fee), else no suggestion. POST /reconciliation/trade-cost
  adds it to the trade's fees or tax through `update_investment_transaction`
  (the trade gets a new id). The user's own IPO euro was tax; the rule says
  fees, and the page offers both. `balance_check`: statement vs `ledger_balance_on` at the
  period's last day, `last_agreed`. `shares_check`: per ISIN, statement
  shares vs `shares_traded` on the holdings of accounts whose
  `linked_account_id` is this one (ISIN, else the same name). The stamp
  (`/complete`, "Mark as checked") stores the app's balance **on its date**;
  a missing `start_date` starts the day after the last
  validation with `is_match`, never before the statement's first day; the
  end is clamped to the statement's last day.
- **Before the days compared** (2.81.0, `_before_the_start`,
  `test_release_2_81_0.py`). When the balances already differ at the start, the
  statement's earlier lines are compared too and `before_start` names what is
  left over (`lines`, each with a `twin` of the same amount when there is one),
  what is older than the statement (`already`) and what stays `unexplained`.
  It compares up to the statement's end, so a line booked across the start is
  not blamed. The add window warns (`alreadyChecked` in `TransactionDialog`)
  when a new line, or either side of a transfer, is dated on or before the
  account's `last_verified`; the opening checkpoint does not count as a check.
- **Caisse d'Épargne statement** (2.47.0, `test_release_2_47_0.py`, second
  test of `e2e/statement.spec.ts`). `read_caisse_epargne`: the monthly
  "Relevé de comptes" covers every account. The summary ("Solde au", sign
  apart from the amount) gives `accounts` [{number, label, date, balance}].
  The detail gives `sections`, one per account that moved, each from "SOLDE
  CREDITEUR AU" to the next one: a line is a dd/mm/yyyy at x < 70 with a
  signed amount at x > 500, and the rows at x 150–500 below it are its
  message. A row ≥ 54 characters was cut by the bank and joins the next one.
  "-Réf" rows are dropped, and the page footer sits at x < 150. Lines have no
  running balance: it is added up from the opening balance, and a section
  that misses its closing balance is refused. `_lines_for_account` takes the
  section of the chosen account: the number saved for it (preference
  `statement_accounts`, number → account id, POST
  /reconciliation/statement-accounts), else the one `_guess_account`
  recognises (LIV.A → "livret a", L.E.L → "lel", PEA…, only when exactly one
  non-investment account of the same owner, at the same bank when set,
  fits), else the first section that is no other account. Then none: the
  account did not move. `accounts_check` compares each summary balance with
  `ledger_balance_on` that day; the page's "Agrees: mark as checked" posts
  /complete with `from_summary`. **One payment for several purchases**: after
  the group pass, a bank line matches the trade cash rows of one investment
  account, of one type, on one day (2+ rows, `trades_of_rows` sets
  `investment_account_id` on them), when the total is within
  `PURCHASE_ROUNDING_EUROS` (1 €) and 1 % of the line. The real case is a
  life insurance: one monthly payment for several funds, a few cents apart.
  **Dates from the file**: POST /reconciliation/preview (the same
  `_read_upload` + `_resolve_period` as /upload) gives the bank, the first
  and last day and the days compared, shown as soon as the file is chosen.
  The From/To fields stay hidden behind "Change the dates".
- **Caisse d'Épargne CSV** (2.82.0, `test_release_2_82_0.py`, last test of
  `e2e/statement.spec.ts`). `read_caisse_epargne_csv`: one account, `;`,
  Debit/Credit columns, period and account number from the file name
  (`operations_<number>_<ddmmyyyy>_<ddmmyyyy>.csv`). Recognised before the
  saved layouts. `date` is the day of the operation, except when that is
  before the file's first day (then the booking day). **No balance in it**:
  `balance_check` is None and "Mark as checked" asks for the balance; never
  send a made-up 0. A deferred card's total (`kind` 'card_total') is not
  matched with the purchases entered one by one.
- **Revolut statement** (2.49.0, `test_release_2_49_0.py`, third test of
  `e2e/statement.spec.ts`). Revolut's CSV holds every product and currency.
  `statement_readers.read_revolut` makes it a statement of several accounts,
  like Caisse d'Épargne's: one section per product and currency (number
  `revolut-<product>-<CUR>`). `amount` = Amount − Fee, which is what left the
  account and what the person enters; `amount_before_fee` and `fee` are kept.
  Only COMPLETED lines are read. The period comes from the file name
  (`account-statement_<start>_<end>_…`). `accounts` lists the current
  account's currencies at the period's end; a savings pot (product
  "Deposit") is not offered as an account. Its transfers mark the current
  account's other side (same day, opposite amount) as `kind` 'savings_pot',
  whatever the description. The real pot paid back as "From Instant Access
  Savings" in the same minute as a separate top-up of the same amount,
  "Payment from …". `_read_upload` uses it for Revolut headers when no saved
  profile matches; /inspect returns `builtin: 'Revolut'` so the page skips
  the column dialog. `_guess_account` for an entry with a `currency`: the one
  current (not savings or investment) account of that currency at the
  compared account's bank, whoever's it is. An account can be
  of type cash and listed under another owner than its holder. The fallback section
  must be in the account's currency. Matching:
  - pot lines sort after others in the single-pair pass;
  - a line with a fee matches two app rows, the amount without the fee and
    the fee alone (`fee_apart`);
  - all unmatched pot lines together match one app row of their total (the
    pot's interest, `savings_pot`), else the hint 'savings_pot' with `net`.

  `cancels_out` now needs the same name key on both lines: the real case was an
  incoming transfer and a rent payment of the same amount, both to be entered.
- **Month close** (2.48.0, schema 18, `month_close.py`, router
  `api/closing.py` at `/api/month-close`, card `components/MonthClose.tsx` on
  the dashboard, opened from its "To finish" tile since 2.80.0, settings
  `MonthCloseSettings` on the Notifications page,
  `test_release_2_48_0.py`, `e2e/month-close.spec.ts`). Always last month.
  Closed = each chosen account (`month_close_accounts`; unset = checking and
  savings, never one opened after the month) has a stamp with `is_match`
  dated ≥ the month's last day, AND each person (`month_close_people`; unset
  = every active user in `users`) has a row in `month_close_ticks`. An
  account in `month_close_manual_accounts` is checked by hand instead (a
  credit card paid in one go the next
  month, checked by hand): a row in `month_close_account_checks` ("I've
  checked it", anyone), stamps ignored. Since 2.68.0 any listed account may
  also be ticked by hand (the tick or a stamp counts); the tile says what is
  left. Reminders: from `start_day` (3),
  every `every_days` (3), key `remind-<month>-<first day of the window>`,
  none while `month_close_reminders` is off or up to `paused_until`
  (included); the card and the review go on regardless. A reminder of what is
  left; once closed, the review once (`review-<month>`, text from
  `review.review()`, link `app_url` + `/reports`, where Review opens on last
  month). Runs from the hourly `budget_alerts.run_forever`, and straight
  after a tick or `/reconciliation/complete` (`check_and_send`). The user
  chose Signal only: no e-mail, no PDF. A statement whose period ends before
  the month's last day does not count for that month yet: such an account is
  better checked by hand.
- **Phone payments** (2.44.0, schema 16): `phone_reader.read()` turns a
  notification's text into a kind (card, wallet_card, confirm, transfer_out,
  transfer_in, savings_plan, saveback, dividend, unknown) with amount, shop or
  person, card, security. `phone_payments.py`: `process_new` makes one
  `phone_proposals` row per notification (confirm → dropped; Trade Republic
  and Google Wallet reporting the same amount within 10 min → the Wallet one
  merged), `view` adds the suggestion on reading (pairings in `phone_links`:
  cash / invest per "<user>|<app>", card last 4, transfer_to / transfer_from
  / loan_to per person; category by `match_category_rule` then history;
  security by name; a possible duplicate ±5 days). Nothing is added before
  review: `backend/api/phone.py` Add writes through the same routes as the
  add window (transactions, debts, investments) and remembers the choice;
  Change opens `TransactionDialog` prefilled, then `/done`. Page
  `PhonePaymentsPage`, menu counter. Wordings in `test_release_2_44_0.py`
  are the real ones with names changed. 2.44.1: a proposal is shown
  complete and read-only; Accept, or Modify = `TransactionDialog` prefilled
  (trades through `options.trade` with type, shares, price, date), whose
  `onSaved(saved)` passes transaction_id / payment_id to `/done`, which
  learns from it. The page uses its own query keys (`phone-*`): the
  dashboard caches `investment-holdings` as the whole response, which
  crashed it (`e2e/phone.spec.ts`). 2.67.0: the page shows only To review
  and Skipped (`TABS`; `STATUSES` names every status); `POST
  /proposals/{id}/accept` adds a proposal exactly as `view` suggests it
  (the phone app's Accept; a missing choice → 400 "finish it on the
  website"). A phone key may post `accept`, `skip` and `already`
  (`PHONE_REVIEW_PATH` in `api/auth.py`), nothing else. 2.68.2: the merge
  also matches on the amount paid (`original`, "NOK 255.00": Google Wallet
  gives no euros abroad) and the kept card takes Google Wallet's card; a
  notification shown again (same notification key and wording, 10 min) is
  merged into the first (`_repeat`). 2.78.0: ticked proposals are accepted
  together, one `/add` after the other, each with what its card shows
  (`approval` in `ProposalCard`); one that fails is named and stays ticked.
- **Noise and refunds** (2.75.2, 2.76.0): `phone_reader.is_noise` keeps Trade
  Republic adverts ("Capital at risk" / "Investments involve risks"), its card
  set-up notices and Samsung Wallet's own messages out at `capture.collect`
  (counted as `ignored`). Samsung Wallet's echo of a card payment ("SHOP NOK
  98.00", title = card) stays `unknown` unless it matches a `card` proposal,
  then merges like Google Wallet's. Kind `refund` ("Received NOK790.00
  (€72.91) from X"): `view` looks for the shop's refundable expenses (same
  first word, 120 days, enough left); exactly one paid that amount (the note
  Add writes holds "NOK 790.00") → `suggestion.refund_of`, so Accept works;
  else `candidates` and Modify. Add calls `create_refund`.
- **Account endings** (2.69.0, schema 20), both optional:
  `accounts.number_ending` ("6789") and `card_endings` ("9786,1234"),
  4–6 digits each, typed in `AccountDialog`, checked by `checked_endings`
  (`api/accounts.py`: one account per ending, a longer one overlapping a
  shorter one counts). `account_by_ending(number)` (exactly one account, a
  suffix either way) decides before anything learnt: a phone card's account
  in `phone_payments.view`, a statement account in `_known_account`
  (`api/reconciliation.py`), and since 2.71.0 a statement transfer line's
  other account (`_transfer_account`: the IBAN in its text, a French one
  without its 2-digit RIB key; Trade Republic only, Caisse d'Épargne and
  Revolut give no number) as `other_account_id`, which Add opens as a
  transfer. 2.72.0: a missing bank line found on another account (same
  amount and currency, ≤ `DATE_TOLERANCE_DAYS`, no transfer, trade or loan
  row) gets the bank hint `other_account` (`_on_other_accounts`) with the
  row, opened by "Open it"; `LinkLineDialog` also links from an app line
  (`systemId`) to the bank lines left over. 2.73.0: dividend and tax lines
  get their holding by ISIN (`_dividend_securities`, linked holdings only,
  `shares_held` on the day from the trades); Add opens the dividend. The
  Holdings page searches name, symbol or ISIN (`search` in `useInvestments`,
  also the Securities tab). No account number is stored whole: the
  `statement_accounts` preference keys are `utils.short_number` (last 4
  digits; Revolut's `revolut-<product>-<CUR>` keys stay).
- `backup_manager.py` — backups and restores through SQLite's online backup,
  never a file copy (the database is live, in WAL mode). A restore checks the
  unpacked copy (checksum, `PRAGMA integrity_check`) and takes a `pre_restore`
  backup before touching the live data. One instance, in `api/backups.py`.
  The daily backup (`backups.daily_backup`) is checked at start and every
  hour (`main._backups_forever`), and sent to WebDAV when cloud backup is on
  (`backups.cloud_manager`, read on each use). The backup list is written
  beside the old one and swapped in (`os.replace`). Uploaded backups
  (`imported`) are kept like manual ones.
- `data_export.py` — "Download all my data" (`GET /api/backups/export`,
  admins only): a zip of CSV files read from a snapshot. Every table must be
  in `INCLUDED` or `EXCLUDED`; a new table fails `test_release_2_30_0.py`
  until it is sorted. Never export sign-in data or `user_preferences`.
- `auth.py` — users, passwords, MFA, lockout, phone keys (see below).
- `utils.py` — `income_and_expense(category, amount)`, through which **every**
  income/expense total goes.
- `alerts.py` sends e-mail by SMTP only (apprise was removed in 2.29.2).
  The daily spending e-mail (`check_daily_spending_email`) runs from the
  hourly `budget_alerts.run_forever`, once a
  day at most: the day it went out is the `daily_spending_email_sent_on`
  preference.
- `scripts/` — `check_integrity.py` (run on a copy before an upgrade:
  `--db` on a backup copy) and `normalise_recipients.py` (reports unless
  `--apply`). Repairs live in the Data check (`integrity.py`, Backup page);
  the old one-off migrations and repairs were removed once a copy of the
  live data showed nothing left for them (9 Dec. 2026, git history keeps them). `tools/` — the shop lookup study (`SHOP_LOOKUP.md`).

**Schema changes:** in `init_database()` (`finance_db/schema.py`). Its CREATE
TABLE statements hold every column (2.61.0 folded the old migrations in and
removed them); a database below `OLDEST_SCHEMA` (18, version 2.48.0) is
refused when opened, restored or uploaded (`OLD_DATABASE`), never
half-upgraded. A new column goes both into its CREATE TABLE and into a
`PRAGMA table_info` guarded ALTER for existing databases, appended in the
same place so the column order stays the same; bump `SCHEMA_VERSION` (stamped
into `PRAGMA user_version`). Never a bare `except` around a migration. Foreign keys
are enforced (`PRAGMA foreign_keys=ON`).

### Frontend

- `src/App.tsx` — routes (pages loaded on demand), TanStack Query (2-minute
  `staleTime`, no refetch on focus).
- `src/services/api.ts` — axios, grouped by area (`authAPI`, `accountsAPI`…).
  A 401 tries the refresh token once, then signs out.
- `src/contexts/` — `AuthContext` (session, `applySession`), `ToastContext`.
- `src/components/shadcn/` — the UI kit (Radix + Tailwind). Material-UI is
  gone; do not bring it back.
- **One look** (new look 2.32.0; classic removed in 2.52.0), light or dark
  per person in Settings › Appearance. Read `../DESIGN.md` before any visual
  change: colours by name only (a hex breaks the light theme).
  `AppearanceContext` (`resolvedTheme`); the theme variables are in
  `styles/new-look.css`, the colour names that read them in the one
  `tailwind.config.cjs` (merged in 2.62.0).
- `src/components/TransactionDialog.tsx` — **the one** transaction window
  (create, edit, transfer, refund, loan payment, investment trade), opened
  through `TransactionDialogProvider` in `Layout.tsx`; it invalidates every
  query after a save. Refund, loan payment and investment trade are form-only
  "Special" entries of its category list (`SPECIAL_ENTRIES` in `Refunds.tsx`,
  also listed on the Categories page), not stored categories. The trade mode
  reuses `TradeFields` (`investments/TradeDialog.tsx`) and `useInvestments`.
  The window keeps the state and the saves; the fields of each special entry
  are in `transactions/SpecialEntryFields.tsx`, a transfer's other side in
  `transactions/TransferFields.tsx`.
- `src/components/AccountOptions.tsx` — the options of every account picker,
  grouped by account type, with owner, bank and currency.
- **Shared before copied:** the lists many pages read (accounts, owners,
  currencies, banks) through `hooks/useLists.ts`, one reader per cache key; every
  "are you sure?" window through `ConfirmDialog`; every chart colour from
  `lib/chartColors.ts`.
- Other shared parts: `DataCheck`, `Refunds`, `DebtPayments`,
  `AccountSecurity` (password, sessions, phone keys), `components/investments/`
  (the page only lays them out; state in `useInvestments.ts`). The
  Investments page is "Holdings & securities" (route `/investments`): holdings,
  securities, prices, no trades and no totals. **Every trade is made from the
  transaction form** (a new holding then offers its first purchase there);
  totals, allocation and performance are in Reports › Investments. The
  Transactions page filters `trades_only` / `holding_id`; its account filter
  (`account_with_trades`, 2.68.0) adds an investment account's trade rows,
  booked on the linked account, while `account_id` (statement matching) does
  not, and also lists the Account Fees lines of its linked bank account.
  Fees an account charges outside any trade go under Investments › Account
  Fees: the trade form's "Account fee" type (`POST /investments/account-fee`,
  `add_account_fee`: on the linked bank account, else the account itself) or
  by hand; `portfolio._account_fees` counts them. The add window lists the
  Special entries first; the trade one is "Investment: buy, sell, dividend,
  fee". The user will choose which investment-like category to delete; until
  then nothing is hidden.
  `components/reports/`: each tab of Reports loads its own data and keeps
  its own period (`ReportTabProps` in `reports/shared.tsx`); the page keeps
  the owner filter and Overview / Tags' shared date range (`useDateRange`,
  passed to both as `range`).
- **A window owns its form** (2.64.0–2.65.0): it takes what to show
  (`undefined` closed, `null` to add, else the item; or an `{…} | null`
  target) and `onClose`, and keeps its own form, checks, queries and saving,
  resetting the form in a `useEffect` on that prop (`BudgetDialog`,
  `work/ProfileDialog`, `goals/*Dialog`, `recipients/*`, and since 2.66.0 the
  windows of Settings, Security, Backup, Categories, Debts and Accounts). A
  card or tab that only reads loads its own data. Each area's `shared.ts`
  holds its queries and helpers (`useSettings`, `useUsers`, `useBackups`,
  `useCategoryHierarchy`…). No part takes `props: any`: every one declares
  its props. Reconcile keeps its state in the page (results, links and the
  stamp share it); its parts get typed props and `Action<V>` for the saves.
  Dashboard blocks that read only their own data are in
  `dashboard/DashboardBlocks.tsx`, and render nothing when empty.
- **Menu** (`NAV_GROUPS` in `Layout.tsx`), by how often it is used: Daily
  (Dashboard, Transactions, Import bank statement = `/reconcile`, Phone
  payments), Wealth (Accounts, Holdings, Debts), Planning (Budgets & Savings
  goals = `PlanningPage`, one tab each, `/budgets` and `/envelopes`; Work
  Hours), Analysis (Reports), Organise (Categories, Recipients), System
  (Settings, Security, Backup, Notifications). Settings holds neither the
  password nor the backups; its Debug card is for administrators only.
- Pages in `src/pages/` are self-contained. `ReconcilePage` matches a bank
  statement (CSV, or the PDF of Trade Republic or Caisse d'Épargne) against the ledger.

Mutations always show the server's message on error:

```typescript
onError: (error: any) =>
  toast.error(`Could not save: ${error.response?.data?.detail || error.message}`),
```

The interface is in English.

## Money rules that bite

Any change touching balances must keep `test_balance_invariants.py` green. The
stored balance drifted silently for months before these rules were written.

**Signs.** Stored with the transaction: expenses negative, income positive, a
transfer negative on the sending side and positive on the receiving one.
`_update_account_balance()` adds the signed amount; deleting adds `-amount`.

**Balance.** `accounts.balance` is a stored counter, moved on every write. Its
truth is `opening_balance + SUM(confirmed, non-historical rows)`
(`_LEDGER_BALANCE`). Rows dated before the account's `opening_date` are
`is_historical` and count for nothing. An investment account is worth its
holdings (`_sync_investment_account_balance`); one with no holdings is worth
its ledger. A holding is valued at its quote (`current_price`, from Yahoo or
typed), else its **latest purchase price** (`_LAST_BUY_PRICE`, never the
average cost), else the stored cost of a holding without trades. **A bond
without a quote is worth what was paid** (`_BOND_COST_PRICE`): the user enters
a fonds euros as "1 bond = the amount paid" per payment, so its buys share no
unit price (2.20.0 broke this).

**Statement values** (2.21.0) come before every rule above. A savings
contract with no market price (a fonds euros holding, shown as "Fonds euros"
but stored as `bond`; a gold savings plan, i.e. an investment account without
holdings) can carry `statement_value` + `statement_date`: what its provider
says it is worth. From that date on it is worth that value plus what moved
since (buys/sells after the date for a holding, ledger rows for an account),
through `_holding_statement_value` / `_account_statement_value` in
`finance_db/` and `_stated_value` in `portfolio.py`. An account with a
statement is left out of the ledger rebuild and of `verify_balances`. The UI
is one shared `StatementValueDialog`. Every
valuation follows that rule: the account balance, `get_investment_holdings`
(`_valuation_price` in `api/investments.py`), the net worth trend and
`portfolio.py`. The cost basis stays the average cost, fees included. `update_account` never writes `balance` (the edit form sends back
what it loaded); a new `opening_balance` or `opening_date` rebuilds the
account (`_rebuild_account_balance`); the currency is fixed once the account is
used (`_ACCOUNT_USE`, returned as `transaction_count`).

**Transfers** are two rows linked by `linked_transfer_id`. The sending row is
written first, so it has the lower id; lists report `transfer_side`. Edit a
transfer through its sending row: `_receiving_side_lock` refuses money changes
on the receiving one (deleting it still removes both). A transfer needs another
account. Between currencies each row keeps its own amount, and
`transfer_amount` holds the other side's.

**Locked rows.** Rows written by a loan payment or an investment trade
(`_linked_row_lock`) refuse changes to `_LOCKED_ROW_COLUMNS` and deletion
through the transaction routes. A loan payment is changed on the Debts page.
A trade is changed from its row on the Transactions page: the row carries
`trade_id`, and the shared dialog (Investment trade mode) or the delete goes
through `/api/investments/transactions/{trade_id}`, i.e. the whole trade.

**Investment cash.** A trade writes an `investment_transactions` row and a cash
row on the linked account, with the cash impact's sign:
`-(total_amount + fees + tax)` for a buy. Storing `abs()` of it reverses the
balance on delete. A sale's gain alone is income.

**Categories.** A category (`transaction_types`: Housing, Food, Salary…) has a
kind, `category` = `income` / `expense` / `transfer`, and subcategories
(`transaction_subtypes`); every transaction has a subcategory (`subtype_id`
NOT NULL). Totals classify by the kind, through `income_and_expense`.
- **The app's own categories** (`_APP_MANAGED_TYPE_NAMES`: Investments,
  Investment Income, Debt Interest, Debt Principal, Transfer) are looked up by
  name: they cannot be renamed, deleted or change kind. Subcategories only the
  app files rows under (`_APP_OWNED_SUBTYPE_IDS`) cannot be renamed, moved or
  deleted, and no line can be filed under one by hand (that is how gold
  payments ended up as "Securities Purchase").
- **Transfer kind ≠ transfer.** "Transfer" moves money between two of your
  accounts and needs the second account. Any other category of that kind
  (Work expenses, Money borrowed) counts as **neither income nor spending**,
  needs no second account and keeps the sign it is given
  (`_signed_amount` in `api/transactions.py`); the form asks Money in/out.
- Retired seeded subcategories (`_RETIRED_SUBTYPES`) are deleted at start
  while unused. `move_subtype_rows` moves the lines entered by hand to another
  subcategory; a subcategory moved to another category takes its lines along.
- Money filed as income that pays back an expense becomes a refund through
  `make_refund` ("Turn into a refund" on the Transactions page). A refund can
  be **split over several expenses**: one refund line per expense, same date
  and account, parts adding up to what arrived (`RefundSplit` in the UI).
- **Money received from a loan** ("Loan received" special entry, several parts
  allowed) is a line under Debt Principal › "<loan> (received)": neither income
  nor spending; the debt's balance (what is owed) does not change;
  `loans_received()` gives the total per loan. "Loan capital repaid" counts
  Debt Principal rows with a negative amount only.
- **Work Hours** (2.26.0): a work profile's salary is either typed or
  `salary_source = 'lines'`: `salary_from_lines` averages the pay received per
  month (months with pay only) over the last `salary_months`, from the owner's
  Salary lines (bonus/overtime in, subcategories named like "reimburs" out),
  converted at each line's date. `effective_work_profile` applies it on every
  read; `WorkCost` shows "≈ 3 h 10 of work" on expenses.
- **Rules** (2.33.0, `category_rules`, schema 13): "shop or description
  contains X → subcategory". `match_category_rule` (longest text wins)
  runs before the history suggestion in `/transactions/auto-categorize`, and
  the add window applies a rule by itself while the category is empty or came
  from a rule (typed lines and bank statement lines, which open that window).
  Never a rule into an app-managed category or app-owned subcategory; a rule
  goes with its subcategory (ON DELETE CASCADE). UI: `CategoryRules` on the
  Categories page, "Always file lines from …" in `TransactionDialog`. The
  phone payment suggestions use the same `match_category_rule`.
- **The shop fills a new line** (2.77.0, `fillFromShop` in
  `TransactionDialog`): for a name in the recipient list the window asks
  `/transactions/auto-categorize` (rule, else history), otherwise only the
  rules. History fills a category alone from 3 lines and 80 % agreement, never
  a transfer, nor against a bank line's direction. The answer's `account_id`
  (`last_account_for_recipient`) fills an empty account. `filled` holds what
  was filled: a value that no longer equals it was picked by hand and is never
  replaced. "Maybe already added" compares account, day and amount, not the
  shop (the phone names shops differently). `test_faster_adding.py`,
  `e2e/faster-adding.spec.ts`.
- **Search and "Add again"** (2.78.0). The search box of the Transactions page
  is the `search` filter of `_filter_sql`: shop or note without accents or
  capitals (`FOLD`, a Python function given to every connection), or the
  amount (`utils.cents_searched`: "12" = 12.00 to 12.99). "Add again" opens
  the add window with `options.copyOf`; not on trades, loan payments, refunds
  or app-owned subcategories. `test_search.py`,
  `e2e/search-and-repeat.spec.ts`.
- **The dashboard is the month in progress** (2.80.0, the couple's choice):
  `/reports/month-ahead` (`month_ahead` in `api/reports.py`, hook
  `useMonthAhead`, this month only) gives the € a day left, the bills and
  salaries to come and the balance on the last day. That balance = everyday
  accounts (bank and cash, no savings or investments) + income to come − bills
  to come − what is left in the monthly budgets after those bills; planned
  investments, transfers and other spending outside those budgets are not
  taken off, and the page says so. Bills come from
  `_bills_ahead`, shared with `/upcoming-bills`. "Too fast" = used more than
  the month gone + `PACE_MARGIN`. Decided, don't bring back unasked: a
  comparison with last month, spending per day on the dial. Blocks other than
  `ahead, month, budgets, outside` are hidden by default; the layout is kept
  in localStorage `dashboard-month:<username>` (a new key, so it reset once).
  A past month shows no dial, tiles or € a day. `test_month_ahead.py`,
  `e2e/dashboard.spec.ts`.
- **"Add it" on a bill** (2.79.0): each bill of `/reports/upcoming-bills` due
  this calendar month carries `add`: `{line_id}` (`last_line_of_bill`, copied
  through `copyOf`, with `preset.date`) or `{loan_id, amount, account_id}`
  (`loan_bills`). Never on a later one: detection looks for the payment in the
  month it is due. "Last line entered" (`useLastLineEntered`,
  `/transactions/last-entered`) reads `created_at` (UTC) without trade rows,
  which a correction writes again; a corrected loan payment does count.
  `test_add_a_bill.py`, `e2e/upcoming-bills.spec.ts`.
- **The "Debt" budget** (2.41.0): a budget on the household's own "Debt"
  category (an expense) also counts every loan payment, both its rows (Debt
  Interest and Debt Principal), once each, in `get_budget_vs_actual` — the
  one place every budget figure comes from (Budgets page, alerts, Monthly
  Summary, Review). Rows still filed under Debt itself count once.
  `test_release_2_41_0.py`.
- **What an expense was for** (2.67.0, schema 19): `transactions.occasion`,
  NULL = usual spending, else a key of `OCCASIONS` (`finance_db/sql.py`,
  labels also in `frontend/src/lib/occasions.ts`: a new one goes in both).
  Still spending and still in its budget; shown apart: each budget's
  `by_occasion` in `get_budget_vs_actual`, Review's `exceptional`, the
  dashboard's "Exceptional" card (summary with `occasion=exceptional`), the
  `occasion` filter (`usual`, `exceptional` or a key) and
  `POST /transactions/occasion` for ticked lines. Set in the add window
  ("What was it for?", expenses only, kept for the next line).
- **Filtering on "Debt"** (2.67.0): `_filter_sql` in
  `finance_db/transactions.py` (the one WHERE builder of the list, its count
  and its summary) also gives every loan payment row
  (`_LOAN_PAYMENT_ROW_IDS`), as the Debt budget counts them. By Category ›
  Debt relabels those rows "<loan> (paid back)".
- **Notes** (2.67.0): `NoteEditor` (`TransactionNote`, `PaymentNote`) changes
  a line's description, or a loan payment's own note, in place: line details,
  Debts payments, the statement page's app lines. A note alone never locks
  (not in `_LOCKED_ROW_COLUMNS`), and `update_debt_payment` with only
  `notes` changes the note without recording the payment again.
- `recategorize(ids, subtype)` changes the category of ticked lines (Transactions
  page) and backs "Move its lines" on the Categories page: trade and loan
  payment rows and refunds stay, transfers only go to a transfer category.

**Refunds** are positive rows in the expense's category with `refund_of_id`
pointing at it, on any account, never more than the expense in total. They
lower that category's spending in the month they arrive, and keep the
expense's owner.

**Currencies.** Seeded EUR, SEK and DKK; others are added by the user. A rate
is EUR per unit (`exchange_rate_to_eur`, today's) and `exchange_rate_history`
holds one per date. `exchange_rates.py` fills that history daily from the
European Central Bank (api.frankfurter.dev, quoted per euro, stored inverted;
`source` = `ecb`) from before the first transaction on. A currency the ECB does
not publish keeps its typed rate (`manual`).
- **A flow converts at its own date, a balance at today's rate.** Every income,
  expense, refund, investment flow and budget actual goes through
  `RateBook.convert(amount, from, to, on=transaction_date)` (weekend: the last
  working day; before the history: its oldest rate). Balances, net worth now
  and debts pass no date. Each net worth trend point uses its own date's rates.
- **Read the rates once per request:** `db.get_rate_book()` (or `_converter`
  in `api/reports.py`). `convert_currency` opens a connection per amount, which
  made reports slower with every year of history.
- A currency with no rate counts 1:1 with a logged warning; one used by an
  account cannot be switched off. The display currency is the
  `display_currency` preference.

**Recipients** are text on each row (`destinataire`); the `recipients` table is
a catalogue on top, unique case-insensitively. Rows written by transfers,
trades and loan payments are not recipients (`_PAYEE_ROW`).

**API field names** sometimes differ from the columns, e.g. debts: `creditor` =
`name`, `original_amount` = `principal_amount`. Check the router.

## Sign-in security

- Lockout counts `login_history` per address (5 failures in 15 min) and per
  account (30 in an hour); wrong MFA codes count. The client address is
  `CF-Connecting-IP` (Cloudflare tunnel), else `X-Real-IP` (`client_ip`).
- Tokens carry the user's `token_version` (`tv`): a password change or
  `/auth/logout-all` bumps it. Refresh tokens carry the sign-in time (`sess`),
  capped at 30 days. A TOTP code works once (`mfa_last_step`). A pending
  password change is enforced in `get_current_user`.
- **Phone access keys** (`device_keys`, prefix `mfk_`, only a SHA-256 hash
  stored) are created by the phone app from a signed-in session. They are
  read-only (GET only, plus `DELETE /auth/device-keys/current`, posting
  captured notifications, and accept / skip / already on a phone payment,
  2.67.0), never admin, and valid until revoked on the Security page or from
  the phone.
- Every endpoint but `/api/auth/*` and `/health` requires a token.

## Tests

`tests/` (pytest). Tests that protect a user-facing path go through the real
routes with the `api` fixture in `conftest.py`; tests that call `database.py`
directly let a 500 stay green. Each file's docstring says what it pins. The
ones to know:

- `test_balance_invariants.py`, `test_investment_cash_invariants.py`,
  `test_referential_integrity.py`: the stored balance, trade cash rows and
  foreign keys, held across every kind of write.
- `test_transfer_sides.py`, `test_account_edits.py`, `test_refunds.py`,
  `test_debt_payments.py`, `test_subcategory_required.py`: the money rules above.
- `test_release_2_*.py`: what each review release fixed, through the API.
- `test_backup_restore.py`, `test_sign_in_security.py`,
  `test_report_conversions.py`, `test_exchange_rates.py` (with a fake ECB: the
  tests never touch the network), `test_exchange_rate_history.py`.
- `../frontend/e2e/`: Playwright flows on invented data.

## Debug settings

Settings › Debug Settings (admin only): `debug_mode` reveals the others:
`debug_auto_recalculate` (recalculate balances when the Accounts page opens),
`debug_show_logs`, `debug_log_api_calls`, `debug_log_transactions`. Stored in
`user_preferences`, mirrored in `localStorage.debug_settings`, which the axios
interceptors read to log `[DEBUG API]` lines.

If the database reports "readonly", it may be owned by root:
`sudo chown fab:fab "$DATA_DIR/finance.db"`.
