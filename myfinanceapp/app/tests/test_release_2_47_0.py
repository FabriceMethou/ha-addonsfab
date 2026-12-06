"""
2.47.0: Caisse d'Épargne's PDF statement, one payment for several purchases,
every account of the statement, and the dates read from the file.

Pinned here, through the real routes:
- statement_readers reads a Caisse d'Épargne "Relevé de comptes" (invented
  here, laid out as the real one): each account's lines over several pages,
  their sign, a description over several rows, and the summary of all
  accounts; it refuses one whose lines do not reach the closing balance;
- one bank payment matches the purchases made that day in an investment
  account when they differ from it by rounding only (a life insurance's
  monthly payment spread over several funds);
- the lines compared are those of the chosen account, recognised by its name
  or remembered; the other accounts' balances are compared from the summary
  and can be marked as checked;
- /preview says what the file covers and which days will be compared.
"""
import pytest

from statement_readers import StatementError, read_statement
from tests.test_release_2_11_1 import add_broker
from tests.test_release_2_46_0 import add_cash, expense, make_pdf, match, upload

# ── an invented statement, laid out as Caisse d'Épargne's ────────────────────

CHECKING, LIVRET, LEL = '11111111111', '22222222222', '33333333333'
CUT = 'VERSEMENT PERIODIQUE - CONTRAT 0000000000000000 - PATRI'
assert len(CUT) >= 54


def summary_row(y, label, number, sign, amount):
    return [(43.0, y, label), (241.0, y, 'N°'), (252.0, y, '12135'), (276.0, y, '00300'),
            (301.0, y, number), (379.0, y, 'Solde au'), (413.0, y, '14/11/2026'),
            (526.0, y, sign), (533.0, y, amount)]


def heading(y, label, number, x=43.0):
    return [(x, y, label), (x + 87.0, y, '- N°'), (x + 107.0, y, number)]


def balance_row(y, day, sign, amount):
    return [(51.0, y, 'SOLDE'), (81.0, y, 'CREDITEUR'), (130.0, y, 'AU'), (143.0, y, day),
            (524.0, y, sign), (531.0, y, amount)]


def line(y, day, value, text, sign, amount, more=()):
    words = [(54.0, y, day), (122.0, y, value), (184.0, y, text), (517.0, y, sign),
             (528.0, y, amount)]
    for n, extra in enumerate(more, start=1):
        words.append((184.0, y + 9.0 * n, extra))
    return words


def page(words):
    """Pieces placed from the top of the page, as read: the PDF counts from
    the bottom."""
    return [(x, 841.0 - y, t) for x, y, t in words]


def ce_statement(closing='78,00'):
    page_one = page([
        (43.0, 285.0, "Votre relevé de comptes N° 7 au 14/11/2026"),
        (44.0, 314.0, "LA CAISSE D'EPARGNE VOUS INFORME"),
        (43.0, 362.0, 'SYNTHESE DE VOS COMPTES'),
        *summary_row(394.0, 'COMPTE DE DEPOT', CHECKING, '+', closing),
        *summary_row(412.0, 'LIV.A EN CPTE', LIVRET, '+', '205,00'),
        *summary_row(430.0, 'L.E.L. EN CPTE', LEL, '+', '300,00'),
        *heading(480.0, 'COMPTE DE DEPOT', CHECKING),
        *balance_row(495.0, '14/10/2026', '+', '1 000,00'),
        *line(510.0, '15/10/2026', '15/10/2026', '* COTIS FORFAIT', '-', '12,00'),
        *line(525.0, '19/10/2026', '18/10/2026', 'VIR SEPA MME JANE DOE', '+', '500,00',
              more=('HAPPY BIRTHDAY',)),
        *line(550.0, '20/10/2026', '20/10/2026', 'VIR INST JOHN DOE', '-', '1 200,00',
              more=("-Réf. donneur d'ordre : 123",)),
        *line(575.0, '05/11/2026', '05/11/2026', 'PRLV ASSUREVIE', '-', '210,00',
              more=(CUT, 'MOINE VIE PLUS', '-Réf. du mandat : M1')),
        # The page's footer, between two rows of the last line's description.
        (26.0, 597.5, 'Pour nous contacter :'),
    ])
    page_two = page([
        (184.0, 60.0, 'DETAIL DES OPERATIONS'),
        *heading(70.0, 'COMPTE DE DEPOT', CHECKING, x=184.0),
        (184.0, 85.0, 'FRAIS BANCAIRES ET COTISATIONS POUR UN TOTAL DE'), (410.0, 85.0, '-12,00'),
        *balance_row(100.0, '14/11/2026', '+', closing),
        *heading(140.0, 'LIV.A EN CPTE', LIVRET),
        *balance_row(155.0, '14/10/2026', '+', '200,00'),
        *line(170.0, '01/11/2026', '31/10/2026', 'INTERETS 2026', '+', '5,00'),
        *balance_row(185.0, '14/11/2026', '+', '205,00'),
    ])
    return make_pdf([page_one, page_two])


def test_every_line_of_each_account_is_read_with_its_sign():
    statement = read_statement(ce_statement())

    assert statement['bank'] == "Caisse d'Épargne"
    assert (statement['period_start'], statement['period_end']) == ('2026-10-15', '2026-11-14')
    checking, livret = statement['sections']
    assert (checking['number'], livret['number']) == (CHECKING, LIVRET)
    assert [(l['date'], l['amount'], l['balance']) for l in checking['lines']] == [
        ('2026-10-15', -12.0, 988.0), ('2026-10-19', 500.0, 1488.0),
        ('2026-10-20', -1200.0, 288.0), ('2026-11-05', -210.0, 78.0)]
    assert statement['lines'] == checking['lines']
    assert [(l['date'], l['amount']) for l in livret['lines']] == [('2026-11-01', 5.0)]
    assert [(a['label'], a['number'], a['balance'], a['date']) for a in statement['accounts']] == [
        ('COMPTE DE DEPOT', CHECKING, 78.0, '2026-11-14'),
        ('LIV.A EN CPTE', LIVRET, 205.0, '2026-11-14'),
        ('L.E.L. EN CPTE', LEL, 300.0, '2026-11-14')]


def test_each_line_says_what_it_is_and_who():
    lines = read_statement(ce_statement())['lines']

    assert [(l['kind'], l['suggested_recipient']) for l in lines] == [
        ('bank_fee', "Caisse d'Epargne"), ('transfer', 'JANE DOE'),
        ('transfer', 'JOHN DOE'), ('direct_debit', 'ASSUREVIE')]
    assert lines[1]['description'] == 'VIR SEPA MME JANE DOE · HAPPY BIRTHDAY'
    assert lines[1]['value_date'] == '2026-10-18'
    # A message cut by the bank is joined again; references are left out.
    assert lines[3]['description'] == (
        'PRLV ASSUREVIE · VERSEMENT PERIODIQUE - CONTRAT 0000000000000000 - PATRIMOINE VIE PLUS')


def test_a_statement_that_does_not_add_up_is_refused():
    with pytest.raises(StatementError, match='do not add up'):
        read_statement(ce_statement(closing='80,00'))


# ── one payment for several purchases ────────────────────────────────────────

def purchase(row_id, amount, day='2026-11-05', account=9):
    return {'id': row_id, 'amount': amount, 'transaction_date': day, 'destinataire': 'Fund',
            'trade_id': row_id, 'investment_account_id': account,
            'investment_account_name': 'Life insurance', 'trade_type': 'buy'}


def payment(amount=-210.0, day='2026-11-05'):
    return {'date': day, 'amount': amount, 'description': 'PRLV ASSUREVIE'}


def test_one_payment_matches_the_purchases_of_that_day_with_their_rounding():
    result = match([payment()], [purchase(1, -105.02), purchase(2, -63.01), purchase(3, -42.01)])

    assert result['missing_from_system'] == [] and result['not_in_csv'] == []
    assert {(m['system_id'], m['purchases'], m['purchases_total']) for m in result['matched']} == {
        (1, 3, -210.04), (2, 3, -210.04), (3, 3, -210.04)}


@pytest.mark.parametrize('rows', [
    # More than rounding apart.
    [purchase(1, -105.0), purchase(2, -107.0)],
    # Two days, two investment accounts: not one payment.
    [purchase(1, -105.0), purchase(2, -105.0, day='2026-11-06')],
    [purchase(1, -105.0), purchase(2, -105.0, account=10)],
])
def test_purchases_that_are_not_one_payment_stay_apart(rows):
    result = match([payment()], rows)

    assert result['missing_from_system'] == [0]


def test_a_payment_matching_one_row_exactly_is_not_split():
    result = match([payment()], [purchase(1, -210.0), purchase(2, -50.0), purchase(3, -160.04)])

    assert [(m['system_id'], m.get('purchases')) for m in result['matched']] == [(1, None)]


# ── the whole page ───────────────────────────────────────────────────────────

def add_account(db, name, kind='savings', balance=0.0):
    return db.add_account({
        'name': name, 'owner_id': db.get_owners()[0]['id'], 'balance': balance,
        'opening_balance': balance, 'currency': 'EUR', 'account_type': kind,
        'opening_date': '2025-12-31', 'create_initial_validation': False})


@pytest.fixture
def bank(api):
    """The app's side: the checking account with its lines and the life
    insurance's three purchases paid from it, the Livret A and the LEL."""
    db = api.db
    checking = add_cash(db, 'Compte individuel')
    with db.db_connection(commit=True) as conn:
        conn.execute('UPDATE accounts SET opening_date = ? WHERE id = ?', ('2026-10-14', checking))
    expense(db, checking, -12.0, '2026-10-15', "Caisse d'Epargne")
    expense(db, checking, 500.0, '2026-10-18', 'Jane')
    expense(db, checking, -1200.0, '2026-10-20', 'John')
    insurance = add_broker(db, checking)
    for symbol, quantity, price in (('FA', 2.0, 52.5), ('FB', 1.0, 63.01), ('FC', 1.0, 41.99)):
        security = api.post('/api/investments/securities', json={
            'symbol': symbol, 'name': f'Fund {symbol}', 'investment_type': 'etf',
            'currency': 'EUR'}).json()['security_id']
        holding = api.post('/api/investments/holdings', json={
            'security_id': security, 'account_id': insurance, 'quantity': 0,
            'purchase_price': 0, 'purchase_date': '2026-01-01'}).json()['holding_id']
        assert api.post('/api/investments/transactions', json={
            'holding_id': holding, 'transaction_type': 'buy', 'quantity': quantity,
            'price': price, 'transaction_date': '2026-11-05', 'fees': 0,
            'tax': 0}).status_code == 200
    livret = add_account(db, 'Livret A', balance=200.0)
    expense(db, livret, 5.0, '2026-11-01', "Caisse d'Epargne")
    lel = add_account(db, 'LEL', balance=290.0)
    for account in (checking, livret, lel):
        db.recalculate_account_balance(account)
    return {'checking': checking, 'livret': livret, 'lel': lel, 'insurance': insurance}


def test_the_checking_account_matches_and_its_payment_finds_the_purchases(api, bank):
    result = upload(api, bank['checking'], ce_statement(), name='RELEVES.pdf').json()

    assert result['summary']['missing'] == 0 and result['summary']['extra'] == 0
    assert result['statement']['account_number'] == CHECKING
    note = {(d['purchases'], d['purchases_total']) for d in result['match_details'] if d['purchases']}
    assert note == {(3, -210.0)}
    assert result['balance_check']['agrees'] is True


def test_every_account_of_the_summary_is_compared_with_the_app(api, bank):
    result = upload(api, bank['checking'], ce_statement(), name='RELEVES.pdf').json()

    assert [(a['label'], a['app_account_id'], a['how'], a['app_balance'], a['agrees'])
            for a in result['accounts_check']] == [
        ('COMPTE DE DEPOT', bank['checking'], 'compared', 78.0, True),
        ('LIV.A EN CPTE', bank['livret'], 'guessed', 205.0, True),
        ('L.E.L. EN CPTE', bank['lel'], 'guessed', 290.0, False)]
    assert result['accounts_check'][2]['difference'] == -10.0


def test_each_account_is_compared_with_its_own_lines(api, bank):
    livret = upload(api, bank['livret'], ce_statement(), name='RELEVES.pdf').json()
    # The LEL did not move: no lines, never the checking account's.
    lel = upload(api, bank['lel'], ce_statement(), name='RELEVES.pdf').json()

    assert [t['amount'] for t in livret['csv_transactions']] == [5.0]
    assert livret['summary']['matched'] == 1
    assert lel['csv_transactions'] == [] and lel['statement']['account_number'] == LEL


def test_the_choice_of_app_account_is_remembered(api, bank):
    other = add_account(api.db, 'Epargne logement Fab')
    saved = api.post('/api/reconciliation/statement-accounts',
                     json={'number': LEL, 'account_id': other})
    assert saved.status_code == 200

    entries = upload(api, bank['checking'], ce_statement(), name='RELEVES.pdf').json()['accounts_check']

    assert (entries[2]['app_account_id'], entries[2]['how']) == (other, 'saved')
    assert api.post('/api/reconciliation/statement-accounts',
                    json={'number': 'not a number', 'account_id': other}).status_code == 400


def test_a_name_that_fits_two_accounts_is_not_guessed(api, bank):
    add_account(api.db, 'Livret A Jane')

    entries = upload(api, bank['checking'], ce_statement(), name='RELEVES.pdf').json()['accounts_check']

    assert entries[1]['app_account_id'] is None


def test_an_account_that_agrees_in_the_summary_can_be_marked_as_checked(api, bank):
    stamp = api.post('/api/reconciliation/complete', json={
        'account_id': bank['livret'], 'validation_date': '2026-11-14',
        'actual_balance': 205.0, 'from_summary': True})

    assert stamp.status_code == 200 and stamp.json()['is_match'] is True
    assert api.get(f"/api/reconciliation/last-check/{bank['livret']}").json()['date'] == '2026-11-14'
    entries = upload(api, bank['checking'], ce_statement(), name='RELEVES.pdf').json()['accounts_check']
    assert entries[1]['checked_on'] == '2026-11-14'


# ── the dates, read from the file ────────────────────────────────────────────

def preview(api, account, content, name='RELEVES.pdf'):
    return api.post('/api/reconciliation/preview', params={'account_id': account},
                    files={'file': (name, content, 'application/pdf')})


def test_the_file_says_which_days_will_be_compared(api, bank):
    first = preview(api, bank['checking'], ce_statement()).json()
    assert first == {'bank': "Caisse d'Épargne", 'first_day': '2026-10-15',
                     'last_day': '2026-11-14', 'lines': 4, 'start': '2026-10-15',
                     'end': '2026-11-14', 'last_check': None, 'other_accounts': 3}

    api.post('/api/reconciliation/complete', json={
        'account_id': bank['checking'], 'validation_date': '2026-10-31',
        'actual_balance': 288.0})
    later = preview(api, bank['checking'], ce_statement()).json()
    assert (later['start'], later['last_check']) == ('2026-11-01', '2026-10-31')


def test_a_csv_is_previewed_from_its_first_and_last_line(api, bank):
    csv = ('date,type,description,amount,balance\n'
           '2026-10-20,Transfer,John,"-1200,00 €","288,00 €"\n'
           '2026-10-15,Fee,Fee,"-12,00 €","988,00 €"\n').encode()

    result = preview(api, bank['checking'], csv, name='bank.csv')

    assert result.status_code == 200, result.text
    assert (result.json()['first_day'], result.json()['last_day']) == ('2026-10-15', '2026-10-20')
