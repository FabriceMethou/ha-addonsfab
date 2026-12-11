"""
2.71.0: a statement's transfer line names the app account on its other side,
from the IBAN the bank writes in it (Trade Republic: "Outgoing transfer for
NAME (DE…5452)") and the endings typed on the accounts (2.69.0).

- A German IBAN ends with the account number; a French one ends with the
  2-digit RIB key, which is left out before comparing.
- Only when exactly one account has the ending, and never the account being
  checked itself.
- The upload gives `other_account_id` and `other_account_name` on the line.

Run:
  cd app && JWT_SECRET_KEY=test PYTHONPATH=$PWD \
    $VENV/bin/python -m pytest tests/test_release_2_71_0.py -v
"""
from tests import test_release_2_46_0 as tr
from tests.test_release_2_11_1 import add_account

REVOLUT = 'DE72100101234567125452'      # ends with the account number
CAISSE = 'FR7612345678900001234961820'  # account number …9618, RIB key 20


def ending(api, account, number):
    assert api.put(f"/api/accounts/{account}", json={"number_ending": number}).status_code == 200


def line(text, kind='transfer_out'):
    return {'kind': kind, 'description': text}


def _transfer_account(tx):
    from api.reconciliation import _transfer_account as other  # the module conftest points at the test database
    return other(tx)


def test_german_and_french_ibans_find_their_account(api):
    revolut = add_account(api.db, name="Revolut EUR")
    caisse = add_account(api.db, name="Compte courant")
    ending(api, revolut, "5452")
    ending(api, caisse, "9618")
    assert _transfer_account(line(f"Outgoing transfer for Me ({REVOLUT})")) == revolut
    assert _transfer_account(line(f"Incoming transfer from MR ME ({CAISSE})", 'transfer_in')) == caisse


def test_nothing_is_guessed_without_one_clear_account(api):
    first = add_account(api.db, name="One")
    second = add_account(api.db, name="Two")
    # Nobody's ending, a direct debit, no IBAN at all.
    assert _transfer_account(line(f"Outgoing transfer for Someone ({REVOLUT})")) is None
    ending(api, first, "5452")
    assert _transfer_account(line(f"Sepa Direct Debit transfer to Me ({REVOLUT})", 'direct_debit')) is None
    assert _transfer_account(line("Outgoing transfer for Me (DE00123)")) is None
    # Two accounts with the same ending (a card on the other): no guess.
    assert api.put(f"/api/accounts/{second}", json={"card_endings": ["5452"]}).status_code == 400


def test_the_upload_names_the_other_account(api, monkeypatch):
    checked = tr.add_cash(api.db)
    revolut = add_account(api.db, name="Revolut EUR")
    ending(api, revolut, "5452")
    real = tr.row
    monkeypatch.setattr(tr, 'row', lambda top, dates, typ, description, *rest, **kw: real(
        top, dates, typ, description.replace('DE00123', REVOLUT), *rest, **kw))
    response = tr.upload(api, checked, tr.statement())
    assert response.status_code == 200, response.text
    lines = response.json()['csv_transactions']
    transfers = [t for t in lines if t.get('kind') in ('transfer_out', 'transfer_in')]
    assert len(transfers) == 2
    assert all(t['other_account_id'] == revolut and t['other_account_name'] == "Revolut EUR"
               for t in transfers)
    assert not any('other_account_id' in t for t in lines if t not in transfers)
    # The account being checked is never its own other side.
    ending(api, revolut, "")
    ending(api, checked, "5452")
    lines = tr.upload(api, checked, tr.statement()).json()['csv_transactions']
    assert not any('other_account_id' in t for t in lines)
