"""
Input validation.

validators.py holds the password-strength rules used at sign-up and password change.
(The amount, date, e-mail and required-field validators were removed in the 2026-12
clean-up: nothing called them.)

Run:
  cd app && PYTHONPATH=$PWD ../.venv-dev/bin/python -m pytest tests/test_validators.py -v
"""
import os
import sys

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from validators import validate_password_strength


# ── passwords ────────────────────────────────────────────────────────────────

def test_a_strong_password_is_accepted():
    ok, errors = validate_password_strength("StrongPass123")
    assert ok and errors == []


@pytest.mark.parametrize("password, missing", [
    ("Sh0rt", "at least 8"),
    ("alllowercase1", "uppercase"),
    ("ALLUPPERCASE1", "lowercase"),
    ("NoDigitsHere", "digit"),
])
def test_weak_passwords_say_what_is_missing(password, missing):
    ok, errors = validate_password_strength(password)
    assert not ok
    assert any(missing in e for e in errors), errors


def test_an_empty_password_is_rejected():
    ok, errors = validate_password_strength("")
    assert not ok and errors == ["Password is required"]


def test_every_failing_rule_is_reported_not_just_the_first():
    """A user fixing one rule at a time is a bad experience."""
    ok, errors = validate_password_strength("abc")
    assert not ok
    assert len(errors) >= 3


def test_the_special_character_rule_is_opt_in():
    assert validate_password_strength("StrongPass123")[0] is True
    ok, errors = validate_password_strength("StrongPass123", require_special=True)
    assert not ok and any("special" in e for e in errors)


def test_minimum_length_is_inclusive():
    """Exactly min_length must pass — this is where off-by-one hides."""
    assert validate_password_strength("Abcdefg1", min_length=8)[0] is True
    assert validate_password_strength("Abcdef1", min_length=8)[0] is False
