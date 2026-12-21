"""
Backup and restore.

This is the module you fall back on when everything else has failed, and it was
covered by no test at all. What matters here is not that a file appears, but
that restoring genuinely returns the database to its earlier state and that a
corrupted archive is refused rather than silently written over live data.

Run:
  cd app && JWT_SECRET_KEY=test PYTHONPATH=$PWD \
    ../.venv-dev/bin/python -m pytest tests/test_backup_restore.py -v
"""
import gzip
import os
import shutil
import tempfile

import pytest

import sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from backup_manager import BackupManager
from database import DatabaseError, FinanceDatabase


@pytest.fixture
def workspace():
    d = tempfile.mkdtemp()
    db_path = os.path.join(d, "finance.db")
    db = FinanceDatabase(db_path=db_path)
    manager = BackupManager(db_path=db_path, backup_dir=os.path.join(d, "backups"))
    yield {"dir": d, "db_path": db_path, "db": db, "manager": manager}
    shutil.rmtree(d, ignore_errors=True)


def add_account(db, name, balance=0.0):
    return db.add_account({
        "name": name, "owner_id": db.get_owners()[0]["id"], "balance": balance,
        "currency": "EUR", "account_type": "checking",
    })


def account_names(db_path):
    return sorted(a["name"] for a in FinanceDatabase(db_path=db_path).get_accounts())


# ── creating ─────────────────────────────────────────────────────────────────

def test_a_backup_records_a_checksum_and_a_size(workspace):
    add_account(workspace["db"], "Checking", 100.0)
    record = workspace["manager"].create_backup("manual", "test")

    assert record is not None
    assert record["checksum"]
    assert record["size_bytes"] > 0
    assert os.path.exists(record["path"])


def test_backups_are_compressed_by_default(workspace):
    record = workspace["manager"].create_backup("manual", "test")
    assert record["compressed"] is True
    assert record["filename"].endswith(".gz")
    # Readable as gzip, and holds a real SQLite file.
    with gzip.open(record["path"], "rb") as f:
        assert f.read(15) == b"SQLite format 3"


def test_backups_are_listed_newest_first(workspace):
    first = workspace["manager"].create_backup("manual", "one")
    second = workspace["manager"].create_backup("manual", "two")
    listed = workspace["manager"].list_backups()
    assert [b["id"] for b in listed][:2] == [second["id"], first["id"]]


# ── restoring ────────────────────────────────────────────────────────────────

def test_restoring_undoes_everything_after_the_backup(workspace):
    db, path = workspace["db"], workspace["db_path"]
    add_account(db, "Before", 1234.56)
    record = workspace["manager"].create_backup("manual", "checkpoint")

    add_account(db, "After", 999.0)
    assert account_names(path) == ["After", "Before"]

    assert workspace["manager"].restore_backup(record["id"]) is True

    assert account_names(path) == ["Before"]
    restored = FinanceDatabase(db_path=path).get_accounts()[0]
    assert restored["balance"] == 1234.56


def test_restoring_takes_a_safety_copy_first(workspace):
    """The pre-restore snapshot is the only way back if the restore was a mistake."""
    add_account(workspace["db"], "Before")
    record = workspace["manager"].create_backup("manual", "checkpoint")
    add_account(workspace["db"], "After")

    workspace["manager"].restore_backup(record["id"])

    types = [b["type"] for b in workspace["manager"].list_backups()]
    assert "pre_restore" in types, "restoring must snapshot the current state first"


def test_restoring_an_unknown_backup_is_refused(workspace):
    with pytest.raises(ValueError):
        workspace["manager"].restore_backup(9999)


def test_a_missing_archive_is_reported_not_ignored(workspace):
    record = workspace["manager"].create_backup("manual", "test")
    os.unlink(record["path"])
    with pytest.raises(FileNotFoundError):
        workspace["manager"].restore_backup(record["id"])


def test_a_corrupted_archive_does_not_pass_silently(workspace):
    """A truncated or altered archive must fail loudly, not restore garbage."""
    add_account(workspace["db"], "Before")
    record = workspace["manager"].create_backup("manual", "test")

    with gzip.open(record["path"], "wb") as f:
        f.write(b"this is not a database")

    with pytest.raises(Exception):
        workspace["manager"].restore_backup(record["id"])


# ── housekeeping ─────────────────────────────────────────────────────────────

def test_deleting_a_backup_removes_the_file_and_the_record(workspace):
    record = workspace["manager"].create_backup("manual", "test")
    path = record["path"]

    assert workspace["manager"].delete_backup(record["id"]) is True

    assert not os.path.exists(path)
    assert record["id"] not in [b["id"] for b in workspace["manager"].list_backups()]


def test_statistics_reflect_what_exists(workspace):
    workspace["manager"].create_backup("manual", "one")
    workspace["manager"].create_backup("auto", "two")
    stats = workspace["manager"].get_backup_statistics()
    assert stats["total_backups"] >= 2


def test_a_backup_can_be_exported_and_imported_back(workspace):
    add_account(workspace["db"], "Exported", 42.0)
    record = workspace["manager"].create_backup("manual", "test")

    # What the download route hands out is the stored file: copy it and upload it back.
    import shutil
    outbox = os.path.join(workspace["dir"], "outbox")
    os.makedirs(outbox)
    exported = shutil.copy2(record["path"], outbox)
    assert os.path.exists(exported)

    imported = workspace["manager"].import_backup(exported)
    assert imported is not None
    assert imported["id"] != record["id"]


# ── a live database (2.16.5) ─────────────────────────────────────────────────

def test_a_backup_includes_changes_still_in_the_write_ahead_log(workspace):
    """Copying the file missed them: the app keeps writing while a backup runs."""
    import sqlite3
    # An open connection that has read the database: the log is not folded back
    # in while it is there. (SELECT 1 alone does not open the file everywhere.)
    keeper = sqlite3.connect(workspace["db_path"])
    keeper.execute("SELECT COUNT(*) FROM accounts").fetchone()
    add_account(workspace["db"], "Just added")
    assert os.path.getsize(workspace["db_path"] + "-wal") > 0

    record = workspace["manager"].create_backup("manual", "test")
    keeper.close()
    restored = os.path.join(workspace["dir"], "check.db")
    with gzip.open(record["path"], "rb") as f_in, open(restored, "wb") as f_out:
        shutil.copyfileobj(f_in, f_out)
    assert "Just added" in account_names(restored)


def test_a_damaged_archive_leaves_the_live_database_untouched(workspace):
    """It used to be written over the live file before the checksum was compared."""
    add_account(workspace["db"], "Live")
    record = workspace["manager"].create_backup("manual", "test")
    with gzip.open(record["path"], "wb") as f:
        f.write(b"this is not a database")
    backups_before = len(workspace["manager"].list_backups())

    with pytest.raises(ValueError, match="nothing was restored"):
        workspace["manager"].restore_backup(record["id"])

    assert account_names(workspace["db_path"]) == ["Live"]
    assert len(workspace["manager"].list_backups()) == backups_before   # no safety copy needed


def test_a_restore_reaches_a_connection_already_open(workspace):
    """The app keeps its connections; the restore goes through SQLite, not over the file."""
    import sqlite3
    add_account(workspace["db"], "Before")
    record = workspace["manager"].create_backup("manual", "test")
    add_account(workspace["db"], "After")
    open_conn = sqlite3.connect(workspace["db_path"])
    assert open_conn.execute("SELECT COUNT(*) FROM accounts").fetchone()[0] == 2

    workspace["manager"].restore_backup(record["id"])
    assert open_conn.execute("SELECT name FROM accounts").fetchall() == [("Before",)]
    open_conn.close()


def test_an_upload_that_is_not_a_database_is_refused(workspace):
    bogus = os.path.join(workspace["dir"], "upload.db")
    with open(bogus, "wb") as f:
        f.write(b"not sqlite at all" * 100)
    with pytest.raises(ValueError, match="not a readable database"):
        workspace["manager"].import_backup(bogus)
    assert workspace["manager"].list_backups() == []


# ── 2.58.0: backups that happen, survive and reach the cloud ─────────────────

import json
from datetime import datetime, timedelta

import backup_manager as backup_manager_module


def test_a_failed_write_leaves_the_backup_list_readable(workspace, monkeypatch):
    """A power cut halfway through writing the list used to leave it cut off,
    and the add-on could not start."""
    manager = workspace["manager"]
    manager.create_backup("manual", "first")

    def cut_off(data, f, **kwargs):
        f.write('{"backups": [')
        raise OSError("power cut")

    monkeypatch.setattr(backup_manager_module.json, "dump", cut_off)
    with pytest.raises(OSError):
        manager.create_backup("manual", "second")
    monkeypatch.undo()

    reloaded = BackupManager(db_path=workspace["db_path"],
                             backup_dir=os.path.join(workspace["dir"], "backups"))
    assert [b["description"] for b in reloaded.metadata["backups"]] == ["first"]


def test_an_uploaded_backup_keeps_its_name_and_outlives_the_clean_up(workspace):
    manager = workspace["manager"]
    exported = manager.create_backup("manual", "to upload")["path"]
    upload = os.path.join(workspace["dir"], "upload.db.gz")
    shutil.copy(exported, upload)

    imported = manager.import_backup(upload, "finance-2025.db.gz")
    assert imported["description"] == "Imported from finance-2025.db.gz"
    assert imported["type"] == "imported"

    # A month and a day later, an automatic backup runs the clean-up.
    for backup in manager.metadata["backups"]:
        backup["timestamp"] = (datetime.now() - timedelta(days=31)).isoformat()
    manager.create_backup("auto", "next day")

    assert imported["id"] in [b["id"] for b in manager.metadata["backups"]]
    assert os.path.exists(imported["path"])
    assert manager.restore_backup(imported["id"])


def test_two_uploads_with_the_same_name_keep_two_files(workspace):
    manager = workspace["manager"]
    exported = manager.create_backup("manual", "to upload")["path"]
    first = manager.import_backup(exported, "finance.db.gz")
    second = manager.import_backup(exported, "finance.db.gz")   # within the same second
    assert first["path"] != second["path"]
    manager.delete_backup(second["id"])
    assert os.path.exists(first["path"])


class FakeCloud:
    def __init__(self):
        self.sent = []

    def sync_backup(self, path):
        self.sent.append(path)
        return True


@pytest.fixture
def daily(workspace, monkeypatch):
    from api import backups
    monkeypatch.setattr(backups, "backup_mgr", workspace["manager"])
    monkeypatch.setattr(backups, "db", workspace["db"])
    return backups


def test_the_daily_backup_runs_when_the_last_is_a_day_old(daily, workspace):
    manager = workspace["manager"]
    first = daily.daily_backup()
    assert first and first["type"] == "auto"
    assert daily.daily_backup() is None          # an hour later: not due

    manager.metadata["settings"]["last_auto_backup"] = (
        datetime.now() - timedelta(hours=25)).isoformat()
    assert daily.daily_backup()["type"] == "auto"


def test_the_daily_backup_goes_to_the_cloud_when_that_is_on(daily, monkeypatch):
    cloud = FakeCloud()
    monkeypatch.setattr(daily, "cloud_manager", lambda: (cloud, None))
    record = daily.daily_backup()
    assert cloud.sent == [record["path"]]


def test_a_cloud_failure_keeps_the_local_backup(daily, monkeypatch, workspace):
    def broken():
        raise ConnectionError("no network")
    monkeypatch.setattr(daily, "cloud_manager", broken)
    record = daily.daily_backup()
    assert os.path.exists(record["path"])


def test_turning_the_cloud_on_needs_no_restart(daily, workspace, monkeypatch):
    db = workspace["db"]
    assert daily.cloud_manager() == (None, daily.NO_CLOUD)

    db.set_preference("cloud_webdav_url", "https://cloud.example/remote.php/dav")
    db.set_preference("cloud_enabled", "true")
    monkeypatch.delenv("WEBDAV_PASSWORD", raising=False)
    assert daily.cloud_manager() == (None, daily.NO_CLOUD_PASSWORD)

    monkeypatch.setenv("WEBDAV_PASSWORD", "secret")
    cloud, problem = daily.cloud_manager()
    assert problem is None and cloud is not None


def test_the_upload_route_keeps_the_real_file_name(workspace, monkeypatch):
    import inspect
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from api import backups
    from api.auth import get_current_user, User

    # A plain route runs in the thread pool; an async one held up every request.
    assert not inspect.iscoroutinefunction(backups.upload_backup)
    monkeypatch.setattr(backups, "backup_mgr", workspace["manager"])
    app = FastAPI()
    app.include_router(backups.router, prefix="/api/backups")
    app.dependency_overrides[get_current_user] = lambda: User(username="admin", is_admin=True)

    exported = workspace["manager"].create_backup("manual", "to upload")["path"]
    with open(exported, "rb") as f:
        response = TestClient(app).post("/api/backups/upload",
                                        files={"file": ("finance-2025.db.gz", f)})
    assert response.status_code == 200, response.text
    assert response.json()["backup"]["description"] == "Imported from finance-2025.db.gz"


# ── 2.61.0: a backup from before schema 18 is refused ───────────────────────

def test_a_backup_too_old_to_open_is_refused_before_anything_changes(workspace):
    """The upgrades from older databases were removed: such a backup would
    stop the add-on at its next start, so neither an upload nor a restore takes it."""
    import sqlite3
    manager = workspace["manager"]
    record = manager.create_backup("manual", "kept")
    old = os.path.join(workspace["dir"], "old.db")
    FinanceDatabase(db_path=old)
    conn = sqlite3.connect(old)
    conn.execute("PRAGMA user_version = 17")
    conn.commit()
    conn.close()

    with pytest.raises(ValueError, match="older MyFinance"):
        manager.import_backup(old, "finance-2024.db")
    assert [b["id"] for b in manager.list_backups()] == [record["id"]]

    with pytest.raises(DatabaseError, match="older MyFinance"):
        FinanceDatabase(db_path=old)
