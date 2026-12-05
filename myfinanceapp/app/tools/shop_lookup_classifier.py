"""Shop lookup study (see ../../SHOP_LOOKUP.md). Run on a COPY of a backup:
  python -I app/tools/shop_lookup_classifier.py /path/to/copy/finance.db
Needs scikit-learn (not an add-on dependency).

Layer 2 on a copy: shop name -> subcategory, learnt from earlier lines,
judged on each month's shops never seen before (what history cannot do)."""
import sqlite3, sys, time
from collections import Counter
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression

c = sqlite3.connect(f"file:{sys.argv[1]}?mode=ro", uri=True)
rows = c.execute("""SELECT t.destinataire, t.transaction_date, tt.name || ' > ' || ts.name
    FROM transactions t JOIN transaction_types tt ON tt.id=t.type_id
    JOIN transaction_subtypes ts ON ts.id=t.subtype_id
    WHERE tt.category='expense' AND TRIM(COALESCE(t.destinataire,''))<>'' AND t.amount<0
      AND t.id NOT IN (SELECT transaction_id FROM debt_payments WHERE transaction_id IS NOT NULL)
    ORDER BY t.transaction_date""").fetchall()
months = sorted({d[:7] for _, d, _ in rows if d >= "2026-03"})
tot = top1 = top3 = cat1 = base = 0
t0 = time.time()
for m in months:
    train = [(s, y) for s, d, y in rows if d[:7] < m]
    seen = {s.strip().lower() for s, _ in train}
    test = [(s, y) for s, d, y in rows if d[:7] == m and s.strip().lower() not in seen]
    # one test item per new shop (its first line)
    firsts = {}
    for s, y in test:
        firsts.setdefault(s.strip().lower(), (s, y))
    test = list(firsts.values())
    if not test or len({y for _, y in train}) < 2:
        continue
    vec = TfidfVectorizer(analyzer="char_wb", ngram_range=(2, 4), lowercase=True)
    X = vec.fit_transform([s for s, _ in train])
    clf = LogisticRegression(max_iter=2000, C=5).fit(X, [y for _, y in train])
    proba = clf.predict_proba(vec.transform([s for s, _ in test]))
    common = Counter(y for _, y in train).most_common(1)[0][0]
    for (s, y), p in zip(test, proba):
        order = [clf.classes_[i] for i in p.argsort()[::-1]]
        tot += 1
        top1 += order[0] == y
        top3 += y in order[:3]
        cat1 += order[0].split(" > ")[0] == y.split(" > ")[0]
        base += common == y
print(f"new shops judged: {tot}")
print(f"right subcategory first: {top1/tot:.0%}   in the first 3: {top3/tot:.0%}   right category: {cat1/tot:.0%}")
print(f"baseline (always the most common): {base/tot:.0%}   time: {time.time()-t0:.1f}s for {len(months)} retrainings")
