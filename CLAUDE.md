# CLAUDE.md

A personal Home Assistant add-on repository; each top-level directory is an
independent add-on. Home Assistant installs straight from GitHub `main` and
builds each add-on locally from its `Dockerfile`. The production host is amd64.

- `myfinanceapp/` (MyFinance): active, most of the work.
- `traccar-backend/` (MyLife360, slug `mylife360_backend`): active; the server
  for the family-location Android app, which lives in `../AndroidApp`.
- `crater/`, `openproject/`: old and unmaintained.

**Read the add-on's own CLAUDE.md before you work on it.** They hold the
commands, architecture, release steps and hard-won rules:

- `myfinanceapp/app/CLAUDE.md` (for `frontend/` work too): also read
  `myfinanceapp/DESIGN.md` before any visual change, `myfinanceapp/COMPARISON.md`
  for the roadmap, and `myfinanceapp/SHOP_LOOKUP.md` for the parked study of a
  local AI that suggests a category for new shops.
- `traccar-backend/CLAUDE.md` (user-facing docs are in `traccar-backend/DOCS.md`).

Keep a change inside one add-on's directory unless it really is repo-wide.

## Shipping (all add-ons)

Home Assistant offers an update only when `version` in the add-on's
`config.yaml` changes. A release bumps that version, plus the other copies the
add-on's CLAUDE.md lists. It also adds a top entry to the add-on's
`CHANGELOG.md`, written for the person using the add-on rather than for
developers. Work and commit on `main` (no feature branches: the user tests
from `main`). Push only once the user approves. A docs-only change needs no bump.

## Dependencies and data

A new Python dependency must ship a musllinux wheel for Python 3.14 on amd64
and aarch64: the images are Alpine, and MyLife360's has no compiler.

These add-ons hold personal financial and location data. Never commit real
data, and never test against a live database: use a copy. `.githooks/pre-commit`
blocks data files only after `git config core.hooksPath .githooks`, so check
that it is set in a fresh clone.
