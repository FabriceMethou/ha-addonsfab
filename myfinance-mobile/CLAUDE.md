# CLAUDE.md

Guidance for Claude Code working in this repository.

## What this is

A Flutter companion for the MyFinance tracker. It displays budgets, accounts,
transactions and reports, and drives a home-screen widget showing budget
status against the pace of the month. **It writes no financial data**, apart
from the payment notifications it collects (see below).

Android is the target that ships. iOS builds from the same code but its widget
is a separate WidgetKit extension that does not exist yet.

## The backend lives in another repository

```
~/Documents/Dev/ha-addonsfab/myfinanceapp/     # FastAPI + React, the live copy
```

Beware: a second, older copy exists at `~/Documents/Dev/myfinanceapp/` with
uncommitted work in it. It is **not** the source of truth. Backend changes
belong in the `ha-addonsfab` copy.

This project was moved between machines, so paths from earlier sessions may be
stale. On the current one Flutter is version-managed at `~/flutter/<version>/`
and the project needs Dart 3.13 or newer, and the Android SDK is at
`~/android-sdk`.

## Non-negotiable rules

**Read-only, structurally, with one agreed exception.** `lib/data/finance_api.dart`
declares only `GET` methods for financial data, plus the phone's own sign-in
calls (sign in, MFA, create its access key, revoke it). Do not add a write path
there. The exception, agreed with the user (Dec 2026): `lib/data/capture_api.dart`
posts the payment-app notifications the phone saw (Google/Samsung Wallet, Trade
Republic) to `/api/capture/notifications`, the only path the server lets a
phone key write to. A planned second step lets the key confirm and categorise
lines marked *To review*; nothing beyond that without asking.

**Payment capture.** `android/.../capture/PaymentNotificationListener.kt` is a
NotificationListenerService that only appends JSON lines to a private file
(`capture/queue.jsonl`), never networks and holds no key.
`lib/bridge/payment_capture.dart` sends the file (renaming it first) at start,
from Settings, and from a 15-minute WorkManager task while the switch is on.
Since 1.6.0 the listener also asks WorkManager for a send 10 s after each
notification (`SendSoon` in the listener: a one-off `BackgroundWorker` with the
Dart task `payment-capture-send`, unique, APPEND_OR_REPLACE), so payments
arrive without opening the app. It still holds no key: the send runs in Dart.
The task name is written in both files; keep them equal.
The list of apps comes from the server (`/api/capture/apps`).

**Updates come from the user's server, not a store.** The website uploads an
APK (`/api/phone-app/upload`); the app checks `/api/phone-app/latest` daily,
downloads, verifies the SHA-256 natively, and opens Android's installer
(`lib/bridge/app_update.dart`, `MainActivity.kt`). Bump `version:` in
pubspec.yaml (the build number must grow) for every release. **Release builds
are signed with the key in `~/.myfinance-signing/`** (copied to the gitignored
`android/key.properties`). An APK signed with any other key cannot update the
installed app: never build a release without it, and keep it backed up.

**A phone access key, not tokens** (server 2.17+). After sign-in the app asks
for a key (`POST /api/auth/device-keys`), stores only that, and sends it as the
bearer. The server makes it read-only and never admin; it does not expire, so
nothing refreshes. A 401 on a key is checked before anything is dropped
(1.4.1, `_keyRefused` in `dio_client.dart`): only if `/api/auth/me` also
answers 401 was the key revoked, and the app signs out keeping cached figures
marked stale. A single 401 (a server restarting, say) must never cost the key:
that is what asked people to sign in again after an update. "Sign out" revokes the key
(`DELETE /api/auth/device-keys/current`). Against an older server, or if the key
request fails, the token pair is stored as before, and a later start swaps it
for a key.

**Never aggregate on the device.** Report and budget endpoints return amounts
already converted server-side into the display currency. List endpoints
(transactions, accounts) return raw amounts in each account's own currency, and
they include both legs of every transfer. Summing a transaction list therefore
produces a wrong total even in a single-currency setup. Every total, average and
balance comes from an endpoint.

The one exception is `lib/domain/budget_pace.dart`, which compares values the
server already aggregated into one currency.

**Never recompute `percentage`.** The server computes it before currency
conversion. Recomputing it from the rounded, converted `actual` and `budget`
drifts, and the app would colour a category differently from the website.

**Offline reads come from the cache, and say so.** Every screen goes through
`withCache`: a successful fetch is stored, and a network failure falls back to
what was stored, marked stale and banner-ed with its age. Never present cached
figures as current — on a finance app that is the one unforgivable bug. A
failure with nothing cached throws, because an error page is honest where an
empty state would read as "you have no data".

**The new look (1.3.0).** Same palette as the website's new look
(`ui/theme.dart`, `AppColors`): soft green/amber/red for the ≥80 % and ≥100 %
meanings, accent `#3F68CF`, light and dark. Glass only on the tab bar
(`HomeShell`, `extendBody` + blur), opaque cards under every figure; lists
add `MediaQuery.paddingOf(context).bottom` so their end clears the bar. The
theme follows the one chosen on the website (Settings › Appearance, new look:
`/api/auth/appearance`, cached), else the phone's setting. **Home is the first
tab** (`features/home/`): left in this month's budgets (`BudgetOverview`),
budgets nearly used, bills coming up (`/api/reports/upcoming-bills`, server
2.34+), this month, net worth with "growing x% a year"
(`/api/reports/investments/yearly-return`, 2.35+). Reads a server may not have
yet go through `_optional` in `finance_api.dart`: a 404 hides the card.

**Settings is a tab (1.6.0)**, the last of the bottom bar,
`features/settings/settings_screen.dart`, and it scrolls (1.5.1 opened it from
a gear on Home and Budgets; the user wanted it standalone). Being a tab, it
must never `Navigator.pop()` (Sign out used to). It used to be a
bottom sheet that grew taller than the screen, hiding "Check for updates";
`test/features/settings_screen_test.dart` keeps every row reachable on a
360 × 640 phone. Add new settings as rows there, never a sheet.

**Bars, ring and charts (1.5.0).** One style, as on the website: `GradientBar`
and `SoftCard` in `ui/surfaces.dart` (soft track, pale-to-full gradient,
rounded), `PacedBar` with a slim faint pace marker, `BudgetRing` slim with a
gradient arc and the pace as a dot, charts without grid, curved, fading fill,
labels kept inside (`SideTitleFitInsideData`). Sections sit in cards.

**The widget's two looks (1.4.0).** Liquid glass by default, Solid as an
option in the app's Settings (`lib/bridge/widget_style.dart`, key
`widget_style` next to the payload, not inside it: no payload version bump).
Glass is `res/drawable(-night)/widget_glass.xml` (layered translucent
gradients, rim, sheen): a widget cannot blur, so it is see-through, not
frosted. On glass the text is white and the severity shades lighter
(`WidgetColors` in `BudgetWidget.kt`); meanings never change.

**Stay consistent with the website.** Colour thresholds (≥100 % over, ≥80 %
close), category colours from the API, `display_currency` from
`/api/settings/`, two-decimal currency formatting. If the two clients disagree
about a number, both lose credibility.

## Layout

```
lib/core/      net · auth · cache · format   — must be usable from a bare isolate
lib/domain/    budget_pace.dart + models     — pure Dart, no dependencies
lib/data/      GET-only API + repositories
lib/features/  one directory per screen      — never used by the isolate
lib/bridge/    widget payload · sync · background entry point
android/app/src/main/kotlin/.../widget/      — Glance widget, native
```

The background sync that refreshes the widget runs in a **separate Dart
isolate** with no widget tree and no live Riverpod container. Everything from
stored tokens to written snapshot must be constructible cold. That is why no
business logic may live under `lib/features/`.

## Traps confirmed against the running API

- `POST /api/auth/token` is **form-urlencoded** — the only such endpoint. JSON returns 422.
- Error `detail` is a string on 4xx but a **list of objects** on 422. Parse both.
- Expenses are negative, income positive; `amount` is in `account_currency`.
- Use `effective_owner_id`, not `owner_id`.
- `bank_name` is nullable.
- Transactions carry both `transaction_date` and a `date` alias for the website; prefer `transaction_date`.
- `limit` on `/api/transactions/` caps at 1000; `total` is returned for paging.

## Build and test

**Generated code is not committed.** `*.freezed.dart` and `*.g.dart` are
gitignored, so a fresh clone does not compile until you run codegen. Do this
first, and again after touching anything in `lib/domain/models/`:

```bash
dart run build_runner build
```

```bash
flutter analyze     # must be clean; no warnings tolerated
flutter test        # hermetic, needs nothing running
flutter build apk --debug
```

`android/app/build.gradle.kts` pins `compileSdk = 37` rather than following
`flutter.compileSdkVersion`, because flutter_secure_storage requires it. AGP
warns that 36 is its highest recommended value; that warning is expected.

### Fixtures

`test/fixtures/` holds real API responses, anonymised — see its README. Model
tests run against them, so a change in the backend's response shape turns a test
red instead of surfacing as a crash on the phone.

### Live tests

`test/live/` drives the real HTTP stack against a running backend. It skips
itself unless pointed at one, so the ordinary suite stays hermetic. Run it after
touching anything in `lib/core/net/`, where a fixture cannot tell you whether
the wire format is still right:

```bash
MYFINANCE_LIVE=http://127.0.0.1:8199 \
MYFINANCE_USER=… MYFINANCE_PASS=… flutter test test/live
```

It caught two things fixtures could not: booleans arriving from SQLite as `0`
and `1` rather than `true`/`false`, and `ApiException` being buried inside
`DioException` so that every `catch` upstream missed it.
