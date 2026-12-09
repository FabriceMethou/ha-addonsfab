import { formatCurrency as formatCurrencyUtil, formatDate } from "../../lib/utils";

/** An amount without its sign: the sign and colour are shown apart. */
export const formatCurrency = (amount: number, currency: string = "EUR") =>
  formatCurrencyUtil(Math.abs(amount), currency);

/** The app's one date style ("7 Dec 2026"); "-" when there is none. */
export const formatTransactionDate = (dateString: string | null | undefined): string =>
  formatDate(dateString) || "-";
