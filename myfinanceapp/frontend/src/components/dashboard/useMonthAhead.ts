import { useQuery } from "@tanstack/react-query";
import { reportsAPI } from "../../services/api";

export interface Income {
  category: string; subcategory: string; owner_name: string | null;
  amount: number; due_date: string; late: boolean;
}

interface MonthAhead {
  month_end: string;
  days_left: number;
  currency: string;
  has_budgets: boolean;
  /** What can be spent a day once the bills are paid. */
  per_day: number;
  rest: number;
  /** How much of the bills the budgets cannot cover any more. */
  short: number;
  /** Budgets used faster than the month goes, bills aside (budget ids). */
  too_fast: number[];
  bills: { payee: string; category: string; amount: number; due_date: string; late: boolean }[];
  bills_total: number;
  income: Income[];
  /** Salaries that change too much to be guessed. */
  not_counted: Income[];
  income_total: number;
  /** Null without a bank account or cash. */
  everyday_balance: number | null;
  end_balance: number | null;
  on_track: number;
}

/** Only about the month in progress: pass false when another month is shown. */
export function useMonthAhead(currentMonth = true) {
  const { data } = useQuery({
    queryKey: ["month-ahead"],
    queryFn: async () => (await reportsAPI.getMonthAhead()).data as MonthAhead,
    enabled: currentMonth,
  });
  // A switched-off query still gives what it holds.
  return { data: currentMonth ? data : undefined };
}
