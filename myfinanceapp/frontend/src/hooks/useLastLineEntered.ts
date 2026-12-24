import { useQuery } from "@tanstack/react-query";
import { differenceInCalendarDays, format } from "date-fns";
import { transactionsAPI } from "../services/api";

/** "Last line entered 3 days ago, on 21 December": the day it was typed in, not
 * the purchase's, so it says whether the budgets are up to date (2.79.0). */
export function useLastLineEntered(): string | undefined {
  const { data } = useQuery({
    queryKey: ["last-line-entered"],
    queryFn: async () => (await transactionsAPI.getLastEntered()).data.entered_at as string | null,
  });
  if (!data) return undefined;
  const entered = new Date(data);
  const days = differenceInCalendarDays(new Date(), entered);
  if (days <= 0) return "Last line entered today";
  if (days === 1) return "Last line entered yesterday";
  return `Last line entered ${days} days ago, on ${format(entered, "d MMMM")}`;
}
