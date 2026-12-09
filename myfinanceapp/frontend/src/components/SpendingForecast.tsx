/**
 * The spending forecast in the new look (2.51.0): the classic dashboard's
 * "Spending Prediction", every figure kept, written to DESIGN.md.
 *
 * The month in progress: what it will likely end at, then next month's
 * forecast and what it is made of. A past month: its forecast against what
 * was really spent. Same query and cache key as the classic dashboard.
 */
import { useQuery } from "@tanstack/react-query";
import { format, isSameMonth } from "date-fns";
import { reportsAPI } from "../services/api";
import { formatCurrency } from "../lib/utils";

/** "2026-10" → "October 2026". */
const monthName = (month: string) => format(new Date(`${month}-01T00:00:00`), "MMMM yyyy");

/** 1 → "1st", 22 → "22nd". */
function ordinal(day: number): string {
  const suffix =
    day % 100 >= 11 && day % 100 <= 13
      ? "th"
      : ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[day % 10] ?? "th";
  return `${day}${suffix}`;
}

/** A past month asks for the review of its forecast; this month for the forecast. */
export function useSpendingForecast(viewDate: Date) {
  const today = new Date();
  const reviewMonth = !isSameMonth(viewDate, today) && viewDate < today ? format(viewDate, "yyyy-MM") : undefined;
  const query = useQuery({
    queryKey: ["spending-prediction", reviewMonth ?? "current"],
    queryFn: async () => (await reportsAPI.getSpendingPrediction(1, reviewMonth)).data,
  });
  return { ...query, reviewMonth };
}

const bar = "h-1.5 rounded-full bg-surface-hover overflow-hidden";
const sectionTitle = "text-sm font-medium text-foreground-muted mb-2";

export default function SpendingForecast({ viewDate, currency, className = "" }: {
  viewDate: Date; currency: string; className?: string;
}) {
  const { data, reviewMonth } = useSpendingForecast(viewDate);
  const p = data?.prediction;
  const review = data?.review;
  if (!p) return null;
  const money = (amount: number) => formatCurrency(amount, currency);

  // A past month: how close the forecast came.
  if (reviewMonth) {
    return (
      <section aria-labelledby="fc-title" className={`flex flex-col gap-3 ${className}`}>
        <h2 id="fc-title" className="text-sm font-semibold text-foreground-muted">Spending forecast</h2>
        {review ? (
          <>
            <div className="text-sm text-foreground-muted">{monthName(review.month)}: what was spent, against the forecast</div>
            <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
              <span className="text-3xl font-semibold tabular-nums text-foreground">{money(review.actual)}</span>
              <span className="text-sm text-foreground-muted">
                forecast {money(review.predicted)} ·{" "}
                <span className={Math.abs(review.difference) <= 0.1 * Math.max(review.predicted, 1) ? "text-success" : "text-warning"}>
                  {money(Math.abs(review.difference))} {review.difference >= 0 ? "more" : "less"} than forecast
                </span>
              </span>
            </div>
            <div className="flex flex-col">
              {review.categories.slice(0, 8).map((c: any) => (
                <div key={c.category} className="grid items-center gap-3 py-2 border-b border-border last:border-0 text-sm"
                     style={{ gridTemplateColumns: "minmax(0, 1fr) auto auto" }}>
                  <span className="truncate text-foreground">{c.category}</span>
                  <span className="tabular-nums text-foreground-muted text-right">forecast {money(c.predicted)}</span>
                  <span className="tabular-nums text-foreground text-right w-28">{money(c.actual)}</span>
                </div>
              ))}
            </div>
          </>
        ) : (
          <p className="text-sm text-foreground-muted">
            Not enough history before {format(viewDate, "MMMM yyyy")} to compare its forecast.
          </p>
        )}
      </section>
    );
  }

  const now = p.this_month;
  const budgets = p.budget_comparison?.has_budget ? p.budget_comparison : null;
  const seasonal = p.seasonal_factor && Math.abs(p.seasonal_factor - 1) >= 0.01
    ? ` (${p.seasonal_factor > 1 ? "+" : "−"}${Math.round(Math.abs(p.seasonal_factor - 1) * 100)}% for the season)`
    : "";
  const trendText = p.trend === "increasing"
    ? `Spending is up ${Math.round((p.trend_change || 0) * 100)}% over the last 3 months`
    : p.trend === "decreasing"
      ? `Spending is down ${Math.round(Math.abs(p.trend_change || 0) * 100)}% over the last 3 months`
      : "Spending is steady over the last 3 months";

  return (
    <section aria-labelledby="fc-title" className={`flex flex-col gap-6 ${className}`}>
      {/* The month in progress */}
      {now && (
        <div className="flex flex-col gap-2">
          <h2 id="fc-title" className="text-sm font-semibold text-foreground-muted">
            Likely spent by the end of {format(new Date(`${now.month}-01T00:00:00`), "MMMM")}
          </h2>
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <span className="text-3xl font-semibold tabular-nums text-foreground">{money(now.projected)}</span>
            {now.range && (
              <span className="text-sm text-foreground-muted">likely between {money(now.range.low)} and {money(now.range.high)}</span>
            )}
          </div>
          <div className="flex justify-between gap-3 text-sm">
            <span className="text-foreground"><span className="font-semibold tabular-nums">{money(now.spent)}</span> spent so far</span>
            <span className="text-foreground-muted">{now.days_left} day{now.days_left !== 1 ? "s" : ""} left</span>
          </div>
          <div className={bar} role="img" aria-label={`${money(now.spent)} spent of ${money(now.projected)} expected`}>
            <div className="h-full rounded-full bg-primary"
                 style={{ width: `${now.projected > 0 ? Math.min(100, (now.spent / now.projected) * 100) : 0}%` }} />
          </div>
          {now.bills_remaining?.length > 0 && (
            <p className="text-xs text-foreground-muted">
              Still to come: {now.bills_remaining.map((b: any) => `${b.payee} ${money(b.amount)} (usually on the ${ordinal(b.day)})`).join(" · ")}
            </p>
          )}
          {p.loans?.this_month_remaining?.length > 0 && (
            <p className="text-xs text-foreground-muted">
              Loans still to pay this month:{" "}
              {p.loans.this_month_remaining
                .map((b: any) => `${b.payee} ${money(b.amount)} (${b.late ? "due already" : `on the ${ordinal(Number(b.due_date.slice(8, 10)))}`})`)
                .join(" · ")}
            </p>
          )}
        </div>
      )}

      {/* Budgets: this month's spending so far and expected, next month's forecast */}
      {budgets && (
        <div>
          <h3 className={sectionTitle}>Budgets</h3>
          <div className="flex flex-col">
            {budgets.categories.map((c: any) => (
              <div key={c.label} className="py-2.5 border-b border-border last:border-0 text-sm">
                <div className="flex justify-between gap-3">
                  <span className="text-foreground">{c.label}</span>
                  <span className="tabular-nums text-foreground-muted">budget {money(c.budget)}</span>
                </div>
                <div className={`mt-1 ${c.this_month_over ? "text-warning" : "text-foreground-muted"}`}>
                  {monthName(budgets.this_month)}: {money(c.this_month_spent)} spent, {money(c.this_month_projected)} expected by the end
                  {c.this_month_over ? ` (${money(c.this_month_projected - c.budget)} over)` : ", within budget"}
                </div>
                <div className="text-xs text-foreground-subtle mt-0.5">
                  {monthName(budgets.target_month)} forecast {money(c.predicted)}
                  {c.over ? `, over by ${money(c.difference)}` : ", within budget"}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Next month */}
      <div className="flex flex-col gap-4 pt-5 border-t border-border">
        <div className="flex flex-col gap-1">
          <h3 className="text-sm font-medium text-foreground-muted">
            {p.target_month ? `${monthName(p.target_month)} forecast` : "Next month's forecast"}
          </h3>
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <span className="text-2xl font-semibold tabular-nums text-foreground">{money(p.predicted || 0)}</span>
            {p.range && <span className="text-sm text-foreground-muted">likely between {money(p.range.low)} and {money(p.range.high)}</span>}
          </div>
          {p.loans?.next_month > 0 && (
            <p className="text-sm text-foreground-muted">
              Plus {money(p.loans.next_month)} of loan payments (not spending: it pays back what you owe)
            </p>
          )}
          <p className="text-sm text-foreground-muted">{trendText}</p>
          <p className="text-sm text-foreground-muted"
             title={p.accuracy?.months?.map((m: any) => `${monthName(m.month)}: forecast ${money(m.predicted)}, spent ${money(m.actual)}`).join("\n")}>
            {p.accuracy
              ? <>Usually right to within <span className={(p.accuracy.typical_error_pct ?? 1) <= 0.1 ? "text-success" : "text-warning"}>
                  {money(p.accuracy.typical_error)}{p.accuracy.typical_error_pct != null && ` (${Math.round(p.accuracy.typical_error_pct * 100)}%)`}
                </span></>
              : "Not enough history yet to say how close the forecast gets"}
          </p>
        </div>

        {(p.recurring_total > 0 || p.non_recurring_total > 0) && (
          <div className="grid grid-cols-2 gap-4">
            <div>
              <div className="text-sm text-foreground-muted">Bills</div>
              <div className="text-lg font-semibold tabular-nums text-foreground">{money(p.recurring_total || 0)}</div>
            </div>
            <div>
              <div className="text-sm text-foreground-muted">Everything else{seasonal}</div>
              <div className="text-lg font-semibold tabular-nums text-foreground">{money(p.non_recurring_total || 0)}</div>
            </div>
          </div>
        )}

        {p.upcoming_bills?.length > 0 && (
          <div>
            <h3 className={sectionTitle}>Bills expected</h3>
            <div className="flex flex-col">
              {p.upcoming_bills.map((b: any) => (
                <div key={`${b.payee}-${b.category}`} className="grid items-center gap-3 py-2 border-b border-border last:border-0 text-sm"
                     style={{ gridTemplateColumns: "3rem minmax(0, 1fr) auto" }}>
                  <span className="tabular-nums text-foreground-muted">{ordinal(b.day)}</span>
                  <span className="truncate text-foreground">
                    {b.payee}<span className="text-foreground-muted"> · {b.category}{b.kind !== "monthly" ? ` · ${b.kind}` : ""}</span>
                  </span>
                  <span className="tabular-nums text-right text-foreground">{money(b.amount)}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {p.category_breakdown?.length > 0 && (
          <div>
            <h3 className={sectionTitle}>By category</h3>
            <div className="grid items-center gap-x-3 gap-y-2 text-sm" style={{ gridTemplateColumns: "minmax(72px, 140px) minmax(0, 1fr) auto" }}>
              {p.category_breakdown.slice(0, 6).map((c: any, i: number) => (
                <div key={c.category} className="contents">
                  <span className="truncate text-foreground">{c.category}</span>
                  <div className={bar}>
                    <div className={`h-full rounded-full ${i === 0 ? "bg-primary" : "bg-foreground-subtle/50"}`}
                         style={{ width: `${p.predicted > 0 ? Math.min(100, (c.predicted / p.predicted) * 100) : 0}%` }} />
                  </div>
                  <span className="tabular-nums text-right text-foreground">{money(c.predicted)}</span>
                  {(c.recurring_amount > 0 && c.non_recurring_amount > 0) || (c.is_recurring && c.non_recurring_amount === 0) ? (
                    <span className="col-start-2 col-span-2 -mt-1 text-xs text-foreground-subtle">
                      {c.non_recurring_amount === 0 ? "all bills" : `${money(c.recurring_amount)} bills + ${money(c.non_recurring_amount)} everything else`}
                    </span>
                  ) : null}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
