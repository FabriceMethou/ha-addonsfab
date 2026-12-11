"""
2.73.0: a statement's dividend (or its tax) names its security by ISIN only.
The holding with that ISIN, in an investment account paid from the account
being checked, gives the line its `security`, `holding_id` and
`investment_account_id`; a dividend also gets `shares_held` on its day, so
"Add" opens the investment form's dividend. An ISIN held elsewhere is left
as it is.

Run:
  cd app && JWT_SECRET_KEY=test PYTHONPATH=$PWD \
    $VENV/bin/python -m pytest tests/test_release_2_73_0.py -v
"""
from tests.test_release_2_11_1 import add_broker
from tests.test_release_2_46_0 import add_cash, statement, upload

ISIN = 'FR0000000002'  # the statement's dividend: +1.20 on 6 Jan 2026


def holding(api, broker, isin=ISIN, name='Dividend Co'):
    security = api.post('/api/investments/securities', json={
        'symbol': 'DIV', 'name': name, 'investment_type': 'stock', 'currency': 'EUR'}).json()['security_id']
    with api.db.db_connection(commit=True) as conn:
        conn.execute("UPDATE securities SET isin = ? WHERE id = ?", (isin, security))
    return api.post('/api/investments/holdings', json={
        'security_id': security, 'account_id': broker, 'quantity': 0,
        'purchase_price': 0, 'purchase_date': '2026-01-01'}).json()['holding_id']


def buy(api, held, shares, day):
    assert api.post('/api/investments/transactions', json={
        'holding_id': held, 'transaction_type': 'buy', 'quantity': shares, 'price': 10.0,
        'transaction_date': day, 'fees': 0, 'tax': 0}).status_code == 200


def dividend_line(api, cash):
    lines = upload(api, cash, statement()).json()['csv_transactions']
    return next(t for t in lines if t.get('kind') == 'dividend')


def test_a_dividend_is_found_by_its_isin(api):
    cash = add_cash(api.db)
    broker = add_broker(api.db, cash)
    held = holding(api, broker)
    buy(api, held, 10, '2026-01-02')
    buy(api, held, 5, '2026-01-10')  # after the dividend: not counted
    line = dividend_line(api, cash)
    assert line['security'] == 'Dividend Co'
    assert line['holding_id'] == held and line['investment_account_id'] == broker
    assert line['shares_held'] == 10


def test_an_isin_held_elsewhere_or_unknown_is_left_alone(api):
    cash = add_cash(api.db)
    add_broker(api.db, cash)
    elsewhere = add_broker(api.db)  # paid from no account: not this statement's
    holding(api, elsewhere)
    line = dividend_line(api, cash)
    assert not line.get('holding_id') and not line.get('security')
