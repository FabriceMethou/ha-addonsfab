"""
Bank statements that are not CSV files: Trade Republic's and Caisse
d'Épargne's PDF statements.

Trade Republic gives its account statement ("Relevé de compte") only as a PDF.
Its text comes out of the PDF in pieces with their position on the page, so a
line is rebuilt from the columns of the table: DATE, TYPE, DESCRIPTION,
ENTRÉE D'ARGENT (money in), SORTIE D'ARGENT (money out) and SOLDE (balance).
The German statement ("Kontoauszug") has the same layout with German titles,
months and types (the descriptions are in English in both): its titles are
read as the French ones (_GERMAN).
The date cell wraps differently from page to page ("01 / janv. / 2026" or
"03 avr. / 2026"), and a line can run over a page break, so a line starts at a
day number in the date column and takes every word until the next one.

Nothing is guessed: the reader refuses a file whose lines do not add up to
their own running balance, or to the totals of the statement's summary.

read_statement(raw) returns the same lines as the CSV parsers in
api/reconciliation.py (date, amount, balance, description, suggested_recipient,
type), plus what the bank says about each: `kind`, and for a trade `isin`,
`quantity` and `security`.
"""
from __future__ import annotations

import io
import re
from datetime import datetime, timedelta
from typing import Any, Dict, List, Optional, Tuple

MONTHS = {
    'janv.': 1, 'janv': 1, 'févr.': 2, 'févr': 2, 'fevr.': 2, 'mars': 3,
    'avr.': 4, 'avr': 4, 'mai': 5, 'juin': 6, 'juil.': 7, 'juil': 7,
    'août': 8, 'aout': 8, 'sept.': 9, 'sept': 9, 'oct.': 10, 'oct': 10,
    'nov.': 11, 'nov': 11, 'déc.': 12, 'déc': 12, 'dec.': 12,
    # German (Trade Republic's Kontoauszug)
    'jan.': 1, 'jan': 1, 'feb.': 2, 'feb': 2, 'märz': 3, 'mär.': 3, 'apr.': 4,
    'apr': 4, 'juni': 6, 'jun.': 6, 'juli': 7, 'jul.': 7, 'aug.': 8, 'aug': 8,
    'sep.': 9, 'okt.': 10, 'okt': 10, 'dez.': 12, 'dez': 12,
}

_AMOUNT = re.compile(r'^-?[\d . \xa0]*\d,\d{2}\s*€$')
_DAY = re.compile(r'^\d{1,2}(\s|$)')
_ISIN = r'([A-Z]{2}[A-Z0-9]{9}\d)'
_COLUMNS = ('DATE', 'TYPE', 'DESCRIPTION', 'ENTRÉE', 'SORTIE', 'SOLDE')
# The German statement's words that the reader looks for, as the French ones.
_GERMAN = {'DATUM': 'DATE', 'TYP': 'TYPE', 'BESCHREIBUNG': 'DESCRIPTION',
           'ZAHLUNGSEINGANG': 'ENTRÉE', 'ZAHLUNGSAUSGANG': 'SORTIE', 'SALDO': 'SOLDE',
           'Cashkonto': 'Compte courant', 'BARMITTELÜBERSICHT': 'APERÇU DU SOLDE'}


class StatementError(ValueError):
    """The file is not a statement this module reads, or does not add up."""


def is_pdf(raw: bytes) -> bool:
    return raw[:5] == b'%PDF-'


def _amount(text: str) -> float:
    cleaned = (text.replace('€', '').replace(' ', '').replace(' ', '')
               .replace('\xa0', '').replace('.', '').replace(',', '.'))
    return float(cleaned)


def _date(day: int, month_word: str, year: int) -> str:
    month = MONTHS.get(month_word.lower())
    if not month:
        raise StatementError(f"Unknown month: {month_word}")
    return f"{year:04d}-{month:02d}-{day:02d}"


def _french_date(text: str) -> str:
    day, month, year = text.split()
    return _date(int(day), month, int(year))


def _words(page) -> List[Tuple[float, float, str]]:
    """The page's pieces of text as (top, left, text), top growing downwards."""
    items = []

    def visit(text, cm, tm, font, size):
        text = text.strip()
        if text:
            x = tm[4] * cm[0] + cm[4]
            y = tm[5] * cm[3] + cm[5]
            items.append((round(-y, 1), round(x, 2), text))

    page.extract_text(visitor_text=visit)
    return sorted(items)


def _pages(raw: bytes) -> List[List[Tuple[float, float, str]]]:
    try:
        from pypdf import PdfReader
        reader = PdfReader(io.BytesIO(raw))
        return [_words(page) for page in reader.pages]
    except StatementError:
        raise
    except Exception as e:  # a damaged or encrypted file
        raise StatementError(f"The PDF could not be opened ({e})") from e


# ── Trade Republic ───────────────────────────────────────────────────────────

def _is_trade_republic(pages) -> bool:
    first = ' '.join(t for _, _, t in pages[0][:40]) if pages else ''
    return 'TRADE REPUBLIC' in first.upper()


def _summary(pages) -> Dict[str, Any]:
    """Period and totals from the first page ("SYNTHÈSE DU RELEVÉ DE COMPTE")."""
    words = pages[0]
    out: Dict[str, Any] = {}
    for _, _, text in words:
        m = re.fullmatch(r'(\d{1,2} \S+ \d{4}) - (\d{1,2} \S+ \d{4})', text)
        if m:
            out['period_start'] = _french_date(m.group(1))
            out['period_end'] = _french_date(m.group(2))
            break
    row = next((y for y, _, t in words if t == 'Compte courant'), None)
    if row is not None:
        amounts = [_amount(t) for y, x, t in sorted(words, key=lambda w: w[1])
                   if abs(y - row) < 2 and _AMOUNT.match(t)]
        if len(amounts) == 4:
            out['opening_balance'], out['money_in'], out['money_out'], out['closing_balance'] = amounts
    return out


def _table_words(pages):
    """Words of the cash table, each with that page's column positions.

    The table ends at "APERÇU DU SOLDE" (the balance overview), and any other
    table (the money market fund's) has no ENTRÉE column, so it is left out.
    The page header, the column titles and the page footer are dropped.
    """
    in_table = False
    columns = None
    for words in pages:
        # The column titles sit on the line of "DESCRIPTION" (ENTRÉE and SORTIE
        # a few points above it); page 1 has another "DATE", the period's.
        heading = next((y for y, _, t in words if t == 'DESCRIPTION'), None)
        titles = {}
        for y, x, t in words:
            if t in _COLUMNS and heading is not None and abs(y - heading) < 8:
                titles.setdefault(t, (y, x))
        if {'DATE', 'TYPE', 'DESCRIPTION', 'SOLDE'} <= titles.keys():
            in_table = {'ENTRÉE', 'SORTIE'} <= titles.keys()
            if in_table:
                columns = {k: x for k, (_, x) in titles.items()}
        if not in_table or not columns:
            continue
        top = max(y for k, (y, _) in titles.items() if k in _COLUMNS) if titles else -1e9
        footer = min((y for y, _, t in words
                      if t.startswith(('Trade Republic Bank GmbH', 'Généré le', 'Erstellt am'))), default=1e9)
        end = min((y for y, _, t in words if t.startswith('APERÇU DU SOLDE')), default=None)
        for y, x, t in words:
            if y <= top + 4 or y >= footer - 1 or (end is not None and y >= end):
                continue
            yield y, x, t, columns
        if end is not None:
            in_table = False


def _rows(pages) -> List[Dict[str, Any]]:
    rows: List[Dict[str, Any]] = []
    current = None
    for y, x, t, columns in _table_words(pages):
        if abs(x - columns['DATE']) < 3 and _DAY.match(t):
            day, *rest = t.split()
            current = {'day': int(day), 'date_words': rest, 'words': [], 'columns': columns}
            rows.append(current)
            continue
        if current is None:
            continue
        if abs(x - columns['DATE']) < 3:
            current['date_words'].extend(t.split())
        else:
            current['words'].append((y, x, t))
    return rows


def _line(row) -> Dict[str, Any]:
    c = row['columns']
    month = next((w for w in row['date_words'] if w.lower() in MONTHS), None)
    year = next((int(w) for w in row['date_words'] if re.fullmatch(r'\d{4}', w)), None)
    if month is None or year is None:
        raise StatementError(f"A line's date could not be read ({row['day']} {row['date_words']})")
    date = _date(row['day'], month, year)

    words = sorted(row['words'])
    amount_from = c['ENTRÉE'] - 40
    typ = ' '.join(t for _, x, t in words if c['TYPE'] - 3 <= x < c['DESCRIPTION'] - 3)
    description = ' '.join(t for _, x, t in words
                           if c['DESCRIPTION'] - 3 <= x < amount_from)
    amounts = sorted((x, _amount(t)) for _, x, t in words if x >= amount_from and _AMOUNT.match(t))
    if len(amounts) != 2:
        raise StatementError(f"The line of {date} \"{description[:40]}\" has no clear amount")
    (money_x, money), (_, balance) = amounts
    money_in = abs(money_x - c['ENTRÉE']) < abs(money_x - c['SORTIE'])
    return {'date': date, 'type': typ, 'raw': description,
            'amount': money if money_in else -money, 'balance': balance}


def _describe(line: Dict[str, Any]) -> Dict[str, Any]:
    """What the line is, in the app's words: who, what kind, which security."""
    raw = re.sub(r'null$', '', line['raw']).strip()
    typ = line['type'].lower()
    out = {'kind': 'other', 'description': raw, 'suggested_recipient': 'Trade Republic',
           'isin': None, 'quantity': None, 'security': None}

    # Card payments abroad: "SHOP, 395,00 NOK, exchange rate: …, markup: … %"
    fx = re.match(r'^(.*?), (-?[\d.]+,\d{2})\s?([A-Z]{3}|[£$¥]), exchange rate', raw)
    shop = fx.group(1) if fx else raw
    if fx:
        out['description'] = f"{shop} ({fx.group(2)} {fx.group(3)})"

    transfer = re.match(r'^(Outgoing transfer for|Incoming transfer from) (.+?)\s*\(', raw)
    debit = re.match(r'^Sepa Direct Debit transfer to (.+?)\s*\(', raw)
    trade = re.search(_ISIN + r' (.+?), quantity: ([\d.]+)', raw)
    dividend = re.search(r'Dividend for ISIN ' + _ISIN, raw)

    if typ.startswith(('impôt', 'impot', 'steuer')):
        out.update(kind='tax', isin=dividend.group(1) if dividend else None)
    elif trade:
        out.update(kind='buy' if line['amount'] < 0 else 'sell', isin=trade.group(1),
                   security=trade.group(2).strip(), quantity=float(trade.group(3)),
                   suggested_recipient=trade.group(2).strip())
    elif re.search(r'introduction en bourse|\bIPO\b', raw, re.I):
        # Shares of a new listing: the amount asked is taken at subscription,
        # what was not allotted comes back later. Together: the purchase, tax
        # included.
        refund = bool(re.match(r'^Rembours', raw, re.I)) or line['amount'] > 0
        out.update(kind='ipo_refund' if refund else 'ipo',
                   suggested_recipient='New listing (IPO)')
    elif dividend:
        out.update(kind='dividend', isin=dividend.group(1))
    elif transfer:
        out.update(kind='transfer_out' if transfer.group(1).startswith('Outgoing') else 'transfer_in',
                   suggested_recipient=transfer.group(2))
    elif debit:
        out.update(kind='direct_debit', suggested_recipient=debit.group(1))
    elif typ.startswith(('avoir', 'kartentransaktion')):
        # Card payment: the shop, without the booking reference that follows it.
        name = re.sub(r'\s+\S*\d{6,}\S*$', '', shop).strip() or shop
        out.update(kind='card', suggested_recipient=name)
    elif typ.startswith(('intér', 'inter', 'zinsen')):
        out['kind'] = 'interest'
    elif typ.startswith('bonus'):
        out['kind'] = 'bonus'
    return out


def read_trade_republic(pages) -> Dict[str, Any]:
    pages = [[(y, x, _GERMAN.get(t, t)) for y, x, t in words] for words in pages]
    summary = _summary(pages)
    lines = [_line(r) for r in _rows(pages)]
    if not lines:
        raise StatementError("No lines were found in this Trade Republic statement")

    opening = summary.get('opening_balance', round(lines[0]['balance'] - lines[0]['amount'], 2))
    running = opening
    for line in lines:
        running = round(running + line['amount'], 2)
        if abs(running - line['balance']) > 0.005:
            raise StatementError(
                f"The line of {line['date']} \"{line['raw'][:40]}\" does not add up to its "
                f"balance ({line['balance']:.2f} €): the file could not be read reliably")
    if 'money_in' in summary:
        money_in = round(sum(l['amount'] for l in lines if l['amount'] > 0), 2)
        money_out = round(-sum(l['amount'] for l in lines if l['amount'] < 0), 2)
        if abs(money_in - summary['money_in']) > 0.005 or abs(money_out - summary['money_out']) > 0.005:
            raise StatementError(
                "The lines read do not add up to the statement's totals: "
                "the file could not be read reliably")

    out_lines = []
    for line in lines:
        described = _describe(line)
        out_lines.append({
            'date': line['date'],
            'original_date': line['date'],
            'type': line['type'],
            'amount': line['amount'],
            'balance': line['balance'],
            **described,
        })
    return {
        'bank': 'Trade Republic',
        'period_start': summary.get('period_start', out_lines[0]['date']),
        'period_end': summary.get('period_end', out_lines[-1]['date']),
        'opening_balance': opening,
        'closing_balance': out_lines[-1]['balance'],
        'lines': out_lines,
    }


# ── Caisse d'Épargne ─────────────────────────────────────────────────────────
# The monthly "Relevé de comptes" covers every account of the customer:
# - "SYNTHESE DE VOS COMPTES": each account's name, number and balance on the
#   statement's day, the sign apart from the amount ("+ 316,03");
# - "DETAIL DE VOS OPERATIONS": for each account that moved, a section that
#   opens with "SOLDE CREDITEUR AU 14/10/2026 + 52,86", lists its lines (date
#   of the operation, value date, description over one or more lines, a signed
#   amount) and closes with the balance on the statement's day.
# The lines have no running balance: the reader adds them up from the
# section's opening balance, and refuses a section whose lines do not reach
# its closing balance.

_CE_ACCOUNT_NUMBER = re.compile(r'N°.*?(\d{11})\b')
_CE_DATE = re.compile(r'^\d\d/\d\d/\d{4}$')
_CE_AMOUNT_PART = re.compile(r'^([+-]|[\d ]*\d,\d{2}|\d{1,3})$')
# Where the columns start, in points from the left of the page.
_CE_DATE_MAX_X = 70       # DATE D'OPERATION
_CE_TEXT_X = (150, 500)   # DETAIL
_CE_AMOUNT_X = 500        # MONTANT, with its sign
# A message row this long was cut by the bank and goes on on the next row.
_CE_FULL_ROW = 54


def _is_caisse_epargne(pages) -> bool:
    first = ' '.join(t for _, _, t in pages[0]).upper() if pages else ''
    return "CAISSE D'EPARGNE" in first and 'RELEVÉ DE COMPTES' in first.replace('RELEVE', 'RELEVÉ')


def _ce_rows(words) -> List[Tuple[float, List[Tuple[float, str]]]]:
    rows: Dict[float, List[Tuple[float, str]]] = {}
    for y, x, t in words:
        rows.setdefault(y, []).append((x, t))
    return [(y, sorted(rows[y])) for y in sorted(rows)]


def _ce_signed(parts: List[str]) -> Optional[float]:
    """"+", "1 200,00" → 1200.0; None when there is no sign and amount."""
    if len(parts) < 2 or parts[0] not in '+-':
        return None
    try:
        return float((parts[0] + ''.join(parts[1:])).replace(' ', '').replace(',', '.'))
    except ValueError:
        return None


def _ce_day(text: str) -> Optional[str]:
    """The first dd/mm/yyyy in a row, even cut into pieces ("14 / 11 / 20 26")."""
    m = re.search(r'(\d\d)/(\d\d)/(\d{4})', text.replace(' ', ''))
    return f"{m.group(3)}-{m.group(2)}-{m.group(1)}" if m else None


def _ce_describe(main: str, more: List[str]) -> Dict[str, Any]:
    """Kind and payee of a line, from its first line ("VIR SEPA MME X",
    "PRLV SURAVENIR", "CB SHOP 12/10", "* COTIS …") and the lines below it."""
    text = re.sub(r'\s+', ' ', main).strip()
    # The bank cuts a long message at a fixed width, even inside a word
    # ("… - PATRI" / "MOINE VIE PLUS"): a full row continues on the next one.
    notes: List[str] = []
    for m in more:
        if m.startswith('-Réf'):
            continue
        if notes and len(notes[-1]) >= _CE_FULL_ROW and not m.startswith('-'):
            notes[-1] += m
        else:
            notes.append(m)
    origin = next((m.split(':', 1)[1].strip() for m in more if m.startswith('-Provenance')), None)
    out = {'kind': 'other', 'suggested_recipient': text,
           'description': ' · '.join([text] + [m for m in notes if not m.startswith('-')])}
    if text.startswith('*'):
        out.update(kind='bank_fee', suggested_recipient="Caisse d'Epargne")
    elif m := re.match(r'^VIR(?:EMENT)?\s+(?:SEPA|INST|INSTANTANE|PERMANENT)?\s*(?:RECU|EMIS)?\s*(.*)$', text):
        name = origin or re.sub(r'^(MME OU MR|MR OU MME|MME|MR|M)\s+', '', m.group(1)).strip()
        out.update(kind='transfer', suggested_recipient=name or text)
    elif m := re.match(r'^PRLV\s+(?:SEPA\s+)?(.+)$', text):
        out.update(kind='direct_debit', suggested_recipient=m.group(1).strip())
    elif m := re.match(r'^(?:CB|PAIEMENT CB|CARTE)\s+(.+?)(?:\s+FACT\s+\d+|\s+\d\d/\d\d)?$', text):
        out.update(kind='card', suggested_recipient=m.group(1).strip())
    elif re.match(r'^(RETRAIT|RET DAB)', text):
        out.update(kind='cash_withdrawal', suggested_recipient='Cash')
    elif re.match(r'^(INTERETS|INTERET)', text):
        out.update(kind='interest', suggested_recipient="Caisse d'Epargne")
    return out


def read_caisse_epargne(pages) -> Dict[str, Any]:
    statement_day = None
    accounts: List[Dict[str, Any]] = []
    sections: List[Dict[str, Any]] = []
    number, label = None, None       # the account whose detail follows
    section, line = None, None

    for words in pages:
        for _, row in _ce_rows(words):
            text = ' '.join(t for _, t in row)
            if statement_day is None and text.startswith('Votre relevé de comptes'):
                statement_day = _ce_day(text)
                continue
            # Summary: "LIV.A EN CPTE N° 12135 00300 00578978347 Solde au 14/11/2026 + 0,00"
            if 'Solde au' in text and _CE_ACCOUNT_NUMBER.search(text):
                parts = [t for x, t in row if x > _CE_AMOUNT_X and _CE_AMOUNT_PART.match(t)]
                balance = _ce_signed(parts)
                if balance is not None:
                    accounts.append({
                        'number': _CE_ACCOUNT_NUMBER.search(text).group(1),
                        'label': re.sub(r'\s+', ' ', text.split('N°')[0]).strip(),
                        'date': _ce_day(text.split('Solde au')[1]),
                        'balance': balance,
                    })
                continue
            # A section's heading: "COMPTE DE DEPOT - N° 01234567890"
            found = _CE_ACCOUNT_NUMBER.search(text)
            if found and row[-1][0] < _CE_AMOUNT_X:
                number = found.group(1)
                label = re.sub(r'\s+', ' ', re.split(r'-?\s*N°', text)[0]).strip()
                line = None
                continue
            # "SOLDE CREDITEUR AU 14/10/2026 + 52,86": opens, then closes, a section.
            if re.match(r'^SOLDE (CREDITEUR|DEBITEUR) AU', text):
                balance = _ce_signed([t for x, t in row if x > _CE_AMOUNT_X and _CE_AMOUNT_PART.match(t)])
                if balance is None:
                    raise StatementError(f"A balance could not be read: \"{text[:60]}\"")
                if section is None:
                    section = {'number': number, 'label': label, 'opening_date': _ce_day(text),
                               'opening_balance': balance, 'lines': []}
                else:
                    section.update(closing_date=_ce_day(text), closing_balance=balance)
                    sections.append(section)
                    section = None
                line = None
                continue
            if section is None:
                continue
            first_x, first = row[0]
            amount = _ce_signed([t for x, t in row if x > _CE_AMOUNT_X and _CE_AMOUNT_PART.match(t)])
            if first_x < _CE_DATE_MAX_X and _CE_DATE.match(first) and amount is not None:
                value = next((t for x, t in row[1:] if x < _CE_TEXT_X[0] and _CE_DATE.match(t)), first)
                line = {'date': _ce_day(first), 'value_date': _ce_day(value), 'amount': amount,
                        'main': ' '.join(t for x, t in row if _CE_TEXT_X[0] <= x < _CE_TEXT_X[1]),
                        'more': []}
                section['lines'].append(line)
            elif (line is not None and _CE_TEXT_X[0] <= first_x < _CE_TEXT_X[1]
                  and row[-1][0] < _CE_AMOUNT_X):
                if text.startswith(('DETAIL DES OPERATIONS', 'FRAIS BANCAIRES')):
                    line = None
                else:
                    line['more'].append(text)
            # Anything else (the page's footer, at the left) is not part of a
            # line; it can sit between two rows of one line's description.

    if section is not None:
        raise StatementError(
            f"The detail of account {section['number']} has no closing balance: "
            "the file could not be read reliably")
    if not accounts and not sections:
        raise StatementError("No account was found in this Caisse d'Épargne statement")

    for sec in sections:
        running = sec['opening_balance']
        out_lines = []
        for raw in sec['lines']:
            running = round(running + raw['amount'], 2)
            out_lines.append({
                'date': raw['date'],
                'original_date': raw['date'],
                'value_date': raw['value_date'],
                'type': '',
                'amount': raw['amount'],
                # Not printed by the bank: added up from the opening balance,
                # and checked against the closing one below.
                'balance': running,
                'isin': None, 'quantity': None, 'security': None,
                **_ce_describe(raw['main'], raw['more']),
            })
        if abs(running - sec['closing_balance']) > 0.005:
            raise StatementError(
                f"The lines of account {sec['number']} do not add up to its closing balance "
                f"({sec['closing_balance']:.2f} €): the file could not be read reliably")
        sec['lines'] = out_lines

    end = statement_day or (sections[0]['closing_date'] if sections else accounts[0]['date'])
    if sections and sections[0]['opening_date']:
        start = (datetime.strptime(sections[0]['opening_date'], '%Y-%m-%d')
                 + timedelta(days=1)).date().isoformat()
    else:
        start = min((l['date'] for s in sections for l in s['lines']), default=end)
    main = sections[0] if sections else None
    return {
        'bank': "Caisse d'Épargne",
        'period_start': start,
        'period_end': end,
        'opening_balance': main['opening_balance'] if main else None,
        'closing_balance': main['closing_balance'] if main else None,
        'account_number': main['number'] if main else None,
        'sections': sections,
        'accounts': accounts,
        'lines': main['lines'] if main else [],
    }


# ── Revolut ──────────────────────────────────────────────────────────────────
# Revolut's "account statement" CSV holds every product and currency of the
# customer in one file: Type, Product, Started Date, Completed Date,
# Description, Amount, Fee, Currency, State, Balance. Revolut treats each
# currency of the current account ("Current") as its own account, and a
# savings pot as product "Deposit". The amount is without the fee; the balance
# after the line has both taken off, and so does what the person enters.

REVOLUT_COLUMNS = {'Product', 'Started Date', 'Completed Date', 'Amount', 'Currency', 'Balance'}
_REVOLUT_KINDS = {'card payment': 'card', 'card refund': 'refund', 'transfer': 'transfer',
                  'exchange': 'exchange', 'interest': 'interest', 'deposit': 'top_up',
                  'topup': 'top_up', 'atm': 'cash_withdrawal', 'fee': 'bank_fee'}
_REVOLUT_NAME = re.compile(
    r'^(?:international transfer to|transfer to|transfer from|payment from|to|from)\s+', re.I)


def is_revolut(fieldnames) -> bool:
    return REVOLUT_COLUMNS <= set(fieldnames or [])


def _revolut_number(product: str, currency: str) -> str:
    return f"revolut-{product.lower()}-{currency.upper()}"


def read_revolut(text: str, filename: str = '') -> Dict[str, Any]:
    """Revolut's CSV as a statement of several accounts, one per product and
    currency, like Caisse d'Épargne's: `sections` with their lines, `accounts`
    with each one's last balance. A savings pot ("Deposit") is not offered
    as an account; its transfers mark the current account's lines that went
    to or came from it (`kind` 'savings_pot')."""
    import csv as _csv
    reader = _csv.DictReader(io.StringIO(text))
    if not is_revolut(reader.fieldnames):
        raise StatementError("This is not a Revolut statement")

    def number(value: str) -> float:
        return float((value or '0').replace(',', '').strip() or 0)

    sections: Dict[str, Dict[str, Any]] = {}
    for row in reader:
        if (row.get('State') or '').strip().upper() not in ('', 'COMPLETED'):
            continue   # pending, reverted or declined: never on the balance
        product = (row.get('Product') or 'Current').strip() or 'Current'
        currency = (row.get('Currency') or '').strip().upper()
        day = (row.get('Completed Date') or row.get('Started Date') or '').strip()[:10]
        if not re.fullmatch(r'\d{4}-\d{2}-\d{2}', day):
            raise StatementError(f"A line's date could not be read: {day!r}")
        amount, fee = number(row.get('Amount')), number(row.get('Fee'))
        description = (row.get('Description') or '').strip()
        typ = (row.get('Type') or '').strip()
        key = _revolut_number(product, currency)
        section = sections.setdefault(key, {
            'number': key, 'currency': currency, 'product': product,
            'label': f"Revolut {currency}" if product.lower() == 'current'
                     else f"Revolut {product.lower()} {currency}",
            'lines': [],
        })
        name = _REVOLUT_NAME.sub('', description).strip() or description
        section['lines'].append({
            'date': day,
            'original_date': (row.get('Completed Date') or row.get('Started Date') or '').strip(),
            'type': typ,
            # What left the account: the amount and its fee.
            'amount': round(amount - fee, 2),
            'amount_before_fee': amount,
            'fee': fee,
            'balance': number(row.get('Balance')) if (row.get('Balance') or '').strip() else None,
            'description': description,
            'suggested_recipient': 'Revolut' if typ.lower() in ('interest', 'fee') else name,
            'kind': _REVOLUT_KINDS.get(typ.lower(), 'other'),
            'isin': None, 'quantity': None, 'security': None,
        })
    if not sections:
        raise StatementError("No completed lines were found in this Revolut statement")

    for section in sections.values():
        section['lines'].sort(key=lambda l: l['date'])   # stable: same-day order kept
        first = section['lines'][0]
        section['opening_balance'] = (round(first['balance'] - first['amount'], 2)
                                      if first['balance'] is not None else None)
        section['closing_balance'] = section['lines'][-1]['balance']
        section['opening_date'] = None
        section['closing_date'] = section['lines'][-1]['date']

    # A line of the current account that is the other side of a savings
    # pot's transfer (same day, same currency, opposite amount), whatever its
    # description ("Payment from …" when the pot pays back).
    for pot in (s for s in sections.values() if s['product'].lower() != 'current'):
        current = sections.get(_revolut_number('Current', pot['currency']))
        if not current:
            continue
        taken = set()
        for move in (l for l in pot['lines'] if l['kind'] == 'transfer'):
            for idx, line in enumerate(current['lines']):
                if (idx not in taken and line['date'] == move['date']
                        and abs(line['amount'] + move['amount']) < 0.005):
                    line['kind'] = 'savings_pot'
                    taken.add(idx)
                    break

    # The file's name gives the period asked for: "account-statement_
    # 2026-01-01_2026-12-06_…csv". A currency with no line since still had
    # its last balance on the last day.
    period = re.search(r'(\d{4}-\d{2}-\d{2})_(\d{4}-\d{2}-\d{2})', filename or '')
    days = sorted(l['date'] for s in sections.values() for l in s['lines'])
    start, end = (period.group(1), period.group(2)) if period else (days[0], days[-1])
    if end < days[-1]:
        end = days[-1]
    ordered = sorted(sections.values(),
                     key=lambda s: (s['product'].lower() != 'current', -len(s['lines'])))
    return {
        'bank': 'Revolut',
        'period_start': start,
        'period_end': end,
        'opening_balance': ordered[0]['opening_balance'],
        'closing_balance': ordered[0]['closing_balance'],
        'account_number': ordered[0]['number'],
        'sections': ordered,
        # The accounts to compare: the current account's currencies, each at
        # its last line. A savings pot is left out.
        'accounts': [{'number': s['number'], 'label': s['label'], 'currency': s['currency'],
                      'product': s['product'], 'date': end,
                      'balance': s['closing_balance']}
                     for s in ordered if s['product'].lower() == 'current'
                     and s['closing_balance'] is not None],
        'lines': ordered[0]['lines'],
    }


# ── Caisse d'Épargne, CSV ─────────────────────────────────────────────────────
# "Télécharger mes opérations": one account, newest line first, separated by
# semicolons, money out and in in two columns ("-12,30" / "+500,00"), and no
# balance anywhere. The file's name says the account and the days asked for:
# operations_01234567890_01012026_02012027.csv

CE_CSV_COLUMNS = {'date de comptabilisation', 'libelle operation', 'type operation',
                  'debit', 'credit', 'date operation'}


def _ce_csv_reader(text: str):
    """The rows with their titles in lower case without accents: the bank has
    written them both ways ("Libellé" / "Libelle")."""
    import csv as _csv
    import unicodedata
    reader = _csv.DictReader(io.StringIO(text), delimiter=';')
    reader.fieldnames = [
        ''.join(c for c in unicodedata.normalize('NFD', h or '') if not unicodedata.combining(c))
        .strip().lower() for h in (reader.fieldnames or [])]
    return reader


def is_caisse_epargne_csv(text: str) -> bool:
    return CE_CSV_COLUMNS <= set(_ce_csv_reader(text[:2000]).fieldnames)


def _ce_csv_describe(name: str, typ: str, simple: str, info: str, reference: str) -> Dict[str, Any]:
    # "X-X": the bank writes the message twice.
    half = len(info) // 2
    if len(info) % 2 and info[half] == '-' and info[:half] == info[half + 1:]:
        info = info[:half]
    if info == name or (reference and info.startswith(reference)):
        info = ''
    out = _ce_describe(name, [info] if info else [])
    typ = typ.lower()
    if name.upper().startswith('CUMUL DES DEBITS DIFFERES'):
        # A deferred card: one line for all its purchases, which the person
        # may have entered one by one.
        card = re.search(r'(\d{4})\s*$', simple)
        out.update(kind='card_total', suggested_recipient="Caisse d'Epargne",
                   description='Total of the card payments' + (f" (card …{card.group(1)})" if card else ''))
    elif out['kind'] != 'other':
        pass
    elif typ.startswith('frais'):
        out.update(kind='bank_fee', suggested_recipient="Caisse d'Epargne")
    elif typ.startswith('virement'):
        other = re.match(r'^(?:VIR\. (?:VERS|DE)|ENVOI WERO)\s+(?:(?:MME|MR|M)\s+)?(.+)$', name)
        out.update(kind='transfer', suggested_recipient=other.group(1) if other else name)
    elif typ.startswith('carte'):
        out['kind'] = 'card'
    return out


def read_caisse_epargne_csv(text: str, filename: str = '') -> Dict[str, Any]:
    """Caisse d'Épargne's CSV of one account. Its lines have no balance, so
    they can be compared but not added up to anything."""
    reader = _ce_csv_reader(text)
    if not CE_CSV_COLUMNS <= set(reader.fieldnames):
        raise StatementError("This is not a Caisse d'Épargne file")

    def number(value: str) -> float:
        try:
            return abs(float(re.sub(r'[\s+]', '', value).replace(',', '.'))) if value else 0.0
        except ValueError:
            raise StatementError(f"An amount could not be read: {value!r}") from None

    def iso(value: str) -> str:
        try:
            return datetime.strptime(value, '%d/%m/%Y').date().isoformat()
        except ValueError:
            raise StatementError(f"A line's date could not be read: {value!r}") from None

    lines, booked_days = [], []
    for row in reader:
        row = {k: re.sub(r'\s+', ' ', v).strip() for k, v in row.items() if k and isinstance(v, str)}
        if not any(row.values()):
            continue
        booked = iso(row.get('date de comptabilisation', ''))
        day = iso(row.get('date operation') or row['date de comptabilisation'])
        name = row.get('libelle operation') or row.get('libelle simplifie', '')
        if not row.get('debit') and not row.get('credit'):
            raise StatementError(f"The line of {day} \"{name[:40]}\" has no amount")
        booked_days.append(booked)
        lines.append({
            'date': day,
            'booked': booked,
            'original_date': row.get('date operation') or row['date de comptabilisation'],
            'type': row.get('type operation', ''),
            'amount': round(number(row.get('credit', '')) - number(row.get('debit', '')), 2),
            'balance': None,
            **_ce_csv_describe(name, row.get('type operation', ''), row.get('libelle simplifie', ''),
                               row.get('informations complementaires', ''), row.get('reference', '')),
            'isin': None, 'quantity': None, 'security': None,
        })
    if not lines:
        raise StatementError("No lines were found in this Caisse d'Épargne file")

    start, end = min(booked_days), max(booked_days)
    asked = re.search(r'operations_(\d{11})_(\d{8})_(\d{8})', filename or '', re.I)
    if asked:
        first, last = (f"{d[4:]}-{d[2:4]}-{d[:2]}" for d in asked.groups()[1:])
        start, end = min(start, first), max(end, last)
    for line in lines:
        # Paid on the 31st, booked on the 2nd, in a file from the 1st: kept at
        # its booking day, or it would fall outside the days compared.
        booked = line.pop('booked')
        if line['date'] < start:
            line['date'] = booked
    lines.reverse()
    lines.sort(key=lambda l: l['date'])
    return {
        'bank': "Caisse d'Épargne",
        'period_start': start,
        'period_end': end,
        'opening_balance': None,
        'closing_balance': None,
        'account_number': asked.group(1) if asked else None,
        'lines': lines,
    }


def read_statement(raw: bytes) -> Dict[str, Any]:
    """Read a PDF statement. Raises StatementError for anything it cannot read.

    Every reader returns bank, period_start, period_end, opening_balance,
    closing_balance and lines. Caisse d'Épargne's also returns `sections` (the
    lines of each account that moved) and `accounts` (each account's balance on
    the statement's day, from its summary).
    """
    if not is_pdf(raw):
        raise StatementError("This is not a PDF file")
    pages = _pages(raw)
    if not pages:
        raise StatementError("The PDF has no pages")
    if _is_trade_republic(pages):
        return read_trade_republic(pages)
    if _is_caisse_epargne(pages):
        return read_caisse_epargne(pages)
    raise StatementError(
        "Only the statements of Trade Republic and Caisse d'Épargne can be read "
        "from a PDF. For other banks, download the CSV file.")
