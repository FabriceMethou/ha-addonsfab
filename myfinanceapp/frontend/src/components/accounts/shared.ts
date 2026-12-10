// Accounts: helpers the page's windows share.
import { roundMoney } from "../../lib/money";

/** A typed balance rounded to cents (investment accounts keep their precision). */
export const formatBalanceInput = (value: string, isInvestment: boolean = false): string => {
  if (!value) return value;
  const num = parseFloat(value);
  if (isNaN(num)) return value;
  if (isInvestment) return value;
  return roundMoney(num).toString();
};

export const errorText = (error: any) =>
  error.response?.data?.detail || error.message || "Unknown error";

export const ACCOUNT_KEYS = [["accounts"], ["accounts-summary"]];
