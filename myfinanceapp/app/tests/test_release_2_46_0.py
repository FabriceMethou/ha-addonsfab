"""
2.46.0: Trade Republic's PDF statement, and a comparison that can be trusted.

Run on a real year of Trade Republic (882 lines), the Import bank statement
page reported 101 lines "not on the statement" where there were 5: every
transfer into the account was counted twice (its receiving row, and again as
a "virtual" one), amounts were compared without their sign (a payment paired
with a refund, a savings-plan buy with a cash reward), and card payments,
booked by the bank up to five days after the day entered, fell outside the two
days allowed.

Pinned here, through the real routes:
- statement_readers reads a Trade Republic "Relevé de compte" PDF (invented
  here, laid out as the real one) and refuses one that does not add up;
- matching is signed, closest date first, within five days; one app line can
  stand for two or three bank lines of the same shop; transfers count once;
- leftovers say why: lines that cancel each other out, a line entered twice,
  an amount that differs;
- the balance is compared on the statement's last day, with the last day it
  agreed; the shares bought on the statement against the app's trades;
- the stamp ("Complete") records the app's balance on its own day, and the
  next import starts the day after the last stamp that agreed.
"""
import io

import pytest

from statement_readers import StatementError, read_statement
from tests.test_release_2_11_1 import add_broker
from tests.test_transfer_sides import transfer_type

# ── an invented statement, laid out as Trade Republic's ──────────────────────

COLUMNS = {'DATE': 74.44, 'TYPE': 101.36, 'DESCRIPTION': 145.8,
           'ENTRÉE': 402.08, 'SORTIE': 441.64, 'SOLDE': 502.05}
BALANCE_X = 481.24
E = '\xa0€'


def _escape(text):
    raw = text.encode('cp1252')
    return raw.replace(b'\\', b'\\\\').replace(b'(', b'\\(').replace(b')', b'\\)')


def make_pdf(pages):
    """A PDF whose pages hold the given (x, y, text) pieces, y from the bottom."""
    objects = [b'<< /Type /Catalog /Pages 2 0 R >>', None,
               b'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica '
               b'/Encoding /WinAnsiEncoding >>']
    kids = []
    for words in pages:
        stream = b''.join(
            b'BT /F1 8 Tf 1 0 0 1 %.2f %.2f Tm (' % (x, y) + _escape(t) + b') Tj ET\n'
            for x, y, t in words)
        objects.append(b'<< /Length %d >>\nstream\n' % len(stream) + stream + b'\nendstream')
        content = len(objects)
        objects.append(b'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.88] '
                       b'/Resources << /Font << /F1 3 0 R >> >> /Contents %d 0 R >>' % content)
        kids.append(len(objects))
    objects[1] = (b'<< /Type /Pages /Count %d /Kids [' % len(kids)
                  + b' '.join(b'%d 0 R' % k for k in kids) + b'] >>')
    out = io.BytesIO()
    out.write(b'%PDF-1.7\n')
    offsets = []
    for number, body in enumerate(objects, start=1):
        offsets.append(out.tell())
        out.write(b'%d 0 obj\n' % number + body + b'\nendobj\n')
    xref = out.tell()
    out.write(b'xref\n0 %d\n0000000000 65535 f \n' % (len(objects) + 1))
    for offset in offsets:
        out.write(b'%010d 00000 n \n' % offset)
    out.write(b'trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n'
              % (len(objects) + 1, xref))
    return out.getvalue()


def header(page_one=False):
    words = [(73.7, 732.7, 'TRADE REPUBLIC BANK GMBH, BRANCH FRANCE')]
    if page_one:
        words += [(387.0, 697.0, 'DATE'), (425.6, 696.8, '01 janv. 2026 - 07 janv. 2026'),
                  (73.7, 629.9, 'SYNTHÈSE DU RELEVÉ DE COMPTE'),
                  (74.4, 580.1, 'Compte courant'), (161.4, 580.1, '1000,00' + E),
                  (271.5, 580.1, '216,20' + E), (349.4, 580.1, '323,50' + E),
                  (482.7, 580.1, '892,70' + E)]
    words += [(COLUMNS['ENTRÉE'], 494.8, 'ENTRÉE'), (COLUMNS['SORTIE'], 494.8, 'SORTIE'),
              (COLUMNS['DATE'], 491.9, 'DATE'), (COLUMNS['TYPE'], 491.9, 'TYPE'),
              (COLUMNS['DESCRIPTION'], 491.9, 'DESCRIPTION'), (COLUMNS['SOLDE'], 491.9, 'SOLDE'),
              (COLUMNS['ENTRÉE'], 488.9, "D'ARGENT"), (COLUMNS['SORTIE'], 488.9, "D'ARGENT")]
    return words


def footer():
    return [(74.0, 80.0, 'Trade Republic Bank GmbH, Branch France'),
            (220.0, 80.0, 'www.traderepublic.fr'),
            (74.0, 40.0, 'Généré le 2026-01-08 09:27:48 Europe/Paris (UTC+01:00)')]


def row(top, date_cells, typ, description, money, balance, money_in, more=()):
    """A table line: the date over three lines (or two), the rest on the middle one."""
    words = []
    for i, cell in enumerate(date_cells):
        words.append((COLUMNS['DATE'], top - 7.5 * i, cell))
    middle = top - 7.5
    if isinstance(typ, tuple):
        words += [(COLUMNS['TYPE'], middle + 3.8, typ[0]), (COLUMNS['TYPE'], middle - 3.8, typ[1])]
    else:
        words.append((COLUMNS['TYPE'], middle, typ))
    words.append((COLUMNS['DESCRIPTION'], middle, description))
    words += [(COLUMNS['DESCRIPTION'], middle - 7.6, extra) for extra in more]
    words.append((COLUMNS['ENTRÉE'] if money_in else COLUMNS['SORTIE'], middle, money + E))
    words.append((BALANCE_X, middle, balance + E))
    return words


def statement(bakery_balance='960,50'):
    page1 = header(page_one=True) + footer()
    page1 += row(472.6, ['01', 'janv.', '2026'], 'Bonus', 'Cash reward allocation',
                 '15,00', '1015,00', True)
    page1 += row(433.4, ['02', 'janv.', '2026'], ('Exécution', "d'ordre"),
                 'Savings plan execution IE0000000001 World Fund,', '50,00', '965,00', False,
                 more=['quantity: 0.5'])
    page1 += row(394.2, ['03', 'janv.', '2026'], 'Avoir', 'BAKERY Mainnull',
                 '4,50', bakery_balance, False)
    page1 += row(355.0, ['04', 'janv.', '2026'], 'Avoir',
                 'AIRLINE AI1234567890, 100,00\xa0NOK, exchange rate: 0,09, ECB rate: 0,0899,',
                 '9,00', '951,50', False, more=['markup: 0,1\xa0%'])
    page1 += row(315.8, ['04', 'janv.', '2026'], 'Virement',
                 'Outgoing transfer for Jane Doe (DE00123)', '200,00', '751,50', False)
    page2 = header() + footer()
    # Page 2 writes its dates "05 janv." then "2026", as the real file does.
    page2 += row(472.6, ['05 janv.', '2026'], 'Virement',
                 'Incoming transfer from Jane Doe (DE00123)', '200,00', '951,50', True)
    page2 += row(433.4, ['06 janv.', '2026'], 'Rendement',
                 'Cash Dividend for ISIN FR0000000002', '1,20', '952,70', True)
    page2 += row(394.2, ['07 janv.', '2026'], 'Prelevement',
                 'Sepa Direct Debit transfer to Power Co (DE999)', '60,00', '892,70', False)
    # The balance overview and the money market fund's own table: not lines.
    page2 += [(73.7, 330.0, 'APERÇU DU SOLDE'), (73.7, 320.0, 'au 07 janv. 2026'),
              (74.4, 280.0, 'DATE'), (150.0, 280.0, 'TYPE'), (190.0, 280.0, 'FONDS MONÉTAIRE'),
              (74.4, 260.0, '03 janv. 2026'), (150.0, 260.0, 'Vente'),
              (480.0, 260.0, '76,38' + E)]
    return make_pdf([page1, page2])


# ── the reader ───────────────────────────────────────────────────────────────

def test_every_line_is_read_with_its_sign_and_balance():
    read = read_statement(statement())

    assert read['bank'] == 'Trade Republic'
    assert (read['period_start'], read['period_end']) == ('2026-01-01', '2026-01-07')
    assert (read['opening_balance'], read['closing_balance']) == (1000.0, 892.70)
    assert [(l['date'], l['amount'], l['balance']) for l in read['lines']] == [
        ('2026-01-01', 15.0, 1015.0), ('2026-01-02', -50.0, 965.0),
        ('2026-01-03', -4.5, 960.5), ('2026-01-04', -9.0, 951.5),
        ('2026-01-04', -200.0, 751.5), ('2026-01-05', 200.0, 951.5),
        ('2026-01-06', 1.2, 952.7), ('2026-01-07', -60.0, 892.7)]


def test_each_line_says_what_it_is_and_who():
    lines = read_statement(statement())['lines']

    assert [l['kind'] for l in lines] == ['bonus', 'buy', 'card', 'card', 'transfer_out',
                                          'transfer_in', 'dividend', 'direct_debit']
    assert [l['suggested_recipient'] for l in lines] == [
        'Trade Republic', 'World Fund', 'BAKERY Main', 'AIRLINE', 'Jane Doe', 'Jane Doe',
        'Trade Republic', 'Power Co']
    buy = lines[1]
    assert (buy['isin'], buy['quantity'], buy['security']) == ('IE0000000001', 0.5, 'World Fund')
    assert lines[3]['description'] == 'AIRLINE AI1234567890 (100,00 NOK)'
    assert lines[6]['isin'] == 'FR0000000002'
    assert not any('traderepublic' in l['description'] for l in lines)


def test_a_statement_that_does_not_add_up_is_refused():
    with pytest.raises(StatementError, match='does not add up'):
        read_statement(statement(bakery_balance='960,00'))


def test_another_banks_pdf_is_refused_with_what_to_do(api):
    account = add_cash(api.db)
    other = make_pdf([[(74.0, 700.0, 'SOME OTHER BANK')]])

    response = upload(api, account, other)

    assert response.status_code == 400
    assert 'CSV' in response.json()['detail']


# ── matching ─────────────────────────────────────────────────────────────────

def match(bank, app):
    from api.reconciliation import match_transactions

    return match_transactions(bank, app)


def bank_line(amount, date, name='Shop'):
    return {'date': date, 'amount': amount, 'description': name, 'suggested_recipient': name}


def app_row(row_id, amount, date, payee='Shop'):
    return {'id': row_id, 'transaction_date': date, 'amount': amount, 'destinataire': payee}


def test_money_in_never_pairs_with_money_out():
    result = match([bank_line(15.0, '2026-06-01')], [app_row(1, -15.0, '2026-06-01')])

    assert result['matched'] == []


def test_card_payments_booked_five_days_later_still_match():
    result = match([bank_line(-20.0, '2026-06-06')], [app_row(1, -20.0, '2026-06-01')])

    assert [(m['system_id'], m['days_difference']) for m in result['matched']] == [(1, 5)]


def test_the_closest_date_wins_over_file_order():
    # The first bank line used to take the first row that fitted, leaving the
    # second line nothing: two payments of the same amount two days apart.
    bank = [bank_line(-3.1, '2026-06-03'), bank_line(-3.1, '2026-06-05')]
    app = [app_row(1, -3.1, '2026-06-05'), app_row(2, -3.1, '2026-06-03')]

    result = match(bank, app)

    assert {(m['csv_index'], m['system_id']) for m in result['matched']} == {(0, 2), (1, 1)}
    assert all(m['days_difference'] == 0 for m in result['matched'])


def test_one_app_line_can_stand_for_two_bank_lines_of_the_same_shop():
    bank = [bank_line(-87.89, '2026-09-02', 'LUFTHANSA'), bank_line(-87.89, '2026-09-02', 'LUFTHANSA')]
    app = [app_row(7, -175.78, '2026-09-01', 'Lufthansa')]

    result = match(bank, app)

    assert sorted(m['csv_index'] for m in result['matched']) == [0, 1]
    assert all(m['combined'] for m in result['matched'])
    assert result['not_in_csv'] == []


def test_lines_of_another_shop_are_not_added_up():
    bank = [bank_line(-50.0, '2026-09-02', 'BAKERY'), bank_line(-50.0, '2026-09-02', 'GARAGE')]

    result = match(bank, [app_row(7, -100.0, '2026-09-02', 'Bakery')])

    assert result['matched'] == []


def test_a_transfer_into_the_account_counts_once(api):
    db = api.db
    sending = add_cash(db, 'Elsewhere')
    receiving = add_cash(db, 'Main')
    type_id, subtype_id = transfer_type(db)
    assert api.post('/api/transactions/', json={
        'account_id': sending, 'date': '2026-06-10', 'amount': 500.0, 'type_id': type_id,
        'subtype_id': subtype_id, 'description': '', 'destinataire': '',
        'transfer_account_id': receiving}).status_code == 200
    bank_csv = 'date,amount,balance,type,description\n2026-06-10,"500,00 €","1500,00 €",Virement,In\n'

    result = upload(api, receiving, bank_csv.encode(), 'bank.csv',
                    start='2026-06-01', end='2026-06-30').json()

    assert len(result['system_transactions']) == 1
    assert result['summary']['matched'] == 1
    assert result['not_in_csv'] == []


# ── the whole page, on the invented statement ──────────────────────────────

def add_cash(db, name='Main Checking'):
    return db.add_account({
        'name': name, 'owner_id': db.get_owners()[0]['id'], 'balance': 1000.0,
        'opening_balance': 1000.0, 'currency': 'EUR', 'account_type': 'checking',
        'opening_date': '2025-12-31', 'create_initial_validation': False})


def expense(db, account, amount, day, payee):
    with db.db_connection(commit=False) as conn:
        type_id, subtype_id = conn.execute("""
            SELECT tt.id, ts.id FROM transaction_types tt
              JOIN transaction_subtypes ts ON ts.type_id = tt.id
             WHERE tt.category = ? AND tt.name NOT IN ('Investments', 'Investment Income',
                   'Debt Interest', 'Debt Principal') LIMIT 1
        """, ('income' if amount > 0 else 'expense',)).fetchone()
    return db.add_transaction({
        'account_id': account, 'amount': amount, 'transaction_date': day, 'currency': 'EUR',
        'type_id': type_id, 'subtype_id': subtype_id, 'description': '',
        'destinataire': payee, 'confirmed': True})


def upload(api, account, content, name='Account.pdf', start=None, end=None):
    params = {'account_id': account}
    if start:
        params['start_date'] = start
    if end:
        params['end_date'] = end
    return api.post('/api/reconciliation/upload', params=params,
                    files={'file': (name, content, 'application/octet-stream')})


@pytest.fixture
def book(api):
    """The app's side of the invented statement, with the usual mistakes:
    the bakery entered twice, the power bill mistyped, the dividend and the
    transfer to Jane (sent back the next day) not entered, the fund bought
    with fewer shares than the bank says."""
    db = api.db
    cash = add_cash(db)
    broker = add_broker(db, cash)
    security = api.post('/api/investments/securities', json={
        'symbol': 'WF', 'name': 'World Fund', 'investment_type': 'etf',
        'currency': 'EUR'}).json()['security_id']
    with db.db_connection(commit=True) as conn:
        conn.execute("UPDATE securities SET isin = 'IE0000000001' WHERE id = ?", (security,))
    holding = api.post('/api/investments/holdings', json={
        'security_id': security, 'account_id': broker, 'quantity': 0,
        'purchase_price': 0, 'purchase_date': '2026-01-01'}).json()['holding_id']
    assert api.post('/api/investments/transactions', json={
        'holding_id': holding, 'transaction_type': 'buy', 'quantity': 0.4, 'price': 125.0,
        'transaction_date': '2026-01-02', 'fees': 0, 'tax': 0}).status_code == 200
    expense(db, cash, 15.0, '2026-01-02', 'Trade Republic')
    twice = expense(db, cash, -4.5, '2026-01-01', 'Bakery Main')
    kept = expense(db, cash, -4.5, '2026-01-02', 'Bakery Main')
    expense(db, cash, -9.0, '2026-01-02', 'Airline')
    power = expense(db, cash, -65.0, '2026-01-07', 'Power Co')
    return {'cash': cash, 'holding': holding, 'twice': twice, 'kept': kept, 'power': power}


def test_the_comparison_finds_what_is_missing_and_why(api, book):
    response = upload(api, book['cash'], statement())
    assert response.status_code == 200, response.text
    result = response.json()

    lines = result['csv_transactions']
    missing = {lines[i]['description']: result['hints']['bank'].get(str(i))
               for i in result['missing_from_system']}
    assert result['period'] == {'start': '2026-01-01', 'end': '2026-01-07'}
    assert set(missing) == {'Outgoing transfer for Jane Doe (DE00123)',
                            'Incoming transfer from Jane Doe (DE00123)',
                            'Cash Dividend for ISIN FR0000000002',
                            'Sepa Direct Debit transfer to Power Co (DE999)'}
    assert missing['Outgoing transfer for Jane Doe (DE00123)']['kind'] == 'cancels_out'
    assert missing['Cash Dividend for ISIN FR0000000002'] is None
    # The bank's line is closer to the 2 Jan entry: the 1 Jan one is the extra.
    assert result['hints']['app'][str(book['twice'])] == {
        'kind': 'duplicate', 'other_id': book['kept'], 'other_date': '2026-01-02'}
    assert result['hints']['app'][str(book['power'])] == {
        'kind': 'amount_differs', 'csv_index': 7, 'bank_amount': -60.0, 'difference': 5.0}
    assert sorted(result['not_in_csv']) == sorted([book['twice'], book['power']])


def test_the_balance_is_compared_on_the_statements_last_day(api, book):
    expense(api.db, book['cash'], -30.0, '2026-01-20', 'After the statement')

    check = upload(api, book['cash'], statement()).json()['balance_check']

    assert check['start'] == {'date': '2025-12-31', 'statement': 1000.0, 'app': 1000.0,
                              'difference': 0.0}
    assert check['date'] == '2026-01-07'
    assert check['statement'] == 892.70
    # 1000 + 15 - 50 - 4.5 - 4.5 - 9 - 65: the line of 20 Jan does not count.
    assert check['app'] == 882.0
    assert check['difference'] == -10.7
    assert check['agrees'] is False
    # Entered on 1 Jan, booked by the bank on 3 Jan: from then on the bakery
    # entered twice keeps them apart.
    assert check['last_agreed'] == '2025-12-31'


def test_shares_bought_are_checked_per_security(api, book):
    result = upload(api, book['cash'], statement()).json()

    assert result['shares_check'] == [{
        'isin': 'IE0000000001', 'name': 'World Fund', 'holding_id': book['holding'],
        'account_name': 'Broker', 'statement_shares': 0.5, 'statement_trades': 1,
        'app_shares': 0.4, 'app_trades': 1, 'difference': -0.1,
        'period_start': '2026-01-02', 'period_end': '2026-01-02'}]
    buy = result['csv_transactions'][1]
    assert buy['holding_id'] == book['holding']


def test_the_stamp_is_taken_on_the_statements_day_and_the_next_import_starts_after_it(api, book):
    db = api.db
    db.delete_transaction(book['twice'])
    with db.db_connection(commit=True) as conn:
        conn.execute("UPDATE transactions SET amount = -60.0 WHERE id = ?", (book['power'],))
    expense(db, book['cash'], 1.2, '2026-01-06', 'Trade Republic')
    expense(db, book['cash'], -30.0, '2026-01-20', 'Entered since')
    db.recalculate_account_balance(book['cash'])
    check = upload(api, book['cash'], statement()).json()['balance_check']
    assert check['agrees'] is True

    stamp = api.post('/api/reconciliation/complete', json={
        'account_id': book['cash'], 'validation_date': check['date'],
        'actual_balance': check['statement'], 'matched_count': 8, 'added_count': 0,
        'flagged_count': 0}).json()

    # Today's balance is 30 lower: the stamp still agrees, on its own day.
    assert stamp['is_match'] is True
    assert api.get(f"/api/reconciliation/last-check/{book['cash']}").json() == {
        'date': '2026-01-07', 'balance': 892.7, 'next_start': '2026-01-08'}
    again = upload(api, book['cash'], statement())
    assert again.status_code == 400
    assert 'before the start date 2026-01-08' in again.json()['detail']


def test_without_a_stamp_the_comparison_starts_with_the_statement(api):
    account = add_cash(api.db)

    result = upload(api, account, statement()).json()

    assert result['period']['start'] == '2026-01-01'


def test_a_security_without_isin_is_found_by_its_name_not_by_a_shared_word(api, book):
    db = api.db
    other = api.post('/api/investments/securities', json={
        'symbol': 'XX', 'name': 'Other Fund', 'investment_type': 'etf',
        'currency': 'EUR'}).json()['security_id']
    with db.db_connection(commit=True) as conn:
        conn.execute("UPDATE securities SET isin = NULL")
    assert other

    shares = upload(api, book['cash'], statement()).json()['shares_check']

    assert [(s['name'], s['holding_id']) for s in shares] == [('World Fund', book['holding'])]


# ── shares of a new listing (IPO) ────────────────────────────────────────────
# Trade Republic takes the amount asked at subscription and gives back what
# was not allotted a few days later; in the app it is one purchase, the
# trade's cash row with its tax. The real one: 501.00 out, 348.68 back,
# 151.32 of shares and 1.00 of tax.

def ipo_lines():
    return [
        {**bank_line(-300.0, '2026-11-11', 'New listing (IPO)'), 'kind': 'ipo'},
        {**bank_line(200.0, '2026-11-19', 'New listing (IPO)'), 'kind': 'ipo_refund'},
    ]


def test_a_subscription_and_its_refund_are_one_purchase():
    result = match(ipo_lines(), [app_row(9, -100.0, '2026-11-19', 'ACME CORP')])

    assert sorted(m['csv_index'] for m in result['matched']) == [0, 1]
    assert result['not_in_csv'] == []


def test_a_purchase_without_its_tax_does_not_match():
    result = match(ipo_lines(), [app_row(9, -99.0, '2026-11-19', 'ACME CORP')])

    assert result['matched'] == []


def test_a_missing_purchase_says_what_the_two_lines_come_to():
    from api.reconciliation import explain_unmatched

    lines = ipo_lines()
    result = match(lines, [])

    hints = explain_unmatched(lines, [], result)['bank']

    assert hints == {0: {'kind': 'ipo', 'with_index': 1, 'net': -100.0},
                     1: {'kind': 'ipo', 'with_index': 0, 'net': -100.0}}


def test_the_reader_tells_the_subscription_from_the_refund():
    from statement_readers import _describe

    asked = _describe({'raw': 'Souscription à une introduction en bourse (IPO)',
                       'type': "Exécution d'ordre", 'amount': -300.0})
    back = _describe({'raw': 'Remboursement des frais de souscription à une introduction en bourse (IPO)',
                      'type': "Exécution d'ordre", 'amount': 200.0})

    assert (asked['kind'], back['kind']) == ('ipo', 'ipo_refund')


def test_a_line_entered_three_times_flags_both_extra_copies():
    from api.reconciliation import explain_unmatched

    bank = [bank_line(-12.0, '2026-03-02', 'REWE')]
    app = [app_row(1, -12.0, '2026-03-01', 'Rewe'), app_row(2, -12.0, '2026-03-02', 'Rewe'),
           app_row(3, -12.0, '2026-03-04', 'Rewe')]
    result = match(bank, app)

    hints = explain_unmatched(bank, app, result)['app']

    assert [m['system_id'] for m in result['matched']] == [2]
    assert hints == {1: {'kind': 'duplicate', 'other_id': 2, 'other_date': '2026-03-02'},
                     3: {'kind': 'duplicate', 'other_id': 2, 'other_date': '2026-03-02'}}


def test_two_real_payments_of_the_same_amount_are_not_flagged():
    from api.reconciliation import explain_unmatched

    bank = [bank_line(-12.0, '2026-03-02', 'REWE'), bank_line(-12.0, '2026-03-03', 'REWE')]
    app = [app_row(1, -12.0, '2026-03-02', 'Rewe'), app_row(2, -12.0, '2026-03-03', 'Rewe')]
    result = match(bank, app)

    assert explain_unmatched(bank, app, result)['app'] == {}
    assert result['not_in_csv'] == []


# ── tax or fees missing from a purchase: our rule, TRADE_COST_RULE ──────────

def trade_row(row_id, amount, date, trade_id=50, payee='ACME CORP'):
    return {**app_row(row_id, amount, date, payee), 'trade_id': trade_id}


def costs(bank, app):
    from api.reconciliation import explain_unmatched

    return explain_unmatched(bank, app, match(bank, app))


def test_one_euro_more_on_an_order_is_its_fee_by_our_rule():
    bank = [{**bank_line(-101.0, '2026-05-04', 'ACME CORP'), 'kind': 'buy',
             'description': 'Buy trade XS0000000001 ACME CORP, quantity: 1'}]

    hint = costs(bank, [trade_row(1, -100.0, '2026-05-04')])['app'][1]

    assert hint == {'kind': 'trade_cost', 'trade_id': 50, 'csv_indices': [0],
                    'bank_amount': -101.0, 'missing': 1.0,
                    'suggest': 'fees', 'reason': 'order_fee'}


def test_a_savings_plan_difference_is_tax_by_our_rule():
    bank = [{**bank_line(-25.0, '2026-05-04', 'World Fund'), 'kind': 'buy',
             'description': 'Savings plan execution IE0000000001 World Fund, quantity: 0.2'}]

    hint = costs(bank, [trade_row(1, -24.75, '2026-05-04')])['app'][1]

    assert (hint['missing'], hint['suggest'], hint['reason']) == (0.25, 'tax', 'savings_plan')


def test_an_ipo_short_of_its_euro_is_found_with_its_two_lines():
    result = costs(ipo_lines(), [trade_row(9, -99.0, '2026-11-19')])

    assert result['app'][9]['csv_indices'] == [0, 1]
    assert result['app'][9]['missing'] == 1.0
    assert result['app'][9]['suggest'] == 'fees'
    assert set(result['bank']) == {0, 1}


def test_any_other_difference_is_left_to_the_person():
    bank = [{**bank_line(-102.5, '2026-05-04'), 'kind': 'buy', 'description': 'Buy trade'}]

    hint = costs(bank, [trade_row(1, -100.0, '2026-05-04')])['app'][1]

    assert (hint['suggest'], hint['reason']) == (None, None)


@pytest.mark.parametrize('bank_amount, row', [
    (-110.0, trade_row(1, -100.0, '2026-05-04')),          # more than 5 € or 2 %
    (-99.0, trade_row(1, -100.0, '2026-05-04')),           # the bank took less
    (-101.0, trade_row(1, -100.0, '2026-04-20')),          # weeks apart
    (-101.0, app_row(1, -100.0, '2026-05-04')),            # not a trade
])
def test_no_cost_is_suggested_outside_the_rule(bank_amount, row):
    bank = [{**bank_line(bank_amount, '2026-05-04'), 'kind': 'buy', 'description': 'Buy trade'}]

    assert costs(bank, [row])['app'].get(1, {}).get('kind') != 'trade_cost'


def test_adding_the_tax_makes_the_savings_plan_match(api, book):
    # The purchase entered without its tax: 0.4 × 123.75 = 49.50, the bank took 50.00.
    trade_id = next(t['trade_id'] for t in api.db.get_transactions({'account_id': book['cash']})
                    if t.get('trade_id'))
    assert api.delete(f'/api/investments/transactions/{trade_id}').status_code == 200
    assert api.post('/api/investments/transactions', json={
        'holding_id': book['holding'], 'transaction_type': 'buy', 'quantity': 0.4,
        'price': 123.75, 'transaction_date': '2026-01-02', 'fees': 0, 'tax': 0}).status_code == 200

    first = upload(api, book['cash'], statement()).json()
    hint = next(h for h in first['hints']['app'].values() if h['kind'] == 'trade_cost')
    assert (hint['missing'], hint['suggest'], hint['reason']) == (0.5, 'tax', 'savings_plan')

    fixed = api.post('/api/reconciliation/trade-cost', json={
        'trade_id': hint['trade_id'], 'amount': hint['missing'], 'add_as': hint['suggest']})
    assert fixed.status_code == 200, fixed.text

    again = upload(api, book['cash'], statement()).json()
    assert not any(again['csv_transactions'][i]['kind'] == 'buy'
                   for i in again['missing_from_system'])
    assert not any(h['kind'] == 'trade_cost' for h in again['hints']['app'].values())


def test_only_a_plausible_cost_on_a_purchase_is_added(api, book):
    trade_id = next(t['trade_id'] for t in api.db.get_transactions({'account_id': book['cash']})
                    if t.get('trade_id'))

    for body in ({'trade_id': trade_id, 'amount': -1.0, 'add_as': 'tax'},
                 {'trade_id': trade_id, 'amount': 1.0, 'add_as': 'gift'},
                 {'trade_id': 99999, 'amount': 1.0, 'add_as': 'fees'}):
        assert api.post('/api/reconciliation/trade-cost', json=body).status_code in (400, 404)
