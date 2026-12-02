"""
2.30.0: "Download all my data".

The Backup page downloads a zip of CSV files: one per table, a readable
transactions file with names instead of ids, and a README. Sign-in data and
stored settings are never in it. Only an administrator can download it, so a
phone key cannot. Every table is either exported or deliberately left out, so a
new table holding secrets cannot slip in unnoticed.

Run:
  cd app && JWT_SECRET_KEY=test PYTHONPATH=$PWD \
    $VENV/bin/python -m pytest tests/test_release_2_30_0.py -v
"""
import csv
import io
import zipfile

import pytest

import data_export
from api.auth import User, get_current_user
from tests.test_release_2_11_1 import add_account
from tests.test_sign_in_security import app as auth_app, bearer, phone_key  # noqa: F401


@pytest.fixture
def export_api(api, monkeypatch):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from api import backups

    monkeypatch.setattr(backups, "DB_PATH", api.db.db_path)
    app = FastAPI(version="9.9.9")
    app.include_router(backups.router, prefix="/api/backups")
    client = TestClient(app, raise_server_exceptions=False)
    client.db, client.app_ = api.db, app
    return client


def as_user(client, admin):
    client.app_.dependency_overrides[get_current_user] = lambda: User(username="x", is_admin=admin)


def a_line(db):
    owner = db.get_owners()[0]
    account = add_account(db, name="Joint account", balance=0.0, owner=owner["id"])
    with db.db_connection(commit=False) as conn:
        food = tuple(conn.execute(
            "SELECT tt.id, ts.id FROM transaction_types tt JOIN transaction_subtypes ts "
            "ON ts.type_id = tt.id WHERE tt.name = 'Food' LIMIT 1").fetchone())
    db.add_transaction({"account_id": account, "amount": -38.2, "transaction_date": "2026-11-17",
                        "currency": "EUR", "type_id": food[0], "subtype_id": food[1],
                        "description": "weekly shop", "destinataire": "Supermarché", "confirmed": True})
    return owner["name"]


def unzip(response):
    assert response.status_code == 200, response.text
    assert response.headers["content-type"] == "application/zip"
    assert "attachment; filename=\"myfinance-data-" in response.headers["content-disposition"]
    return zipfile.ZipFile(io.BytesIO(response.content))


def rows(archive, name):
    return list(csv.DictReader(io.StringIO(archive.read(name).decode("utf-8-sig"))))


def test_every_table_is_sorted_into_exported_or_left_out(api):
    from auth import AuthManager
    AuthManager(db_path=api.db.db_path)   # the sign-in tables live in the same file
    with api.db.db_connection(commit=False) as conn:
        tables = set(data_export.table_names(conn))
    assert {"users", "device_keys", "transactions"} <= tables
    known = set(data_export.INCLUDED) | set(data_export.EXCLUDED)
    assert tables - known == set(), "sort the new table into INCLUDED or EXCLUDED in data_export.py"
    assert not set(data_export.INCLUDED) & set(data_export.EXCLUDED)


def test_the_zip_holds_the_tables_a_readable_file_and_a_readme(export_api):
    owner = a_line(export_api.db)
    as_user(export_api, admin=True)
    archive = unzip(export_api.get("/api/backups/export"))

    names = set(archive.namelist())
    assert {"README.txt", "transactions_readable.csv", "tables/transactions.csv",
            "tables/accounts.csv", "tables/investment_transactions.csv"} <= names

    line = rows(archive, "transactions_readable.csv")[0]
    assert (line["date"], line["account"], line["owner"], line["category"]) == \
        ("2026-11-17", "Joint account", owner, "Food")
    assert (line["shop_or_person"], float(line["amount"]), line["note"]) == ("Supermarché", -38.2, "weekly shop")

    readme = archive.read("README.txt").decode()
    assert "MyFinance 9.9.9" in readme and "password hashes" in readme


def test_sign_in_data_and_settings_are_never_in_it(export_api):
    export_api.db.set_preference("cloud_webdav_username", "secret-user")
    as_user(export_api, admin=True)
    archive = unzip(export_api.get("/api/backups/export"))
    for table in data_export.EXCLUDED:
        assert f"tables/{table}.csv" not in archive.namelist()
    everything = b"".join(archive.read(name) for name in archive.namelist())
    assert b"secret-user" not in everything


def test_only_an_administrator_can_download_it(export_api):
    as_user(export_api, admin=False)
    response = export_api.get("/api/backups/export")
    assert response.status_code == 403
    assert "administrator" in response.json()["detail"]


def test_a_phone_key_cannot_download_it(auth_app, monkeypatch):  # noqa: F811
    from api import backups
    monkeypatch.setattr(backups, "DB_PATH", auth_app.manager.db_path)
    auth_app.app.include_router(backups.router, prefix="/api/backups")
    _, created = phone_key(auth_app)   # alice is an administrator
    response = auth_app.get("/api/backups/export", headers=bearer(created["key"]))
    assert response.status_code == 403
