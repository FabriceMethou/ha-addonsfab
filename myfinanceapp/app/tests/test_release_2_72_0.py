"""
2.72.0: a bank line missing from the account being checked, but in the app
on another account, says where (hint `other_account`, with the line): the
same amount, in the same currency, within DATE_TOLERANCE_DAYS, never a
transfer or a trade. The real case: a flight paid from Main Checking but
entered on Main Checking K, which Link could not find.

The other half of the release (Link from "In the app, not on the
statement") is in the page only.

Run:
  cd app && JWT_SECRET_KEY=test PYTHONPATH=$PWD \
    $VENV/bin/python -m pytest tests/test_release_2_72_0.py -v
"""
from tests.test_release_2_46_0 import add_cash, expense, statement, upload
from tests.test_transfer_sides import add_account, transfer_type


def dividend_hint(api, cash):
    """The hint on the statement's dividend (+1.20 on 6 Jan), not in the app."""
    body = upload(api, cash, statement()).json()
    idx = next(i for i, t in enumerate(body['csv_transactions']) if t['amount'] == 1.2)
    assert idx in body['missing_from_system']
    return body['hints']['bank'].get(str(idx))


def test_a_line_on_another_account_is_named(api):
    cash = add_cash(api.db)
    other = add_cash(api.db, name='Main Checking K')
    row = expense(api.db, other, 1.2, '2026-01-04', 'Broker')
    hint = dividend_hint(api, cash)
    assert hint['kind'] == 'other_account' and hint['system_id'] == row
    assert hint['account_name'] == 'Main Checking K'
    assert hint['transaction']['id'] == row and hint['transaction']['destinataire'] == 'Broker'


def test_no_hint_for_another_amount_currency_date_or_a_transfer(api):
    cash = add_cash(api.db)
    other = add_cash(api.db, name='Other')
    expense(api.db, other, 1.25, '2026-01-06', 'Broker')        # another amount
    expense(api.db, other, 1.2, '2025-12-20', 'Broker')         # too far
    sek = add_account(api.db, 'Swedish', 100.0, 'SEK')
    expense(api.db, sek, 1.2, '2026-01-06', 'Broker')           # another currency
    savings = add_account(api.db, 'Savings', 0.0)
    type_id, subtype_id = transfer_type(api.db)
    assert api.post('/api/transactions/', json={
        'account_id': other, 'date': '2026-01-06', 'amount': 1.2, 'type_id': type_id,
        'subtype_id': subtype_id, 'description': '', 'destinataire': '',
        'transfer_account_id': savings}).status_code == 200    # a transfer's receiving side
    assert dividend_hint(api, cash) is None
