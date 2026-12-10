"""
Bank statement amounts in the European format (api.reconciliation).

"1.000" with no comma is a thousand: it was read as 1.0 before 2.59.0.
"""
import pytest

from api.reconciliation import parse_european_amount


@pytest.mark.parametrize("text, value", [
    ("1.000", 1000.0),
    ("1.234.567", 1234567.0),
    ("-1.000 €", -1000.0),
    ("1.000,50 €", 1000.5),
    ("26,85 €", 26.85),
    ("26.85", 26.85),
    ("1.5", 1.5),
])
def test_european_amounts(text, value):
    assert parse_european_amount(text) == value
