# MyFinance design

One look (2.32.0, the only one since 2.52.0): calm glass, light or dark (or
the device's). Each person picks the theme in **Settings › Appearance** (saved
with their account, `users.ui_theme`; `ui_look` is no longer read).
Approved mockup: https://claude.ai/artifact/4a4WjKgaCohs9ZSjZCWDVQ

The classic dark look was removed in 2.52.0, and its Tailwind config was
merged into the new look's in 2.62.0: one `tailwind.config.cjs`, one
`src/index.css` (Tailwind's layers and the focus ring), then
`src/styles/new-look.css` for the themes.

## How the new look is built

- `index.html` fixes `<html data-look="new">`; `AppearanceContext` sets
  `data-theme="light|dark"`, and `public/appearance-boot.js` does it before
  the first paint from the last choice on this browser.
- `src/styles/new-look.css` holds the two themes as `--n-…` variables
  ("R G B" triplets, plus `-a` alphas for see-through surfaces), the glass,
  and corrections. `tailwind.config.cjs` turns every named colour
  (`bg-card`, `text-foreground-muted`, `text-emerald-500`…) into those
  variables, so a page written with the shared colour names follows the
  theme with no change.

## Rules for new work

- **Colours by name only**: `bg-card`, `border-border`, `text-foreground`,
  `text-foreground-muted`, `text-success` / `-error` / `-warning`,
  `bg-primary`. No hex in classes or styles: a hex does not follow the
  theme (and breaks the light theme). Every chart, on any page, takes its
  colours from `lib/chartColors.ts` (see Charts below).
- **One "are you sure?" window**: `ConfirmDialog` (a question, one plain
  sentence saying what happens, Cancel, a red button). Never a new one.
- **Money colour, the household's rule** (2.41.0): green is good money
  (money in, saved, a gain), red is money going out or lost (money out, a
  negative balance, over budget), grey is nothing (an amount of 0). Headline
  figures follow it (Reports › Review); lists of single lines (biggest
  expenses, transactions) stay plain text, or a page becomes a wall of red.
- **Type**: semi-bold at most (`font-bold` is drawn as 600 in the new look);
  amounts use `tabular-nums` and align right.
- **Tall windows**: `DialogFooter sticky` keeps the buttons in view (2.77.1, the
  add window).
- **Surfaces**: `glass` (via `Card`) or `glass rounded-2xl border border-border`.
  No glow blobs, no grow-on-hover, no colour washes behind the page (2.50.0).
- **Bars and accent** (2.50.0): progress bars are solid, never a gradient. In a
  list of bars only the one that matters takes `bg-primary`, the rest
  `bg-foreground-subtle/50`. Labels and headings are sentence case, never
  uppercase with wide tracking.
- **Solid tiles** (2.80.0, dashboard only): one full colour per message,
  `bg-tile-blue / -green / -red / -ochre / -teal / -violet`, always with white
  text (AA in both themes). Each colour has one meaning: blue the budgets, red
  over, ochre going too fast, violet to check, teal to finish, green saved.
  In share tiles (`ShareTiles`: width = share of the total) they only tell the
  parts apart. No tile for something that needs nothing from anyone.
- **Big figures** (2.80.0): the dashboard's headline amounts use `BigFigure` and
  `formatWhole` (no cents); cents stay in lists and on the other pages.
- **The month's dial** (2.80.0, `dashboard/MonthDial.tsx`): one mark per day,
  longer when the bill is bigger, `chart-out` for bills and green for money to
  come. Never spending per day: the couple found it added nothing. Below `sm`
  the names move to a list under it.
- **Charts** (2.55.0): take colours from `useChartColors()` (accent, money
  in, money out, compared, grid, in `lib/chartColors.ts`) and `axisProps`, with `ChartTooltip` for the
  hover panel; several series use `useSeriesColors()`, which has no red or
  green. A share by category is `CategoryBreakdown` (a list with bars), never
  a pie or a donut.
- **One sentence first**: a screen opens with the answer to its question
  ("Left in this month's budgets"), details below.
- **Words for her**: say what a figure means ("What you own, minus debts"),
  no internal terms; an empty block says why and where to go.
- **Accessibility**: real buttons and labels, `aria-label` on icon buttons,
  `aria-pressed` on toggles, 40 px targets, text contrast AA in both themes.
- **Check both themes** before shipping a visual change (light and dark).
