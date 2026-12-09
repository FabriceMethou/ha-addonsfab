import { format } from "date-fns";
import { formatCurrency as formatCurrencyUtil } from "../../lib/utils";

/** An amount without its sign: the sign and colour are shown apart. */
export const formatCurrency = (amount: number, currency: string = "EUR") =>
  formatCurrencyUtil(Math.abs(amount), currency);

export const formatTransactionDate = (
  dateString: string | null | undefined,
): string => {
  if (!dateString) return "Invalid Date";
  try {
    const date = new Date(dateString);
    if (isNaN(date.getTime())) return "Invalid Date";
    return format(date, "MMM dd, yyyy");
  } catch {
    return "Invalid Date";
  }
};
