"""
2.32.0: the new look, beside the classic one.

Each person chooses their own look in Settings › Appearance: Classic (the
default, unchanged) or New, and for the new look a theme: same as the device,
light or dark. It is saved with their account, so it follows them on every
device. A phone key cannot change it.

Run:
  cd app && JWT_SECRET_KEY=test PYTHONPATH=$PWD \
    $VENV/bin/python -m pytest tests/test_release_2_32_0.py -v
"""
from tests.test_sign_in_security import app, bearer, phone_key, tokens  # noqa: F401


def test_everyone_starts_on_the_classic_look(app):  # noqa: F811
    session = tokens(app)
    response = app.get("/api/auth/appearance", headers=bearer(session["access_token"]))
    assert response.status_code == 200
    assert response.json() == {"look": "classic", "theme": "device"}


def test_each_person_keeps_their_own_look(app):  # noqa: F811
    alice = tokens(app, user="alice")["access_token"]
    bob = tokens(app, user="bob")["access_token"]
    saved = app.put("/api/auth/appearance", json={"look": "new", "theme": "dark"}, headers=bearer(alice))
    assert saved.status_code == 200 and saved.json() == {"look": "new", "theme": "dark"}

    assert app.get("/api/auth/appearance", headers=bearer(alice)).json() == {"look": "new", "theme": "dark"}
    assert app.get("/api/auth/appearance", headers=bearer(bob)).json() == {"look": "classic", "theme": "device"}

    back = app.put("/api/auth/appearance", json={"look": "classic", "theme": "dark"}, headers=bearer(alice))
    assert back.json()["look"] == "classic"


def test_only_known_looks_and_themes(app):  # noqa: F811
    alice = tokens(app)["access_token"]
    assert app.put("/api/auth/appearance", json={"look": "neon", "theme": "dark"},
                   headers=bearer(alice)).status_code == 400
    assert app.put("/api/auth/appearance", json={"look": "new", "theme": "sepia"},
                   headers=bearer(alice)).status_code == 400


def test_a_phone_key_reads_the_look_but_cannot_change_it(app):  # noqa: F811
    _, created = phone_key(app)
    key = created["key"]
    assert app.get("/api/auth/appearance", headers=bearer(key)).status_code == 200
    assert app.put("/api/auth/appearance", json={"look": "new", "theme": "light"},
                   headers=bearer(key)).status_code == 403
