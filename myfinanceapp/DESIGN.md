# MyFinance design

Two looks live side by side. Each person picks one in **Settings › Appearance**
(saved with their account, `users.ui_look` / `ui_theme`); Classic is the
default, and stays until the household has reviewed the new look.

- **Classic**: the original dark "glass" look. `src/index.css` and
  `tailwind.config.cjs`. Do not restyle it; fix bugs only.
- **New look** (2.32.0): calm glass, light or dark (or the device's).
  Approved mockup: https://claude.ai/artifact/4a4WjKgaCohs9ZSjZCWDVQ

## How the new look is built

- `AppearanceContext` sets `<html data-look="new" data-theme="light|dark">`;
  `public/appearance-boot.js` does it before the first paint from the last
  choice on this browser.
- `src/styles/new-look.css` holds the two themes as `--n-…` variables
  ("R G B" triplets, plus `-a` alphas for see-through surfaces), the glass,
  and corrections. Its colour utilities come from `tailwind.new.cjs`: every
  named colour (`bg-card`, `text-foreground-muted`, `text-emerald-500`…) is
  regenerated from the variables under `html[data-look="new"]`, so a page
  written with the shared colour names follows the new look with no change.
- A page whose *layout* changes has a second component, picked by `ByLook` in
  `App.tsx` (the dashboard: `DashboardNewPage`), or an `isNew` branch inside
  the page when the logic is shared (`TransactionsPage`'s day grouping, the
  most-used categories in `TransactionDialog`). Classic must render exactly as
  before: no wrapper elements, no changed classes on the classic path.

## Rules for new work

- **Colours by name only**: `bg-card`, `border-border`, `text-foreground`,
  `text-foreground-muted`, `text-success` / `-error` / `-warning`,
  `bg-primary`. No hex in classes or styles: a hex stays the classic colour in
  the new look (and breaks the light theme). Charts that need a literal colour
  take it per theme (see `CHART_ACCENT` in `DashboardNewPage`).
- **Money colour, the household's rule** (2.41.0): green is good money
  (money in, saved, a gain), red is money going out or lost (money out, a
  negative balance, over budget), grey is nothing (an amount of 0). Headline
  figures follow it (Reports › Review); lists of single lines (biggest
  expenses, transactions) stay plain text, or a page becomes a wall of red.
- **Type**: semi-bold at most (`font-bold` is drawn as 600 in the new look);
  amounts use `tabular-nums` and align right.
- **Surfaces**: `glass` (via `Card`) or `glass rounded-2xl border border-border`.
  No glow blobs, no grow-on-hover, no colour washes behind the page (2.50.0).
- **Bars and accent** (2.50.0): progress bars are solid, never a gradient. In a
  list of bars only the one that matters takes `bg-primary`, the rest
  `bg-foreground-subtle/50`. Labels and headings are sentence case, never
  uppercase with wide tracking.
- **One sentence first**: a screen opens with the answer to its question
  ("Left in this month's budgets"), details below.
- **Words for her**: say what a figure means ("What you own, minus debts"),
  no internal terms; an empty block says why and where to go.
- **Accessibility**: real buttons and labels, `aria-label` on icon buttons,
  `aria-pressed` on toggles, 40 px targets, text contrast AA in both themes.
- **Check both looks** before shipping a visual change (light, dark, classic).
