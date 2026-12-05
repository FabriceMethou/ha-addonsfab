# Shop lookup: suggesting a category for a shop never seen before

Status: **parked, investigation done, nothing built.** Written 2026-12-05,
after 2.44.1. Paths are relative to `myfinanceapp/`.

## The problem

Phone payments (2.44.x) prefill each proposal. The category comes from
`_category()` in `app/phone_payments.py`:

1. a categorization rule for the shop (`match_category_rule`), else
2. the category the shop's earlier lines are usually filed under
   (`get_category_suggestion_by_recipient`), else
3. nothing: the row shows "to choose: use Modify".

Step 3 happens for every shop seen for the first time. The question was
whether something self-hosted could fill it in, with no Claude tokens and no
cloud service:

- **Layer 2**: a small classifier trained on our own lines (scikit-learn).
- **Layer 3**: a small local language model (Ollama), optionally with
  SearXNG web search.

And where to run it: the Home Assistant box (Beelink, AMD Ryzen 7, CPU only)
or TrueNAS with a GPU.

## What was measured

On a copy of the backup of 2026-12-05 (`backup_43`); the copy was deleted
afterwards. Expense lines with a shop name, excluding loan repayments.

- 1,160 lines, 341 distinct shops, 46 subcategories.
- New shops per month (2026): Jan 25, Feb 19, Mar 40, Apr 30, May 47, Jun 47,
  Jul 33, Aug 20, Sep 37, Oct 19, Nov 19. **About one a day.**
- Method: for each month from March, train only on earlier lines, then judge
  the first line of each shop never seen before. That is exactly the case
  history can't cover. 292 new shops were judged.

| Approach | Result on the 292 new shops |
|---|---|
| Always guess the most common subcategory (baseline) | 12% right |
| Layer 2 classifier (TF-IDF on characters + logistic regression): first guess | **15%** right |
| Layer 2: right subcategory among its first 3 | 36% |
| Layer 2: right main category | 41% |
| New shops that are a variant of a known one ("REWE City" vs "REWE") | 59 (20%) |
| For those, the known shop's category was right | 12 of 59 (20%) |

Retraining is cheap: 26 s for all 9 months on a desktop CPU.

Scripts, to measure again on a newer backup copy (never the live database):

- `app/tools/shop_lookup_classifier.py`: the layer 2 figures.
- `app/tools/shop_lookup_variants.py`: the variant figures.

## Conclusions

- **Layer 2 isn't worth building.** A new shop's name carries almost no
  meaning unless you already know what the shop is, and the classifier only
  knows our own history. Its 15% barely beats the 12% baseline. It is no use
  as a pre-filter either.
- **Fuzzy matching to a known shop isn't worth it either**: right only 20% of
  the time on variants. The same chain gets filed differently, depending on
  what was bought.
- What is missing is general knowledge ("Rossmann is a drugstore"). Only a
  language model (layer 3) brings that. That leaves **about 26 shops a month**
  for it.
- **Speed doesn't matter.** The lookup can run in the background when the
  notification arrives, and every proposal is reviewed by hand anyway.

### Where to run it

| | Home Assistant box (CPU) | TrueNAS + GPU |
|---|---|---|
| Model size | 3–4B, about 3 GB RAM | 7–14B |
| Time per shop | a few seconds | under a second |
| Accuracy | not measured yet | not measured yet; likely somewhat better on obscure names |
| Drawback | uses the box's RAM | depends on a second machine being up |

Privacy: both keep shop names at home. **SearXNG would send shop names out to
search engines**, so leave it out unless the model alone proves too weak.

## Recommended design (if built)

- A separate **Ollama** add-on or container. Nothing goes in the MyFinance
  image: no new Python dependency, just an HTTP call.
- A Settings field "Category helper address" (empty = off).
- Called only when the rule and history give nothing, and only once per new
  shop. The answer is stored so the same shop is never asked twice.
- Prompt: the shop name, the amount and currency, and **our own list of
  subcategories**. The model must answer with one of them, or "don't know".
  Anything else is ignored.
- Shown on the proposal as a suggestion with its source ("guessed"), like
  `source: 'rule' | 'history'` today. Accept still works as now. Modify
  corrects it, and the correction becomes history.
- If the helper is unreachable or slow, nothing breaks: the field stays
  "to choose".
- Tests: a fake helper, like the fake ECB. No network in tests.

## Next step when we come back

Measure layer 3 on the same 292 new shops before building anything. Only shop
names and category names go to the model, and it runs locally (the dev
machine's RTX 5080, or TrueNAS). Compare:

1. a 3–4B model on CPU (what the Home Assistant box would run), and
2. an 8–14B model on GPU (what TrueNAS would run).

This needs Ollama installed and 2–9 GB of models downloaded. **Ask first.**
Build only if the small model clearly beats layer 2's 15% / 41%. Move to
TrueNAS only if the bigger model is clearly better.
