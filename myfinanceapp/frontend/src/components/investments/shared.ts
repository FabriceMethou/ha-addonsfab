// What the Investments page and its parts share.

export const TAB_SECURITIES = "securities";
export const TAB_HOLDINGS = "holdings";
export const TAB_TRANSACTIONS = "trades";

export interface SecurityFormData {
  symbol: string;
  name: string;
  investment_type: string;
  isin: string;
  exchange: string;
  currency: string;
  sector: string;
  country: string;
  notes: string;
}

export interface HoldingFormData {
  security_id: string;
  account_id: string;
  quantity: string;
  purchase_price: string;
  purchase_date: string;
  notes: string;
}

export interface TransactionFormData {
  account_id: string;
  holding_id: string;
  transaction_type: string;
  quantity: string;
  price: string;
  transaction_date: string;
  fees: string;
  tax: string;
  notes: string;
}


const INVESTMENT_TYPE_LABELS: Record<string, string> = {
  stock: "Stock",
  etf: "ETF",
  mutual_fund: "Mutual fund",
  // Stored as "bond": a savings line with no units or market price.
  bond: "Fonds euros",
  crypto: "Crypto",
  other: "Other",
};

/** "mutual_fund" reads "Mutual fund". */
export const investmentTypeLabel = (type?: string | null): string => {
  if (!type) return "Other";
  const known = INVESTMENT_TYPE_LABELS[type.toLowerCase()];
  if (known) return known;
  const spaced = type.replace(/_/g, " ");
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
};

/** A security or holding whose name, symbol or ISIN contains the search,
 * spaces and case left out ("fr 0000 121014" finds FR0000121014). */
export const matchesSecuritySearch = (item: any, search: string): boolean => {
  const plain = (text: string) => text.toLowerCase().replace(/\s+/g, "");
  return (
    !search.trim() ||
    [item.name, item.symbol, item.isin].some((field) => plain(field || "").includes(plain(search)))
  );
};
