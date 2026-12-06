"""
2.49.0: Revolut's statement, every currency at once.

Revolut gives one CSV for all its products and currencies, and treats each
currency of the current account as its own account. Run on a real year (EUR,
NOK, DKK and a savings pot since closed), the EUR account showed 17 lines
missing and 2 extra where 8 were real. Pinned here, through the real routes:
- statement_readers.read_revolut makes one section per product and currency,
  counts the fee into the amount, takes the period from the file name, and
  marks the current account's transfers to and from a savings pot;
- a fee entered as its own line matches; the pot's transfers, together, match
  the one line of the interest they come to; a pot transfer gives way to
  another line of the same amount;
- "cancels out" only pairs money sent to and sent back by the same person;
- the lines compared are those of the account's currency; every currency is
  in the all-accounts check, recognised by bank and currency.
"""
import pytest

from statement_readers import read_revolut
from tests.test_release_2_46_0 import add_cash, expense, match, upload

NAME = 'account-statement_2026-01-01_2026-12-06_en-us_abc123.csv'
HEAD = 'Type,Product,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance\n'


def revolut_csv():
    rows = [
        # EUR: a card payment with a fee, a pot round trip, a top-up the same
        # day and amount as the pot paying back, rent.
        'Card Payment,Current,2026-03-01 10:00:00,2026-03-02 09:00:00,Juice Bar,-11.95,0.18,EUR,COMPLETED,987.87',
        'Transfer,Current,2026-03-23 10:00:00,2026-03-23 10:00:00,To Instant Access Savings,-500,0,EUR,COMPLETED,487.87',
        'Transfer,Deposit,2026-03-23 10:00:00,2026-03-23 10:00:00,To Instant Access Savings,500,0,EUR,COMPLETED,500',
        'Interest,Deposit,2026-03-24 05:00:00,2026-03-24 05:00:00,Net interest paid,0.04,0.01,EUR,COMPLETED,500.03',
        'Transfer,Deposit,2026-03-31 15:00:00,2026-03-31 15:00:00,From Instant Access Savings,-500.03,0,EUR,COMPLETED,0',
        'Transfer,Current,2026-03-31 15:00:00,2026-03-31 15:00:00,From Instant Access Savings,500.03,0,EUR,COMPLETED,987.90',
        'Deposit,Current,2026-03-31 15:05:00,2026-03-31 15:05:01,Payment from JOHN DOE,500.03,0,EUR,COMPLETED,1487.93',
        'Transfer,Current,2026-04-01 10:00:00,2026-04-01 10:00:00,To Landlord GmbH,-500.03,0,EUR,COMPLETED,987.90',
        'Card Payment,Current,2026-04-02 10:00:00,2026-04-02 10:00:00,Airbnb,-300,0,EUR,REVERTED,987.90',
        # DKK: a transfer whose fee was entered as its own line.
        'Exchange,Current,2026-05-04 07:00:00,2026-05-04 07:00:00,Exchanged to DKK,3004.48,0,DKK,COMPLETED,3004.48',
        'Transfer,Current,2026-05-05 07:00:00,2026-05-05 07:00:00,International transfer to Jane Doe,-3000,4.48,DKK,COMPLETED,0',
        # NOK
        'Card Payment,Current,2026-06-01 07:00:00,2026-06-02 07:00:00,Kiosk,-50,0,NOK,COMPLETED,950',
    ]
    return HEAD + '\n'.join(rows) + '\n'


def test_each_currency_and_the_pot_is_its_own_account():
    statement = read_revolut(revolut_csv(), NAME)

    assert statement['bank'] == 'Revolut'
    assert (statement['period_start'], statement['period_end']) == ('2026-01-01', '2026-12-06')
    assert [s['number'] for s in statement['sections']] == [
        'revolut-current-EUR', 'revolut-current-DKK', 'revolut-current-NOK', 'revolut-deposit-EUR']
    # The pot, closed, is no account to compare.
    assert [(a['label'], a['balance'], a['date']) for a in statement['accounts']] == [
        ('Revolut EUR', 987.9, '2026-12-06'), ('Revolut DKK', 0.0, '2026-12-06'),
        ('Revolut NOK', 950.0, '2026-12-06')]


def test_the_fee_is_counted_in_and_a_reverted_line_left_out():
    eur = read_revolut(revolut_csv(), NAME)['sections'][0]['lines']

    juice = eur[0]
    assert (juice['date'], juice['amount'], juice['amount_before_fee'], juice['fee']) == (
        '2026-03-02', -12.13, -11.95, 0.18)
    assert 'Airbnb' not in [l['description'] for l in eur]
    assert [l['suggested_recipient'] for l in eur[-2:]] == ['JOHN DOE', 'Landlord GmbH']


def test_the_pots_transfers_are_marked_not_the_top_up_of_the_same_amount():
    eur = read_revolut(revolut_csv(), NAME)['sections'][0]['lines']

    assert [(l['description'], l['kind']) for l in eur if abs(l['amount']) == 500.03 or l['amount'] == -500] == [
        ('To Instant Access Savings', 'savings_pot'), ('From Instant Access Savings', 'savings_pot'),
        ('Payment from JOHN DOE', 'top_up'), ('To Landlord GmbH', 'transfer')]


# ── matching ─────────────────────────────────────────────────────────────────

def row(row_id, amount, date, payee='Shop'):
    return {'id': row_id, 'amount': amount, 'transaction_date': date, 'destinataire': payee}


def test_a_fee_entered_as_its_own_line_matches():
    dkk = read_revolut(revolut_csv(), NAME)['sections'][1]['lines']

    result = match(dkk, [row(1, 3004.48, '2026-05-04'), row(2, -3000.0, '2026-05-05'),
                         row(3, -4.48, '2026-05-05', 'Revolut')])

    assert result['missing_from_system'] == [] and result['not_in_csv'] == []
    assert {(m['system_id'], m.get('fee_apart')) for m in result['matched']} == {
        (1, None), (2, 4.48), (3, 4.48)}


def test_the_pots_transfers_together_match_its_interest_and_give_way_to_a_top_up():
    eur = read_revolut(revolut_csv(), NAME)['sections'][0]['lines']
    app = [row(1, -12.13, '2026-03-01', 'Juice Bar'), row(2, 500.03, '2026-03-31', 'Main Checking'),
           row(3, -500.03, '2026-04-01', 'Landlord'), row(4, 0.03, '2026-03-31', 'Revolut')]

    result = match(eur, app)

    assert result['missing_from_system'] == [] and result['not_in_csv'] == []
    pot = {(eur[m['csv_index']]['description'], m['system_id']) for m in result['matched']
           if m.get('savings_pot') is not None}
    assert pot == {('To Instant Access Savings', 4), ('From Instant Access Savings', 4)}


def test_without_the_interest_line_the_pot_says_what_its_lines_come_to(api):
    eur = read_revolut(revolut_csv(), NAME)['sections'][0]['lines']
    from api.reconciliation import explain_unmatched

    result = match(eur, [])
    hints = explain_unmatched(eur, [], result)['bank']

    pot = [h for h in hints.values() if h['kind'] == 'savings_pot']
    assert len(pot) == 2 and pot[0]['net'] == 0.03


def bank(amount, date, name):
    return {'date': date, 'amount': amount, 'description': name, 'suggested_recipient': name}


@pytest.mark.parametrize('lines,cancels', [
    # Rent paid with the money just received: two real movements.
    ([bank(1220.0, '2026-12-03', 'JOHN DOE'), bank(-1220.0, '2026-12-03', 'Landlord GmbH')], False),
    # Sent to Jane, sent back by Jane: nothing happened.
    ([bank(-50.0, '2026-12-03', 'Jane Doe'), bank(50.0, '2026-12-04', 'Jane Doe')], True),
])
def test_only_money_sent_back_by_the_same_person_cancels_out(lines, cancels):
    from api.reconciliation import explain_unmatched

    hints = explain_unmatched(lines, [], match(lines, []))['bank']

    assert (hints.get(0, {}).get('kind') == 'cancels_out') is cancels


# ── the whole page ───────────────────────────────────────────────────────────

@pytest.fixture
def accounts(api):
    """Revolut EUR and DKK, and the NOK one kept as cash for someone else."""
    db = api.db
    with db.db_connection(commit=True) as conn:
        for code, rate in (('DKK', 0.134), ('NOK', 0.085)):
            conn.execute('INSERT OR IGNORE INTO currencies (code, name, exchange_rate_to_eur) '
                         'VALUES (?, ?, ?)', (code, code, rate))
    revolut = db.add_bank('Revolut')
    owners = db.get_owners()
    made = {}
    for currency, kind in (('EUR', 'checking'), ('DKK', 'checking'), ('NOK', 'cash')):
        made[currency] = db.add_account({
            'bank_id': revolut, 'name': 'Personal', 'owner_id': owners[-1]['id'],
            'balance': 1000.0 if currency == 'EUR' else (0.0 if currency == 'DKK' else 1000.0),
            'opening_balance': 1000.0 if currency != 'DKK' else 0.0, 'currency': currency,
            'account_type': kind, 'opening_date': '2025-12-31', 'create_initial_validation': False})
    made['other'] = add_cash(db, 'Elsewhere')
    expense(db, made['EUR'], -12.13, '2026-03-01', 'Juice Bar')
    expense(db, made['NOK'], -50.0, '2026-06-01', 'Kiosk')
    for account in made.values():
        db.recalculate_account_balance(account)
    return made


def test_each_currency_is_compared_with_its_own_lines(api, accounts):
    nok = upload(api, accounts['NOK'], revolut_csv().encode(), name=NAME).json()
    eur = upload(api, accounts['EUR'], revolut_csv().encode(), name=NAME).json()

    assert [t['amount'] for t in nok['csv_transactions']] == [-50.0]
    assert nok['summary']['matched'] == 1 and nok['balance_check']['agrees'] is True
    assert eur['statement']['account_number'] == 'revolut-current-EUR'
    assert eur['csv_transactions'][0]['amount'] == -12.13
    assert eur['summary']['matched'] == 1


def test_every_currency_is_in_the_accounts_check(api, accounts):
    result = upload(api, accounts['EUR'], revolut_csv().encode(), name=NAME).json()

    assert [(a['label'], a['app_account_id'], a['how']) for a in result['accounts_check']] == [
        ('Revolut EUR', accounts['EUR'], 'compared'),
        ('Revolut DKK', accounts['DKK'], 'guessed'),
        ('Revolut NOK', accounts['NOK'], 'guessed')]
    assert api.post('/api/reconciliation/statement-accounts', json={
        'number': 'revolut-current-NOK', 'account_id': accounts['other']}).status_code == 200


def test_revolut_needs_no_column_layout_and_its_dates_come_from_the_name(api, accounts):
    inspect = api.post('/api/reconciliation/inspect',
                       files={'file': (NAME, revolut_csv().encode(), 'text/csv')}).json()
    preview = api.post('/api/reconciliation/preview', params={'account_id': accounts['DKK']},
                       files={'file': (NAME, revolut_csv().encode(), 'text/csv')}).json()

    assert inspect['builtin'] == 'Revolut'
    assert (preview['bank'], preview['first_day'], preview['last_day'], preview['lines']) == (
        'Revolut', '2026-01-01', '2026-12-06', 2)
