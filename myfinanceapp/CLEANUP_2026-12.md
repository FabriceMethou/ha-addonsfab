# Clean-up of December 2026 (2.76.1): what was removed, and how to go back

Written so that if something breaks after this release reaches the server, we can
find which step caused it and undo only that step.

**Last known good code:** commit `a1148d708` (tag `before-cleanup-2026-12`), i.e. 2.76.0
plus the removal of `start_backend.sh`. Everything below is `git log before-cleanup-2026-12..`.

## The steps (each can be undone alone with `git revert <hash>`)

| Step | Commit | What it did |
|---|---|---|
| 1/4 | `aa0761f0f` | Removed dead **backend** code (list below) |
| 2/4 | `f63d455de` | Removed dead **frontend** code, and put back `GET /accounts/{id}/validations` (see "Mistake caught") |
| 3/4 | `6bb4eaa60` | `GET /reports/net-worth` now calls `get_net_worth_at(today)` |
| 4/4 | this release | One shared `utils.income_and_expense_totals`, docs, version 2.76.1 |

Revert the newest first if you revert several (3 before 1). Steps 1 and 2 are independent of 3.

## If something is wrong on the server: where to look

| Symptom | Suspect | Check |
|---|---|---|
| A net worth figure differs by more than a cent from before | step 3 | `GET /api/reports/net-worth`, compare with `/net-worth/trend` last point. Old formula = stored balances at today's rates |
| A total in Reports / Transactions summary / the daily spending e-mail is off | step 4 | `utils.income_and_expense_totals`; the e-mail now converts at the line's own date |
| A screen shows an empty list or a 404 in the browser console | step 1 or 2 | The 404's path against the removed routes below |
| "Add transaction" fails | step 1 (`is_pending` removed from the API) | The request body: extra fields are ignored, so it should not fail; the error text says |
| Statement import / balance check / bank import profile problem | step 1 (`/last-check`, `GET /profiles` and `DELETE /profiles/{id}` removed) | Reconcile page network tab |
| Phone app cannot sign in or read | none of the steps touch its routes | `/api/auth/*`, `/api/reports/net-worth`, `/trend` and the others it uses were kept |

**Compare the figures against the known-good ones.** `~/Documents/Development/cleanup-baseline-2026-12/`
(outside git, it holds real figures) has `baseline.json` (every report endpoint on the
21 Dec 2026 backup, old code), `snapshot.py`, `compare.py` and `source-backup.db`:

    cd myfinanceapp/app && JWT_SECRET_KEY=t PYTHONDONTWRITEBYTECODE=1 <venv>/bin/python -I \
        ~/Documents/Development/cleanup-baseline-2026-12/snapshot.py $PWD /tmp/after.json \
        ~/Documents/Development/cleanup-baseline-2026-12/source-backup.db
    python3 -I ~/Documents/Development/cleanup-baseline-2026-12/compare.py \
        ~/Documents/Development/cleanup-baseline-2026-12/baseline.json /tmp/after.json

Result of this release: 108 report requests, **0 differences beyond half a cent** (net worth differs by
~0.003 € from float rounding: 83,739.97 either way). Backend tests 1070 pass; `tsc`, lint and build pass.
Not run: the Playwright e2e tests (need a browser and a server).

## What was removed

**Routes (no caller in the website or the phone app):**
`POST /accounts/fix-transfer-flags`, `POST /accounts/fix-missing-transfer-transactions`,
`GET /accounts/search/{bank}`, `GET /accounts/{id}`, `GET /accounts/{id}/investigate`,
`POST /accounts/{id}/recalculate`, `GET /accounts/{id}/validations/latest`, `POST /alerts/check`,
`GET /budgets/{id}`, `GET /categories/types[/{id}]`, `GET /categories/subtypes[/{id}]`,
`GET /currencies/{code}`, `GET|POST /currencies/{code}/rate-history`, `GET /envelopes/allocations/detail`,
`GET /reconciliation/last-check/{account}`, `GET /reconciliation/profiles`, `DELETE /reconciliation/profiles/{id}`,
`POST /transactions/search`, `GET /transactions/export/csv`, `GET /work-profiles/{owner}`.
(The account balance-check answer no longer carries a `recalculate` link in `next_steps`.)

**Python (nothing called them):** `AlertManager.check_budget_alerts`, `BackupManager.compare_backups /
get_backup_timeline / export_backup`, `TransactionCategorizer.suggest_categories` (+ two unused attributes),
`lines_balance_on`, `SpendingPredictor.detect_anomalies`, `TokenData`, `RateRecord`, `TransactionFilter`,
`lookup_isin` (module function), db methods `get_net_worth`, `get_monthly_summary`, `recalculate_account_balance`,
`get_latest_balance_validation`, `get_import_profiles`, `delete_import_profile`, `export_to_json`;
constants `CASH_KINDS`, `TRADE_COST_KINDS`; five validators in `validators.py` (only
`validate_password_strength` is used). The `is_pending` option of a transaction (nothing could set it;
the `confirmed` column stays and is always 1).

**Frontend:** 21 unused calls in `services/api.ts`, six unused form schemas in `lib/validations.ts`,
six unused helpers in `lib/money.ts`, `formatNumber`, eight unused types, two unused constants,
and `export` taken off 27 things used only in their own file.

**Tests:** rewritten to read through production code (new `tests/helpers.py`: `month_totals`, `net_worth_now`);
tests of removed code deleted (single-account recalculation, profile deletion, four validators).

## Deliberately left (do not "finish" these without thinking)

- `db.get_currency`, `convert_at_date`, `get_exchange_rate_history`: only tests call them, but they pin
  the exchange-rate rules; removing them meant rewriting the rate tests.
- The `confirmed` column and the "unconfirmed rows are ignored" filter in `where-money-went`
  (`test_release_2_14_0`). Removing the column is a schema change.
- Column `transactions.recurring_template_id`: nothing reads it, but dropping a column needs a migration.
- Your real database still holds two empty leftover tables the code never creates: `user_sessions`,
  `debt_payments_old`. Harmless; drop by hand if you wish.
- The by-category loops in `reports.py` (monthly summary, spending trends, tags), `review.py` and the
  "loan payment counts under Debt" rule (`_debt_view`, `spending_trends`, `review._Lines`, the Debt
  budget SQL) are still separate: they add up by category inside the same loop and are pinned equal by
  `test_release_2_42_1.py`, `2_43_0` and `2_39_0`. Merging them is a rewrite, not a clean-up.

## Mistake caught during the work

`GET /accounts/{id}/validations` was removed in step 1 because a scan missed a call that spans two lines
(`BalanceValidationDialog.tsx`). `tsc` caught it and step 2 restores the route and its client call.
Lesson: after removing a route, run `tsc`; a multi-line call hides from a text search.
