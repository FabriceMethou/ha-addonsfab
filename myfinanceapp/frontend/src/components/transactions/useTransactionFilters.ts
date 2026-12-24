// Which lines the Transactions page shows: the filters being edited, the ones
// applied, and the presets other pages hand over when they open it.
import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";

const EMPTY_FILTERS = {
  account_id: "",
  owner_id: "",
  category_id: "",
  subcategory_id: "",
  start_date: "",
  end_date: "",
  recipient: "",
  // The search box: shop, note or amount.
  search: "",
  tags: "",
  flow: "",
  // "usual", "exceptional", or one occasion's key (lib/occasions.ts).
  occasion: "",
  // "all": investment trades only; a holding id: that holding's trades.
  trades: "",
};
export type TransactionFilters = typeof EMPTY_FILTERS;

/** The API's query parameters for these filters. Shared by the paginated list
 * and the summary, so both always describe the same set of transactions. */
export function filterParams(f: TransactionFilters) {
  const params: Record<string, string | boolean> = {};
  if (f.start_date) params.start_date = f.start_date;
  if (f.end_date) params.end_date = f.end_date;
  if (f.account_id) params.account_id = f.account_id;
  if (f.owner_id) params.owner_id = f.owner_id;
  if (f.category_id) params.type_id = f.category_id;
  if (f.subcategory_id) params.subtype_id = f.subcategory_id;
  if (f.recipient) params.recipient = f.recipient;
  if (f.search) params.search = f.search;
  if (f.tags) params.tags = f.tags;
  if (f.flow) params.flow = f.flow;
  if (f.occasion) params.occasion = f.occasion;
  if (f.trades === "all") params.trades_only = true;
  else if (f.trades) params.holding_id = f.trades;
  return params;
}

export function useTransactionFilters(categories: any[] | undefined) {
  const location = useLocation();
  const [pending, setPending] = useState(EMPTY_FILTERS);
  const [applied, setApplied] = useState(EMPTY_FILTERS);
  // What the search box holds; it becomes a filter once the typing pauses.
  const [search, setSearch] = useState("");
  const [showFilters, setShowFilters] = useState(false);
  const [fromReports, setFromReports] = useState(false);
  // The holding whose trades are shown, when opened from "See its trades".
  const [tradesOf, setTradesOf] = useState("");
  const [categoryName, setCategoryName] = useState<{
    category: string;
    subcategory?: string;
  } | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      const wanted = search.trim();
      const add = (f: TransactionFilters) => (f.search === wanted ? f : { ...f, search: wanted });
      setPending(add);
      setApplied(add);
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  // A preset handed over by Reports, Recipients, a dashboard card, a budget or a holding.
  useEffect(() => {
    const preset = (location.state as any)?.presetFilters;
    if (!preset) return;
    const filters = {
      ...EMPTY_FILTERS,
      start_date: preset.start_date || "",
      end_date: preset.end_date || "",
      recipient: preset.recipient || "",
      flow: preset.flow || "",
      owner_id: preset.owner_id ? String(preset.owner_id) : "",
      occasion: preset.occasion || "",
      trades: preset.holding_id ? String(preset.holding_id) : "",
    };
    if (preset.holding_id) setTradesOf(preset.holding_name || "this holding");
    setPending(filters);
    setApplied(filters);
    // A dashboard card's banner explains the filter; keep the list in view.
    setShowFilters(!preset.flow);
    // The Recipients page and the dashboard cards explain their own preset.
    setFromReports(!preset.recipient && !preset.flow && !preset.holding_id && !preset.from_budget);
    if (preset.category_name)
      setCategoryName({ category: preset.category_name, subcategory: preset.subcategory_name });
    // Clear state so back-navigation doesn't re-apply
    window.history.replaceState({}, document.title);
    // Mount-only on purpose: the preset is used once, then erased from history.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A preset names its category: find its id once the categories are loaded.
  useEffect(() => {
    if (!categoryName || !categories) return;
    const cat = categories.find((c: any) => c.name === categoryName.category);
    if (cat) {
      const sub = categoryName.subcategory
        ? cat.subtypes?.find((s: any) => s.name === categoryName.subcategory)
        : undefined;
      const resolved = {
        category_id: cat.id.toString(),
        subcategory_id: sub ? sub.id.toString() : "",
      };
      setPending((prev) => ({ ...prev, ...resolved }));
      setApplied((prev) => ({ ...prev, ...resolved }));
    }
    setCategoryName(null);
  }, [categoryName, categories]);

  return {
    pending,
    setPending,
    applied,
    search,
    setSearch,
    showFilters,
    setShowFilters,
    fromReports,
    tradesOf,
    hasUnappliedChanges: JSON.stringify(pending) !== JSON.stringify(applied),
    apply: () => setApplied({ ...pending }),
    clear: () => {
      setSearch("");
      setPending(EMPTY_FILTERS);
      setApplied(EMPTY_FILTERS);
      setFromReports(false);
    },
    setFlow: (flow: string) => {
      setPending((f) => ({ ...f, flow }));
      setApplied((f) => ({ ...f, flow }));
    },
  };
}
