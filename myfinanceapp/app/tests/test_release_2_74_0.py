"""
2.74.0: Trade Republic's statement in German ("Kontoauszug").

The same layout as the French "Relevé de compte", with German titles
(DATUM, TYP, BESCHREIBUNG, ZAHLUNGSEINGANG, ZAHLUNGSAUSGANG, SALDO), months
("Dez.") and types (Kartentransaktion, Zinsen, Handel); the descriptions are
in English in both. Invented here, laid out as the real one.
"""
from statement_readers import StatementError, read_statement
from tests.test_release_2_46_0 import make_pdf

import pytest

COLUMNS = {'DATUM': 74.0, 'TYP': 97.0, 'BESCHREIBUNG': 157.0,
           'ZAHLUNGSEINGANG': 369.0, 'ZAHLUNGSAUSGANG': 423.0, 'SALDO': 501.0}
BALANCE_X = 479.0
E = ' €'


def header(page_one=False):
    words = [(74.0, 733.0, 'TRADE REPUBLIC BANK GMBH')]
    if page_one:
        words += [(389.0, 697.0, 'DATUM'), (427.0, 697.0, '01 Dez. 2026 - 08 Dez. 2026'),
                  (74.0, 630.0, 'KONTOÜBERSICHT'),
                  (74.0, 596.0, 'PRODUKT'), (145.0, 596.0, 'ANFANGSSALDO'),
                  (231.0, 596.0, 'ZAHLUNGSEINGANG'), (335.0, 596.0, 'ZAHLUNGSAUSGANG'),
                  (492.0, 596.0, 'ENDSALDO'),
                  (74.0, 580.0, 'Cashkonto'), (145.0, 580.0, '1.000,00' + E),
                  (231.0, 580.0, '38,04' + E), (335.0, 580.0, '383,77' + E),
                  (481.0, 580.0, '654,27' + E)]
    # The column titles: under the summary on page 1, at the top of the others.
    words += [(x, 495.0 if page_one else 684.0, title) for title, x in COLUMNS.items()]
    return words


def footer():
    return [(73.0, 78.0, 'Trade Republic Bank GmbH'),
            (74.0, 28.0, 'Erstellt am 2026-12-12 15:53:06 Europe/Berlin (UTC+01:00)')]


def row(top, day, month, typ, description, money, balance, money_in, more=()):
    words = [(COLUMNS['DATUM'], top, day), (COLUMNS['DATUM'], top - 7, month),
             (COLUMNS['DATUM'], top - 14, '2026')]
    middle = top - 7
    words += [(COLUMNS['TYP'], middle, typ), (COLUMNS['BESCHREIBUNG'], middle, description)]
    words += [(COLUMNS['BESCHREIBUNG'], middle - 7, extra) for extra in more]
    words.append((COLUMNS['ZAHLUNGSEINGANG'] if money_in else COLUMNS['ZAHLUNGSAUSGANG'],
                  middle, money + E))
    words.append((BALANCE_X, middle, balance + E))
    return words


def statement(last_balance='654,27'):
    page1 = header(page_one=True) + footer()
    page1 += row(478, '01', 'Dez.', 'Zinsen', 'Interest payment', '38,04', '1.038,04', True)
    page1 += row(439, '01', 'Dez.', 'Überweisung',
                 'Outgoing transfer for Jane Doe (FR7600000000000000000000000)',
                 '250,00', '788,04', False)
    page1 += row(400, '02', 'Dez.', 'Handel',
                 'Savings plan execution FR0010790980 Amundi Stoxx Europe', '30,00',
                 '758,04', False, more=['50 UCITS ETF Acc, quantity: 0.196902'])
    page2 = header() + footer()
    page2 += row(668, '04', 'Dez.', 'Kartentransaktion',
                 'VYGRUPPEN AS, 40,00 NOK, exchange rate: 0,09425, ECB rate:', '3,77',
                 '754,27', False, more=['0,0936592676, markup: 0,63072498 %'])
    page2 += row(629, '08', 'Dez.', 'Steuern', 'Tax correction', '100,00', last_balance, False)
    # The cash overview and the money market fund's table: not lines.
    page2 += [(74.0, 326.0, 'BARMITTELÜBERSICHT'), (74.0, 311.0, 'Zum 08 Dez. 2026'),
              (74.0, 285.0, 'TREUHANDKONTEN'), (503.0, 285.0, 'SALDO'),
              (74.0, 269.0, 'Deutsche Bank'), (485.0, 269.0, '500,00' + E)]
    return make_pdf([page1, page2])


def test_a_german_statement_is_read_like_the_french_one():
    read = read_statement(statement())
    assert read['bank'] == 'Trade Republic'
    assert (read['period_start'], read['period_end']) == ('2026-12-01', '2026-12-08')
    assert (read['opening_balance'], read['closing_balance']) == (1000.0, 654.27)
    lines = read['lines']
    assert [(l['date'], l['amount'], l['balance'], l['kind']) for l in lines] == [
        ('2026-12-01', 38.04, 1038.04, 'interest'),
        ('2026-12-01', -250.0, 788.04, 'transfer_out'),
        ('2026-12-02', -30.0, 758.04, 'buy'),
        ('2026-12-04', -3.77, 754.27, 'card'),
        ('2026-12-08', -100.0, 654.27, 'tax'),
    ]
    assert lines[1]['suggested_recipient'] == 'Jane Doe'
    assert (lines[2]['isin'], lines[2]['quantity']) == ('FR0010790980', 0.196902)
    assert lines[3]['suggested_recipient'] == 'VYGRUPPEN AS'
    assert lines[3]['description'] == 'VYGRUPPEN AS (40,00 NOK)'


def test_a_german_statement_that_does_not_add_up_is_refused():
    with pytest.raises(StatementError):
        read_statement(statement(last_balance='600,00'))
