"""
2.82.0: Caisse d'Épargne's CSV is read.

Its file (one account, semicolons, Debit and Credit columns, no balance) was
refused with "No dated lines in this statement". Pinned here, on invented data:
- the lines, their signs, their days and who they are with;
- the period from the file's name, and a line paid before it but booked in it;
- through the real routes: recognised without choosing columns, compared,
  one insurance payment matching the funds it bought, and no balance made up;
- a file that cannot be read is refused, not half read.

Run:
  cd app && JWT_SECRET_KEY=test PYTHONPATH=$PWD \
    $VENV/bin/python -m pytest tests/test_release_2_82_0.py -v
"""
import pytest

import statement_readers
from tests.test_release_2_46_0 import add_cash, expense, upload

HEAD = ("Date de comptabilisation;Libelle simplifie;Libelle operation;Reference;"
        "Informations complementaires;Type operation;Categorie;Sous categorie;Debit;Credit;"
        "Date operation;Date de valeur;Pointage operation")
NAME = 'operations_01234567890_01032026_30042026.csv'


def row(booked, name, typ, amount, day=None, simple=None, ref='', info=''):
    debit, credit = (amount, '') if amount.startswith('-') else ('', amount)
    return f"{booked};{simple or name};{name};{ref};{info};{typ};Cat;Sub;{debit};{credit};{day or booked};{day or booked};0"


ROWS = [   # newest first, as the bank writes them
    row('16/04/2026', 'COTIS FORFAIT', 'Frais bancaires', '-12,30', simple='COTISATIONS BANCAIRES'),
    row('04/04/2026', 'CUMUL DES DEBITS DIFFERES', 'Carte bancaire', '-88,53',
        simple='DEBIT DIFFERE N° ...4321'),
    row('07/04/2026', 'JOYEUSES PAQUES', 'Virement recu', '+75,00', day='05/04/2026',
        info='JOYEUSES PAQUES'),
    row('10/03/2026', 'VIR SEPA MME JANE DOE', 'Virement recu', '+1 250,00', ref='R1', info='Gift-Gift'),
    row('05/03/2026', 'PRLV SURAVENIR', 'Prelevement', '-210,00', ref='26063G1', info='26063G1'),
    row('02/03/2026', 'VIR. VERS MR JOHN DOE', 'Virement', '-15000,00', day='28/02/2026'),
]


def ce_csv(*rows, head=HEAD):
    return '\r\n'.join([head, *(rows or ROWS)]) + '\r\n'


def read(*rows, name=NAME, **kw):
    return statement_readers.read_caisse_epargne_csv(ce_csv(*rows, **kw), name)


def test_the_lines_are_read_oldest_first_with_their_signs():
    out = read()
    assert [(l['date'], l['amount']) for l in out['lines']] == [
        ('2026-03-02', -15000.0), ('2026-03-05', -210.0), ('2026-03-10', 1250.0),
        ('2026-04-04', -88.53), ('2026-04-05', 75.0), ('2026-04-16', -12.3)]
    assert (out['period_start'], out['period_end']) == ('2026-03-01', '2026-04-30')
    assert out['account_number'] == '01234567890'
    assert all(l['balance'] is None for l in out['lines'])


def test_each_line_says_what_it_is_and_who():
    lines = read()['lines']
    assert [(l['kind'], l['suggested_recipient']) for l in lines] == [
        ('transfer', 'JOHN DOE'), ('direct_debit', 'SURAVENIR'), ('transfer', 'JANE DOE'),
        ('card_total', "Caisse d'Epargne"), ('transfer', 'JOYEUSES PAQUES'),
        ('bank_fee', "Caisse d'Epargne")]
    # The bank's own repetitions and references are left out.
    assert lines[1]['description'] == 'PRLV SURAVENIR'
    assert lines[2]['description'] == 'VIR SEPA MME JANE DOE · Gift'
    assert lines[3]['description'] == 'Total of the card payments (card …4321)'


def test_without_the_banks_file_name_the_lines_give_the_days():
    out = read(name='export.csv')
    assert (out['period_start'], out['period_end']) == ('2026-03-02', '2026-04-16')
    assert out['account_number'] is None


def test_titles_with_accents_are_the_same_file():
    head = HEAD.replace('Libelle', 'Libellé').replace('Debit', 'Débit').replace('Credit', 'Crédit')
    assert statement_readers.is_caisse_epargne_csv(ce_csv(head=head))
    assert len(read(head=head)['lines']) == 6


@pytest.mark.parametrize('bad', [
    row('32/03/2026', 'X', 'Virement', '-1,00'),
    row('03/03/2026', 'X', 'Virement', '-abc'),
    row('03/03/2026', 'X', 'Virement', ''),
])
def test_a_line_that_cannot_be_read_refuses_the_file(api, bad):
    response = upload(api, add_cash(api.db), ce_csv(ROWS[0], bad).encode(), NAME)
    assert response.status_code == 400


def test_no_columns_are_asked_for(api):
    for encoding in ('utf-8', 'utf-8-sig', 'cp1252'):
        out = api.post('/api/reconciliation/inspect',
                       files={'file': (NAME, ce_csv().encode(encoding), 'text/csv')}).json()
        assert out['builtin'] == "Caisse d'Épargne"


def test_the_file_is_compared_with_the_account(api):
    account = add_cash(api.db)
    expense(api.db, account, -12.3, '2026-04-16', 'Bank')
    shop = expense(api.db, account, -5.0, '2026-04-10', 'Shop')
    out = upload(api, account, ce_csv().encode(), NAME)
    assert out.status_code == 200, out.text
    out = out.json()
    assert out['statement']['bank'] == "Caisse d'Épargne"
    assert out['summary']['matched'] == 1
    assert len(out['missing_from_system']) == 5
    assert out['not_in_csv'] == [shop]
    # No balance in the file: none is made up.
    assert out['balance_check'] is None and out['csv_ending_balance'] is None
