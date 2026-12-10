// Savings goals: the types and small helpers the page and its parts share.
import { format } from "date-fns";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { envelopesAPI } from "../../services/api";
import { formatCurrency } from "../../lib/utils";
import { useAccounts } from "../../hooks/useLists";

export type Plan = {
  saved: number;
  left: number;
  percent: number | null;
  monthly: number | null;
  this_month: number;
  this_month_left: number;
  months_left: number | null;
  status: "reached" | "done" | "to_do" | "late" | "no_plan";
  /** A monthly investment: what its account is worth today, what went in
   * since the goal was created, and whether it has holdings (else: gold). */
  value?: number;
  invested_total?: number;
  has_holdings?: boolean;
};

export type Goal = {
  id: number;
  name: string;
  description: string | null;
  target_amount: number;
  current_amount: number;
  deadline: string | null;
  color: string | null;
  tags: string | null;
  is_active: number;
  owner_id: number | null;
  currency: string;
  monthly_amount: number | null;
  auto_put_aside: number;
  reminder: number;
  day: number;
  account_id: number | null;
  /** "save": money put aside; "invest": a monthly investment (2.45.0). */
  kind: "save" | "invest";
  /** Yearly growth (%) assumed for "In 20 years". */
  expected_return: number | null;
  created_at: string | null;
  plan: Plan;
  /** Where its money is kept, per account (null: no account in particular). */
  by_account: {
    account_id: number | null;
    account_name: string | null;
    amount: number;
  }[];
};

export type Entry = {
  id: number;
  amount: number;
  date: string;
  description: string;
  account_id: number | null;
  account_name: string | null;
  kind: "start" | "manual" | "auto" | "spent" | "move";
  linked_transaction: { description: string; amount: number } | null;
};

export const KIND_WORDS: Record<Entry["kind"], string> = {
  start: "Starting amount",
  manual: "",
  auto: "Monthly put-aside",
  spent: "Paid from the goal",
  move: "Moved between accounts",
};

export const today = () => format(new Date(), "yyyy-MM-dd");
export const errorText = (error: any) =>
  error?.response?.data?.detail || error?.message || "Unknown error";

export const emptyGoalForm = (currency: string, kind: "save" | "invest" = "save") => ({
  kind,
  name: "",
  target_amount: "",
  current_amount: "",
  deadline: "",
  owner_id: "",
  currency,
  monthly_amount: "",
  auto_put_aside: false,
  reminder: false,
  day: "1",
  account_id: "",
  description: "",
  color: "#4ECDC4",
  expected_return: kind === "invest" ? "5" : "",
});

export type GoalForm = ReturnType<typeof emptyGoalForm>;

/** Refreshes every list that shows a goal's money, after a change. */
export function useRefreshGoals() {
  const queryClient = useQueryClient();
  return () => {
    queryClient.invalidateQueries({ queryKey: ["envelopes"] });
    queryClient.invalidateQueries({ queryKey: ["envelope-transactions"] });
    queryClient.invalidateQueries({ queryKey: ["envelope-allocations"] });
    queryClient.invalidateQueries({ queryKey: ["active-envelopes"] });
  };
}

/** How much of each account the goals hold, and how much is still free. */
export function useAllocations() {
  return useQuery({
    queryKey: ["envelope-allocations"],
    queryFn: async () =>
      (await envelopesAPI.getAllocationsByAccount()).data.accounts,
  });
}

/** "Free on this account: €350" (2.43.1): before putting money aside there. */
export function useFreeHint() {
  const { data: allocations } = useAllocations();
  return (accountId: string, currency: string) => {
    const a = allocations?.find((x: any) => String(x.account_id) === accountId);
    return a
      ? `Free on this account: ${formatCurrency(a.available, a.currency || currency)}`
      : "Where the money is kept";
  };
}

/** The accounts kept in one currency. */
export function useAccountsIn() {
  const { data: accounts } = useAccounts();
  return (currency: string) =>
    (accounts || []).filter((a: any) => a.currency === currency);
}
