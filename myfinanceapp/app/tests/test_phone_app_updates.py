"""
2.29.0: the phone app is served by this server, so phones update themselves.

The version is read from the uploaded APK itself (its compiled manifest, here
taken from a real build); only the MyFinance app is accepted, never an older
version than the one offered; phones read /latest and /download with their key.

Run:
  cd app && JWT_SECRET_KEY=test PYTHONPATH=$PWD \
    $VENV/bin/python -m pytest tests/test_phone_app_updates.py -v
"""
import hashlib
import io
import os
import zipfile

import pytest

import paths
from apk_info import ApkError, apk_info

MANIFEST = os.path.join(os.path.dirname(__file__), "fixtures", "phone_app_manifest_1.1.0.bin")


def make_apk(path, manifest=None, extra=b"classes"):
    with zipfile.ZipFile(path, "w") as z:
        z.writestr("AndroidManifest.xml", manifest if manifest is not None else open(MANIFEST, "rb").read())
        z.writestr("classes.dex", extra)
    return path


def test_the_version_is_read_from_the_apk(tmp_path):
    info = apk_info(make_apk(tmp_path / "app.apk"))
    assert info == {"package": "com.methou.myfinance", "version_code": 2, "version_name": "1.1.0"}


@pytest.mark.parametrize("content", [b"not a zip", None])
def test_not_an_apk(tmp_path, content):
    path = tmp_path / "x.apk"
    if content is None:
        with zipfile.ZipFile(path, "w") as z:
            z.writestr("readme.txt", "hello")
    else:
        path.write_bytes(content)
    with pytest.raises(ApkError):
        apk_info(path)


@pytest.fixture
def phone(monkeypatch, tmp_path):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from api import phone_app
    from api.auth import User, get_current_user

    monkeypatch.setattr(paths, "DATA_DIR", tmp_path)
    app = FastAPI()
    app.include_router(phone_app.router, prefix="/api/phone-app")
    app.dependency_overrides[get_current_user] = lambda: User(username="fabrice", is_admin=True)
    client = TestClient(app, raise_server_exceptions=False)
    client.app_, client.module, client.User, client.dep = app, phone_app, User, get_current_user
    return client


def upload(client, path):
    with open(path, "rb") as f:
        return client.post("/api/phone-app/upload", files={"file": ("app.apk", f)})


def test_upload_then_offer_and_download(phone, tmp_path):
    assert phone.get("/api/phone-app/latest").json() == {"available": False}
    assert phone.get("/api/phone-app/download").status_code == 404

    apk = make_apk(tmp_path / "app.apk")
    response = upload(phone, apk)
    assert response.status_code == 200, response.text
    latest = phone.get("/api/phone-app/latest").json()
    assert (latest["available"], latest["version_name"], latest["version_code"]) == (True, "1.1.0", 2)
    assert latest["sha256"] == hashlib.sha256(apk.read_bytes()).hexdigest()

    download = phone.get("/api/phone-app/download")
    assert download.status_code == 200
    assert download.content == apk.read_bytes()
    assert "myfinance-1.1.0.apk" in download.headers["content-disposition"]


def test_only_the_myfinance_app(phone, tmp_path, monkeypatch):
    monkeypatch.setattr(phone.module, "apk_info",
                        lambda p: {"package": "com.whatsapp", "version_code": 9, "version_name": "9"})
    response = upload(phone, make_apk(tmp_path / "other.apk"))
    assert response.status_code == 400
    assert "not the MyFinance phone app" in response.json()["detail"]


def test_never_an_older_version(phone, tmp_path, monkeypatch):
    upload(phone, make_apk(tmp_path / "a.apk"))                          # 1.1.0 (2)
    monkeypatch.setattr(phone.module, "apk_info",
                        lambda p: {"package": "com.methou.myfinance", "version_code": 1, "version_name": "1.0.0"})
    response = upload(phone, make_apk(tmp_path / "b.apk"))
    assert response.status_code == 400
    assert "older" in response.json()["detail"]
    assert phone.get("/api/phone-app/latest").json()["version_name"] == "1.1.0"


def test_a_bad_file_leaves_the_offered_one(phone, tmp_path):
    upload(phone, make_apk(tmp_path / "a.apk"))
    bad = tmp_path / "bad.apk"
    bad.write_bytes(b"nope")
    assert upload(phone, bad).status_code == 400
    assert phone.get("/api/phone-app/latest").json()["version_name"] == "1.1.0"
    leftovers = [f for f in os.listdir(tmp_path / "phone-app") if f.endswith(".apk")]
    assert leftovers == ["myfinance.apk"]


def test_only_an_administrator_uploads(phone, tmp_path):
    phone.app_.dependency_overrides[phone.dep] = lambda: phone.User(username="marie")
    assert upload(phone, make_apk(tmp_path / "a.apk")).status_code == 403
    assert phone.get("/api/phone-app/latest").status_code == 200
