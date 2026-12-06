"""
Bank statements that are not CSV files.

Trade Republic gives its account statement ("Relevé de compte") only as a PDF.
Its text comes out of the PDF in pieces with their position on the page, so a
line is rebuilt from the columns of the table: DATE, TYPE, DESCRIPTION,
ENTRÉE D'ARGENT (money in), SORTIE D'ARGENT (money out) and SOLDE (balance).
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
from typing import Any, Dict, List, Optional, Tuple

MONTHS = {
    'janv.': 1, 'janv': 1, 'févr.': 2, 'févr': 2, 'fevr.': 2, 'mars': 3,
    'avr.': 4, 'avr': 4, 'mai': 5, 'juin': 6, 'juil.': 7, 'juil': 7,
    'août': 8, 'aout': 8, 'sept.': 9, 'sept': 9, 'oct.': 10, 'oct': 10,
    'nov.': 11, 'nov': 11, 'déc.': 12, 'déc': 12, 'dec.': 12,
}

_AMOUNT = re.compile(r'^-?[\d . \xa0]*\d,\d{2}\s*€$')
_DAY = re.compile(r'^\d{1,2}(\s|$)')
_ISIN = r'([A-Z]{2}[A-Z0-9]{9}\d)'
_COLUMNS = ('DATE', 'TYPE', 'DESCRIPTION', 'ENTRÉE', 'SORTIE', 'SOLDE')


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
                      if t.startswith(('Trade Republic Bank GmbH', 'Généré le'))), default=1e9)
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

    if typ.startswith(('impôt', 'impot')):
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
    elif typ.startswith('avoir'):
        # Card payment: the shop, without the booking reference that follows it.
        name = re.sub(r'\s+\S*\d{6,}\S*$', '', shop).strip() or shop
        out.update(kind='card', suggested_recipient=name)
    elif typ.startswith('intér') or typ.startswith('inter'):
        out['kind'] = 'interest'
    elif typ.startswith('bonus'):
        out['kind'] = 'bonus'
    return out


def read_trade_republic(pages) -> Dict[str, Any]:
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


def read_statement(raw: bytes) -> Dict[str, Any]:
    """Read a PDF statement. Raises StatementError for anything it cannot read."""
    if not is_pdf(raw):
        raise StatementError("This is not a PDF file")
    pages = _pages(raw)
    if not pages:
        raise StatementError("The PDF has no pages")
    if _is_trade_republic(pages):
        return read_trade_republic(pages)
    raise StatementError(
        "Only Trade Republic's account statement can be read from a PDF. "
        "For other banks, download the CSV file.")


def lines_balance_on(lines: List[Dict[str, Any]], day: str) -> Optional[float]:
    """The statement's balance at the end of `day`, from lines in file order."""
    balance = None
    for line in lines:
        if line['date'] <= day and line.get('balance') is not None:
            balance = line['balance']
    return balance
