"""Shop lookup study (see ../../SHOP_LOOKUP.md). Run on a COPY of a backup:
  python -I app/tools/shop_lookup_variants.py /path/to/copy/finance.db

How many 'new' shops are variants of a known one (e.g. "REWE City" vs
"REWE"), and how often the closest known shop's category is right."""
import sqlite3, sys
from difflib import SequenceMatcher
c = sqlite3.connect(f"file:{sys.argv[1]}?mode=ro", uri=True)
rows = c.execute("""SELECT t.destinataire, t.transaction_date, tt.name || ' > ' || ts.name
    FROM transactions t JOIN transaction_types tt ON tt.id=t.type_id
    JOIN transaction_subtypes ts ON ts.id=t.subtype_id
    WHERE tt.category='expense' AND TRIM(COALESCE(t.destinataire,''))<>'' AND t.amount<0
      AND t.id NOT IN (SELECT transaction_id FROM debt_payments WHERE transaction_id IS NOT NULL)
    ORDER BY t.transaction_date""").fetchall()
def norm(s): return " ".join("".join(ch if ch.isalnum() else " " for ch in s.lower()).split())
known = {}
variants = right = total = 0
for s, d, y in rows:
    k = norm(s)
    if k in known:
        continue
    if d >= "2026-03":
        total += 1
        best, score = None, 0
        for kk, yy in known.items():
            first = k.split()[0] if k.split() else k
            r = SequenceMatcher(None, k, kk).ratio()
            if first and (kk.startswith(first) or k.startswith(kk.split()[0] if kk.split() else kk)):
                r = max(r, 0.85)
            if r > score:
                best, score = yy, r
        if score >= 0.8:
            variants += 1
            right += best == y
    known[k] = y
print(f"new shops: {total}; variants of a known shop: {variants} ({variants/total:.0%}); "
      f"closest known shop's category right: {right}/{variants} ({right/max(variants,1):.0%})")
print(f"left for a language model: {total-variants} ({(total-variants)/total:.0%}), about {(total-variants)/9:.0f} a month")
