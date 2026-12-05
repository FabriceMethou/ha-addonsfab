# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this repository is

A personal Home Assistant add-on repository (`repository.yaml`). Home Assistant
installs straight from GitHub `main`; no `config.yaml` has an `image:` key, so
the Supervisor builds each add-on locally from its `Dockerfile` (base images
pinned in each `build.yaml`). The production host is amd64.

Each top-level directory is an independent add-on, and its folder name matches
the `slug` in its `config.yaml` (except `traccar-backend`, slug `mylife360_backend`):

| Directory | Add-on | State |
|---|---|---|
| `myfinanceapp/` | MyFinance / "Finance Tracker": FastAPI + SQLite backend (`app/`), React + TypeScript frontend (`frontend/`) | Active, most of the work |
| `traccar-backend/` | MyLife360 Backend: FastAPI server for the family-location Android app (which lives in `../../AndroidApp`) | Active |
| `crater/`, `openproject/` | Wrappers around upstream PHP / OpenProject images | Old and unmaintained (0.1.0) |

**Read the add-on's own CLAUDE.md before you work on it.** They hold the
commands, architecture, release steps and hard-won rules:

- `myfinanceapp/app/CLAUDE.md`: also read `myfinanceapp/DESIGN.md` before any
  visual change, `myfinanceapp/COMPARISON.md` for the roadmap, and
  `myfinanceapp/SHOP_LOOKUP.md` for the parked study of a local AI that
  suggests a category for new shops.
- `traccar-backend/CLAUDE.md` (user-facing docs are in `traccar-backend/DOCS.md`).

Keep a change inside one add-on's directory unless it really is repo-wide.

## Shipping (all add-ons)

Home Assistant offers an update only when `version` in the add-on's
`config.yaml` changes. A release bumps that version, plus the other copies the
add-on's CLAUDE.md lists. It also adds a top entry to the add-on's
`CHANGELOG.md`, written for the person using the add-on rather than for
developers. Work and commit on `main` (no feature branches: the user tests
from `main`). Push only once the user approves. A docs-only change needs no bump.

## CI and data hygiene

`.github/workflows/ci.yml` runs on every push to `main` and on PRs:

- MyFinance backend: `pytest` on Python 3.14 from `myfinanceapp/app`
  (`PYTHONPATH` = that directory, `JWT_SECRET_KEY` set).
- MyLife360 backend: `pytest -q` from `traccar-backend` (`PYTHONPATH` = that directory).
- MyFinance frontend: `npx tsc --noEmit`, `npm run lint`, `npm run build`.
- A check that fails if any database, dump, trained model, virtualenv,
  `node_modules` or `.pyc` is tracked.

Python 3.14 matches the add-on images (Home Assistant base on Alpine 3.24,
musl). A new Python dependency must ship a musllinux wheel for Python 3.14 on
amd64 and aarch64, because nothing compiles in the image.

These add-ons hold personal financial and location data. `.githooks/pre-commit`
refuses staged SQLite files (detected by header), `*.db`/`*.pkl`/`*.joblib`,
backup indexes and runtime config files. Git activates it only after
`git config core.hooksPath .githooks`, so check that it is set in a fresh
clone. Never commit real data, and never test against a live database: use a
copy.

Dependabot (`.github/dependabot.yml`) holds back pandas, numpy and joblib
(Alpine supplies them) and holds back MyFinance frontend major versions.
