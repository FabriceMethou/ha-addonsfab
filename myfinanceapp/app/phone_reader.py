"""
Reads a payment app's notification (2.44.0): what kind it is, the amount in
euros, the shop or person, and the card or security it names.

Pure text reading, no database: `read(package, title, text)` returns a dict
with `kind` and what that kind needs. The wordings are those the household's
phone collected (Trade Republic, Google Wallet); anything else is `unknown`,
shown for review as "Not understood" so no edge case is lost silently.

Kinds:
- card          "Spent €48.24 at Amazon" / "Spent NOK137.60 (€12.93) at Bunnpris"
- wallet_card   Google Wallet: title = shop, "€31.37 with Trade Republic Visa Card ••9786"
- confirm       "Please confirm an online payment…": a security check, not a payment
- transfer_out  "You have sent 1,220.00 € to Fabrice Methou"
- transfer_in   "You have received 15,000.00 € from MR FABRICE METHOU"
- savings_plan  "Your <fund> Savings Plan of €20.00 has been executed"
- saveback      "You earned and invested €15.00 in Saveback!"
- refund        "Received NOK790.00 (€72.91) from NORWEGIAN AI…" / "Received €12.00 from <shop>"
- dividend      "<company> paid a dividend of €5.50 per share today. You have received €0.95."
"""
import re
from typing import Any, Dict, Optional

TRADE_REPUBLIC = 'de.traderepublic.app'
GOOGLE_WALLET = 'com.google.android.apps.walletnfcrel'
SAMSUNG_WALLET = 'com.samsung.android.spay'

_MONEY = r'[\d][\d.,  ]*'


def money(text: str) -> Optional[float]:
    """"1,220.00" / "1.220,00" / "15,000.00" / "137.60" → a number. The last
    separator is the decimal one when two kinds appear."""
    if not text:
        return None
    # The end of a sentence ("You have received €0.95.") is not part of it.
    s = text.replace(' ', '').replace(' ', '').strip().rstrip('.,')
    if ',' in s and '.' in s:
        if s.rfind(',') > s.rfind('.'):
            s = s.replace('.', '').replace(',', '.')
        else:
            s = s.replace(',', '')
    elif ',' in s:
        # "12,93" is a decimal comma; "1,220" (three digits after) a thousands one.
        head, _, tail = s.rpartition(',')
        s = f"{head.replace(',', '')}.{tail}" if len(tail) != 3 else s.replace(',', '')
    try:
        return round(float(s), 2)
    except ValueError:
        return None


def _clean(name: str) -> str:
    """"MR   FABRICE METHOU" → "MR FABRICE METHOU"; trailing punctuation off."""
    return re.sub(r'\s+', ' ', name or '').strip().rstrip('.!')


#: Trade Republic's adverts all end with a legal warning; its card set-up
#: messages and Samsung Wallet's own ("earned 40 points", "Installing…", empty)
#: are no payment. What Samsung Wallet echoes of a payment has the card's name
#: as title, so these two titles never are one. Real wordings, 2.75.2.
_ADVERT = re.compile(r'capital at risk|investments? involves? risks?', re.IGNORECASE)
_NO_PAYMENT_TITLES = {TRADE_REPUBLIC: ('card ready to use', 'card verification'),
                      SAMSUNG_WALLET: ('samsung wallet', 'payment')}


def is_noise(package: str, title: Optional[str], text: Optional[str]) -> bool:
    """An advert or a card notice: kept out, never a payment."""
    if package == TRADE_REPUBLIC and _ADVERT.search(f"{text or ''}"):
        return True
    return (title or '').strip().lower() in _NO_PAYMENT_TITLES.get(package, ())


def read(package: str, title: Optional[str], text: Optional[str]) -> Dict[str, Any]:
    title = (title or '').strip()
    body = re.sub(r'[  ]', ' ', (text or '').strip())

    if package == GOOGLE_WALLET:
        m = re.search(rf'(?:€\s?(?P<eur>{_MONEY})|(?P<cur>[A-Z]{{3}})\s?(?P<amt>{_MONEY}))'
                      r'\s+with\s+(?P<card>.+?)\s*[•·*.]{2,}\s*(?P<last4>\d{4})', body)
        if m and title:
            amount = money(m.group('eur')) if m.group('eur') else money(m.group('amt'))
            currency = 'EUR' if m.group('eur') else m.group('cur')
            return {'kind': 'wallet_card', 'amount': amount if currency == 'EUR' else None,
                    'original': None if currency == 'EUR' else f"{currency} {money(m.group('amt')):.2f}",
                    'payee': _clean(title), 'card': f"{_clean(m.group('card'))} ••{m.group('last4')}",
                    'last4': m.group('last4')}
        return {'kind': 'unknown'}

    if package == SAMSUNG_WALLET:
        # Echo of a card payment: title = card, text "SHOP NOK 184.00". Not a
        # kind of its own: it stays `unknown` unless Trade Republic's matches it.
        m = re.match(rf'(?P<shop>.+?)\s+(?P<cur>[A-Z]{{3}})\s?(?P<amt>{_MONEY})$', body)
        if m and money(m.group('amt')) is not None:
            eur = m.group('cur') == 'EUR'
            return {'kind': 'unknown', 'payee': _clean(m.group('shop')),
                    'amount': money(m.group('amt')) if eur else None,
                    'original': None if eur else f"{m.group('cur')} {money(m.group('amt')):.2f}"}
        return {'kind': 'unknown'}

    if package != TRADE_REPUBLIC:
        return {'kind': 'unknown'}

    if title.lower().startswith('confirm payment') or body.lower().startswith('please confirm'):
        return {'kind': 'confirm'}

    m = re.match(rf'Spent\s+(?:€\s?(?P<eur>{_MONEY})|(?P<cur>[A-Z]{{3}})\s?(?P<amt>{_MONEY})'
                 rf'(?:\s*\(€\s?(?P<eur2>{_MONEY})\))?)\s+at\s+(?P<shop>.+)$', body)
    if m:
        if m.group('eur'):
            return {'kind': 'card', 'amount': money(m.group('eur')), 'original': None,
                    'payee': _clean(m.group('shop'))}
        return {'kind': 'card', 'amount': money(m.group('eur2')) if m.group('eur2') else None,
                'original': f"{m.group('cur')} {money(m.group('amt')):.2f}",
                'payee': _clean(m.group('shop'))}

    m = re.match(rf'You have sent\s+(?:€\s?(?P<amt>{_MONEY})|(?P<amt2>{_MONEY})\s*€)\s+to\s+(?P<who>.+)$', body)
    if m:
        return {'kind': 'transfer_out', 'amount': money(m.group('amt') or m.group('amt2')), 'payee': _clean(m.group('who'))}

    m = re.match(rf'You have received\s+(?:€\s?(?P<amt>{_MONEY})|(?P<amt2>{_MONEY})\s*€)\s+from\s+(?P<who>.+)$', body)
    if m:
        return {'kind': 'transfer_in', 'amount': money(m.group('amt') or m.group('amt2')), 'payee': _clean(m.group('who'))}

    # A shop paying back a card payment ("You have received" is a transfer).
    m = re.match(rf'Received\s+(?:€\s?(?P<eur>{_MONEY})|(?P<cur>[A-Z]{{3}})\s?(?P<amt>{_MONEY})'
                 rf'(?:\s*\(€\s?(?P<eur2>{_MONEY})\))?)\s+from\s+(?P<who>.+)$', body)
    if m:
        if m.group('eur'):
            return {'kind': 'refund', 'amount': money(m.group('eur')), 'original': None,
                    'payee': _clean(m.group('who'))}
        return {'kind': 'refund', 'amount': money(m.group('eur2')) if m.group('eur2') else None,
                'original': f"{m.group('cur')} {money(m.group('amt')):.2f}",
                'payee': _clean(m.group('who'))}

    m = re.match(rf'Your\s+(?P<sec>.+?)\s+Savings Plan of\s+€\s?(?P<amt>{_MONEY})\s+has been executed',
                 body, re.IGNORECASE)
    if m:
        return {'kind': 'savings_plan', 'amount': money(m.group('amt')), 'security': _clean(m.group('sec'))}

    m = re.search(rf'invested\s+€\s?(?P<amt>{_MONEY})\s+in Saveback', body, re.IGNORECASE)
    if m:
        return {'kind': 'saveback', 'amount': money(m.group('amt'))}

    m = re.match(rf'(?P<sec>.+?)\s+paid a dividend of.*?You have received\s+€\s?(?P<amt>{_MONEY})',
                 body, re.IGNORECASE | re.DOTALL)
    if m:
        return {'kind': 'dividend', 'amount': money(m.group('amt')), 'security': _clean(m.group('sec'))}

    return {'kind': 'unknown'}
