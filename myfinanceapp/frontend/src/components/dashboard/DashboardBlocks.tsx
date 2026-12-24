/**
 * The Dashboard's blocks that only show their own data. Each one fetches
 * what it needs (the cache keys are shared with the page and other pages, so
 * a key must hold the same data shape everywhere) and renders nothing when it
 * has nothing to show.
 */
import { shortMoney } from "../reports/ReviewCharts";
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { endOfMonth, format, isSameMonth, startOfMonth, subMonths } from "date-fns";
import { Area, AreaChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { budgetsAPI, envelopesAPI, investmentsAPI, reportsAPI, transactionsAPI } from "../../services/api";
import { formatCurrency, formatWhole } from "../../lib/utils";
import { sumMoney } from "../../lib/money";
import { useMonthAhead } from "./useMonthAhead";
import { useChartColors } from "../../lib/chartColors";
import { useAccounts } from "../../hooks/useLists";

export const card = "glass rounded-2xl border border-border";
const rows = "flex flex-col";
const row = "flex items-center justify-between gap-3 py-2.5 border-b border-border last:border-0 text-sm";
const blockTitle = "text-sm font-semibold text-foreground-muted";

interface BlockProps { viewDate: Date; currency: string }

function monthRange(viewDate: Date) {
  return {
    monthStart: format(startOfMonth(viewDate), "yyyy-MM-dd"),
    monthEnd: format(endOfMonth(viewDate), "yyyy-MM-dd"),
  };
}

/** The month's budgets against what was spent (also the top's). */
export function useBudgetsVsActual(viewDate: Date) {
  return useQuery({
    queryKey: ["budgets-vs-actual", viewDate.getFullYear(), viewDate.getMonth()],
    queryFn: async () => {
      const categories = (await budgetsAPI.getVsActual(viewDate.getFullYear(), viewDate.getMonth() + 1)).data.categories || [];
      return categories.map((item: any) => ({
        category_name: item.type_name, budget_amount: item.budget, spent: item.actual, ...item,
      }));
    },
  });
}

export function useSpendingByCategory(viewDate: Date) {
  const { monthStart, monthEnd } = monthRange(viewDate);
  return useQuery({
    queryKey: ["spending-by-category", monthStart, monthEnd],
    queryFn: async () => (await reportsAPI.getSpendingByCategory({ start_date: monthStart, end_date: monthEnd })).data.categories || [],
  });
}

const heading = "text-xl font-medium text-foreground";
const TILES = ["bg-tile-blue", "bg-tile-ochre", "bg-tile-teal", "bg-tile-violet"];

/** Amounts side by side, each as wide as its share. */
function ShareTiles({ items, currency, first = 0 }: {
  items: { key: string | number; name: string; amount: number; note?: string }[]; currency: string; first?: number;
}) {
  return (
    <div className="flex flex-wrap gap-1">
      {items.map((item, i) => (
        <div key={item.key} title={formatCurrency(item.amount, currency)}
             className={`${TILES[(first + i) % TILES.length]} min-w-0 basis-[120px] rounded-xl px-4 py-5 text-white`}
             style={{ flexGrow: Math.max(1, item.amount) }}>
          <div className="truncate text-[15px] font-medium">{item.name}</div>
          <div className="text-[26px] leading-tight font-semibold tabular-nums tracking-tight">{formatWhole(item.amount, currency)}</div>
          {item.note && <div className="text-sm">{item.note}</div>}
        </div>
      ))}
    </div>
  );
}

/** What was spent in categories without a monthly budget, and who spent what. */
export function OutsideBudgetsBlock({ viewDate, currency }: BlockProps) {
  const { monthStart, monthEnd } = monthRange(viewDate);
  const { data: budgets } = useBudgetsVsActual(viewDate);
  const { data: spending } = useSpendingByCategory(viewDate);
  const { data: byOwner } = useQuery({
    queryKey: ["summary-by-owner", monthStart, monthEnd],
    queryFn: async () => (await transactionsAPI.getSummaryByOwner({ start_date: monthStart, end_date: monthEnd })).data.by_owner || [],
  });
  const budgeted = new Set((budgets ?? []).filter((b: any) => b.period !== "yearly").map((b: any) => b.type_name));
  const outside = (spending ?? [])
    .filter((c: any) => (c.total ?? 0) > 0.005 && !budgeted.has(c.category))
    .sort((a: any, b: any) => b.total - a.total)
    .map((c: any) => ({ key: c.category, name: c.with_loans ? "Debt (with loans paid back)" : c.category || "Other", amount: c.total }));
  // Four at most: the small ones together.
  const shown = outside.length <= 4 ? outside
    : [...outside.slice(0, 3), { key: "rest", name: `${outside.length - 3} others`, amount: sumMoney(outside.slice(3), (c: any) => c.amount) }];
  const people = (byOwner ?? []).filter((o: any) => Math.abs(o.expense) > 0.005 || Math.abs(o.income) > 0.005);
  if (outside.length === 0 && people.length === 0) return null;
  return (
    <section aria-labelledby="out-title" className={`${card} h-full p-6 sm:p-7 flex flex-col justify-between gap-6`}>
      {outside.length > 0 && (
        <div>
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 mb-3">
            <h2 id="out-title" className={heading}>
              {formatWhole(sumMoney(outside, (c: any) => c.amount), currency)} {budgeted.size > 0 ? "outside the budgets" : "spent, by category"}
            </h2>
            <Link to="/reports" className="text-sm text-primary hover:underline">Details →</Link>
          </div>
          <ShareTiles items={shown} currency={currency} />
        </div>
      )}
      {people.length > 0 && (
        <div>
          <h2 id={outside.length > 0 ? undefined : "out-title"} className={`${heading} mb-3`}>Who spent what in {format(viewDate, "MMMM")}</h2>
          <ShareTiles currency={currency} first={2}
                      items={people.map((o: any) => ({
                        key: o.owner_id, name: o.owner_name, amount: o.expense,
                        note: o.income > 0.005 ? `${formatWhole(o.income, currency)} came in` : undefined,
                      }))} />
        </div>
      )}
    </section>
  );
}

/** The first six accounts and their balance. */
export function AccountsBlock({ currency }: Pick<BlockProps, "currency">) {
  const { data: accounts } = useAccounts();
  if (!(Array.isArray(accounts) && accounts.length > 0)) return null;
  return (
    <section aria-labelledby="acc-title" className={`${card} p-6 flex flex-col gap-2`}>
      <div className="flex items-baseline justify-between">
        <h2 id="acc-title" className={blockTitle}>Accounts</h2>
        <Link to="/accounts" className="text-sm text-primary hover:underline">See accounts →</Link>
      </div>
      <div className={rows}>
        {accounts.slice(0, 6).map((a: any) => (
          <div key={a.id} className={row}>
            <span className="truncate text-foreground">{a.name}</span>
            <span className={`tabular-nums ${(a.balance ?? 0) < 0 ? "text-error" : "text-foreground"}`}>
              {formatCurrency(a.balance ?? 0, a.currency || currency)}
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}

/** Where the money came from in the month. */
export function IncomeBlock({ viewDate, currency }: BlockProps) {
  const money = (amount: number) => formatCurrency(amount, currency);
  const { monthStart, monthEnd } = monthRange(viewDate);
  const { data: incomeByCategory } = useQuery({
    queryKey: ["income-by-category", monthStart, monthEnd],
    queryFn: async () => (await reportsAPI.getIncomeVsExpenses({ start_date: monthStart, end_date: monthEnd })).data.income_categories || [],
  });
  const incomes = (Array.isArray(incomeByCategory) ? incomeByCategory : []).filter((c: any) => (c.total ?? 0) > 0)
    .sort((a: any, b: any) => b.total - a.total);
  const topIncome = incomes.length ? incomes[0].total : 0;
  return (
  <section aria-labelledby="inc-title" className={`${card} p-6 flex flex-col gap-3`}>
    <h2 id="inc-title" className={blockTitle}>Where the money came from</h2>
    {incomes.length === 0 ? (
      <p className="text-sm text-foreground-muted">Nothing came in this month yet.</p>
    ) : (
      <div className="grid items-center gap-3 text-sm" style={{ gridTemplateColumns: "minmax(72px, 140px) minmax(0, 1fr) auto" }}>
        {incomes.slice(0, 8).map((c: any, i: number) => (
          <div key={c.category} className="contents">
            <span className="truncate text-foreground">{c.category || "Other"}</span>
            <div className="h-2 rounded-full bg-surface-hover overflow-hidden">
              <div className={`h-full rounded-full ${i === 0 ? "bg-primary" : "bg-foreground-subtle/50"}`}
                   style={{ width: `${topIncome > 0 ? Math.max(2, (c.total / topIncome) * 100) : 0}%` }} />
            </div>
            <span className="tabular-nums text-right text-foreground">{money(c.total)}</span>
          </div>
        ))}
      </div>
    )}
  </section>
  );
}

/** Money in and out, last 6 months. */
export function InOutBlock({ currency }: Pick<BlockProps, "currency">) {
  const money = (amount: number) => formatCurrency(amount, currency);
  const chart = useChartColors();
  const { data: trends } = useQuery({
    queryKey: ["spending-trends"],
    queryFn: async () => (await reportsAPI.getSpendingTrends({ months: 6 })).data.trends || [],
  });
  const inOut = useMemo(
    () => {
      const points = (Array.isArray(trends) ? trends : []).map((t: any) => ({
        month: format(new Date(`${t.date}-01T00:00:00`), "MMM"),
        in: t.total_income ?? 0,
        out: t.total_expenses ?? 0,
      }));
      // Months before the first line are empty, not a month of nothing: leave them out.
      const first = points.findIndex((p) => Math.abs(p.in) >= 0.005 || Math.abs(p.out) >= 0.005);
      return first < 0 ? [] : points.slice(first);
    },
    [trends],
  );
  if (!(inOut.length > 0)) return null;
  return (
    <section aria-labelledby="trend-title" className={`${card} p-6 flex flex-col gap-3`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="trend-title" className={blockTitle}>In and out, last 6 months</h2>
        <span className="text-sm text-foreground-muted tabular-nums">
          <span className="text-success">{money(inOut.reduce((sum, d) => sum + d.in, 0))} in</span>
          {" · "}
          <span className="text-error">{money(inOut.reduce((sum, d) => sum + d.out, 0))} out</span>
        </span>
      </div>
      <div className="h-56" role="img" aria-label="Money in and money out for each of the last 6 months">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={inOut} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            <CartesianGrid stroke={chart.grid} vertical={false} />
            <XAxis dataKey="month" tickLine={false} axisLine={false} fontSize={12} stroke={chart.grid}
                   tick={{ fill: "currentColor" }} className="text-foreground-subtle" />
            <YAxis tickLine={false} axisLine={false} fontSize={12} width={56} tick={{ fill: "currentColor" }}
                   className="text-foreground-subtle" tickFormatter={(v: number) => shortMoney(v, currency)} />
            <Tooltip separator=": " formatter={(value: number, name: string) => [money(value), name === "in" ? "Money in" : "Money out"]} />
            <Line type="monotone" dataKey="in" stroke={chart.good} strokeWidth={2} dot={false} isAnimationActive={false} />
            <Line type="monotone" dataKey="out" stroke={chart.bad} strokeWidth={2} dot={false} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </section>
  );
}

/** Each budget as a bar, with a line where the month is today. */
export function BudgetsBlock({ viewDate, currency }: BlockProps) {
  const whole = (amount: number) => formatWhole(amount, currency);
  const today = new Date();
  const isCurrentMonth = isSameMonth(viewDate, today);
  const { data: budgets } = useBudgetsVsActual(viewDate);
  const { data: ahead } = useMonthAhead(isCurrentMonth);
  const all = [...(budgets ?? [])].sort((a: any, b: any) => (b.percentage ?? 0) - (a.percentage ?? 0));
  if (all.length === 0) return null;
  const monthly = all.filter((b: any) => b.period !== "yearly");
  const gone = (today.getDate() / endOfMonth(today).getDate()) * 100;
  return (
    <section aria-labelledby="bud-title" className={`${card} h-full p-6 sm:p-7 flex flex-col gap-3`}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="bud-title" className={heading}>
          {whole(sumMoney(monthly, (b: any) => Math.max(0, b.actual || 0)))} spent in the budgets
        </h2>
        <Link to="/budgets" className="text-sm text-primary hover:underline">All budgets →</Link>
      </div>
      {isCurrentMonth && monthly.length > 0 && (
        <p className="text-sm text-foreground-muted">The line is today. Ochre goes too fast, red is over.</p>
      )}
      {/* On a phone the bar takes its own line under the name; dense puts it back between name and amount. */}
      <div className="grid grid-flow-row-dense items-center gap-x-4 sm:gap-y-2.5 grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(84px,150px)_minmax(0,1fr)_auto]">
        {all.slice(0, 10).map((b: any) => {
          const over = (b.difference ?? 0) < 0;
          const fast = !!ahead?.too_fast.includes(b.budget_id);
          return (
            <div key={b.budget_id} className="contents">
              <span className="truncate text-foreground">{b.type_name}{b.owner_name ? ` (${b.owner_name})` : ""}</span>
              <span className={`sm:col-start-3 text-right tabular-nums ${over ? "text-error" : fast ? "text-warning" : "text-foreground"}`}>
                {over ? `${whole(-b.difference)} over` : `${whole(b.difference)} left`}
                {b.period === "yearly" && <span className="block text-xs text-foreground-muted">this year</span>}
              </span>
              <span role="img" aria-label={`${Math.round(b.percentage ?? 0)}% used${fast ? ", going too fast" : ""}`}
                    title={`${formatCurrency(b.actual, currency)} of ${formatCurrency(b.budget, currency)}`}
                    className="relative block h-9 col-span-2 sm:col-span-1 sm:col-start-2">
                <span className="absolute inset-x-0 inset-y-1.5 rounded-md bg-surface-hover overflow-hidden">
                  <span className={`block h-full rounded-md ${over ? "bg-tile-red" : fast ? "bg-tile-ochre" : "bg-tile-blue"}`}
                        style={{ width: `${Math.min(100, b.percentage ?? 0)}%` }} />
                </span>
                {isCurrentMonth && b.period !== "yearly" && (
                  <span className="absolute inset-y-0 w-0.5 bg-foreground" style={{ left: `${gone}%` }} />
                )}
              </span>
            </div>
          );
        })}
      </div>
    </section>
  );
}

/** The savings goals still to reach. */
export function GoalsBlock({ currency }: Pick<BlockProps, "currency">) {
  const today = new Date();
  const { data: goals } = useQuery({
    queryKey: ["active-envelopes"],
    queryFn: async () => ((await envelopesAPI.getAll()).data.envelopes || [])
      .filter((e: any) => e.is_active && e.current_amount < e.target_amount)
      .slice(0, 5),
  });
  if (!(Array.isArray(goals) && goals.length > 0)) return null;
  return (
    <section aria-labelledby="goal-title" className={`${card} p-6 flex flex-col gap-4`}>
      <div className="flex items-baseline justify-between">
        <h2 id="goal-title" className={blockTitle}>Savings goals</h2>
        <Link to="/envelopes" className="text-sm text-primary hover:underline">All goals →</Link>
      </div>
      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {goals.map((g: any) => {
          const pct = g.target_amount > 0 ? (g.current_amount / g.target_amount) * 100 : 0;
          const m = (v: number) => formatCurrency(v, g.currency || currency);
          const daysLeft = g.deadline
            ? Math.ceil((new Date(g.deadline).getTime() - today.getTime()) / 86_400_000)
            : null;
          return (
            <div key={g.id} className="flex flex-col gap-1.5">
              <div className="flex justify-between gap-3 text-sm">
                <span className="truncate text-foreground">{g.name}</span>
                {daysLeft !== null && (
                  <span className={daysLeft > 0 ? "text-foreground-muted" : "text-error"}>
                    {daysLeft > 0 ? `${daysLeft} days left` : "Past its date"}
                  </span>
                )}
              </div>
              <div className="h-1.5 rounded-full bg-surface-hover overflow-hidden">
                <div className="h-full rounded-full bg-primary" style={{ width: `${Math.min(100, pct)}%` }} />
              </div>
              <div className="text-xs text-foreground-muted tabular-nums">
                {m(g.current_amount)} of {m(g.target_amount)} · {m(g.target_amount - g.current_amount)} to go
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

/** What you own minus debts, its change in the month and its last 12 months. */
export function NetWorthBlock({ viewDate, currency }: BlockProps) {
  const money = (amount: number) => formatCurrency(amount, currency);
  const accent = useChartColors().accent;
  const today = new Date();
  const isCurrentMonth = isSameMonth(viewDate, today);
  const { monthEnd } = monthRange(viewDate);
  const prevEnd = format(endOfMonth(subMonths(viewDate, 1)), "yyyy-MM-dd");
  const netWorthAsOf = isCurrentMonth ? format(today, "yyyy-MM-dd") : monthEnd;
  const netWorth = useQuery({
    queryKey: ["net-worth"],
    queryFn: async () => (await reportsAPI.getNetWorth()).data,
  });
  const { data: netWorthMonth } = useQuery({
    queryKey: ["net-worth-change", prevEnd, netWorthAsOf],
    queryFn: async () => (await reportsAPI.getNetWorthChange({ start_date: prevEnd, end_date: netWorthAsOf })).data,
  });
  const { data: trend } = useQuery({
    queryKey: ["net-worth-trend-dashboard"],
    queryFn: async () => (await reportsAPI.getNetWorthTrend({ months: 12 })).data.trend || [],
  });
  const netWorthNow = isCurrentMonth ? (netWorth.data?.net_worth ?? 0) : (netWorthMonth?.end_net_worth ?? 0);
  const netWorthChange: number | undefined = netWorthMonth?.change;
  const trendData = useMemo(
    () => {
      const points = (Array.isArray(trend) ? trend : []).map((p: any) => ({ month: p.month, value: p.net_worth }));
      // Months before the first account read as 0: they are not a fall, leave them out.
      const first = points.findIndex((p) => Math.abs(p.value) >= 0.005);
      return first < 0 ? [] : points.slice(first);
    },
    [trend],
  );
  return (
  <section aria-labelledby="nw-title" className={`${card} p-6 flex flex-col gap-1`}>
    <h2 id="nw-title" className="text-sm font-semibold text-foreground-muted">What you own, minus debts</h2>
    <div className="text-3xl font-semibold tabular-nums text-foreground">{money(netWorthNow)}</div>
    {netWorthChange !== undefined && (
      <div className={`text-sm ${netWorthChange >= 0 ? "text-success" : "text-error"}`}>
        {netWorthChange >= 0 ? "+" : "−"}{money(Math.abs(netWorthChange))} since the start of {format(viewDate, "MMMM")}
      </div>
    )}
    {trendData.length > 1 && (
      <div className="h-36 mt-3" role="img"
           aria-label={`Over the last 12 months, from ${money(trendData[0].value)} to ${money(trendData[trendData.length - 1].value)}`}>
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={trendData} margin={{ top: 4, right: 4, left: 4, bottom: 0 }}>
            <defs>
              <linearGradient id="nw-fill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={accent} stopOpacity={0.24} />
                <stop offset="100%" stopColor={accent} stopOpacity={0} />
              </linearGradient>
            </defs>
            <XAxis dataKey="month" hide />
            <YAxis hide domain={["dataMin", "dataMax"]} />
            <Tooltip separator=": " formatter={(value: number) => [money(value), "Net worth"]} />
            <Area type="monotone" dataKey="value" stroke={accent} strokeWidth={2}
                  fill="url(#nw-fill)" dot={false} activeDot={{ r: 4 }} isAnimationActive={false} />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    )}
    {trendData.length > 1 && (
      <div className="flex justify-between text-xs text-foreground-subtle">
        <span>{trendData[0].month}</span><span>{trendData[trendData.length - 1].month}</span>
      </div>
    )}
  </section>
  );
}

/** Where the money went in the month, top 8 categories. */
export function SpendingBlock({ viewDate, currency }: BlockProps) {
  const money = (amount: number) => formatCurrency(amount, currency);
  const { data: spending } = useSpendingByCategory(viewDate);
  const categories = (Array.isArray(spending) ? spending : [])
    .filter((c: any) => (c.total ?? 0) > 0)
    .slice(0, 8);
  const topCategory = categories.length ? Math.max(...categories.map((c: any) => c.total)) : 0;
  return (
  <section aria-labelledby="sp-title" className={`${card} p-6 flex flex-col gap-3`}>
    <div className="flex items-baseline justify-between">
      <h2 id="sp-title" className="text-sm font-semibold text-foreground-muted">Where the money went</h2>
      <Link to="/reports" className="text-sm text-primary hover:underline">Details →</Link>
    </div>
    {categories.length === 0 ? (
      <p className="text-sm text-foreground-muted">No spending this month yet.</p>
    ) : (
      // One grid for all rows: the amount column fits the widest amount, so every track ends at the same place.
      <div className="grid items-center gap-3 text-sm" style={{ gridTemplateColumns: "minmax(72px, 140px) minmax(0, 1fr) auto" }}>
      {categories.map((c: any) => (
      <div key={c.category} className="contents">
        <span className="truncate text-foreground">{c.with_loans ? "Debt (with loans paid back)" : c.category || "Other"}</span>
        <div className="h-2 rounded-full bg-surface-hover overflow-hidden">
          <div className={`h-full rounded-full ${c.total === topCategory ? "bg-primary" : "bg-foreground-subtle/50"}`}
               style={{ width: `${topCategory > 0 ? Math.max(2, (c.total / topCategory) * 100) : 0}%` }} />
        </div>
        <span className="tabular-nums text-right text-foreground">{money(c.total)}</span>
      </div>
      ))}
      </div>
    )}
  </section>
  );
}

/** The investments' value, yearly return and three largest holdings. */
export function InvestmentsBlock({ currency }: Pick<BlockProps, "currency">) {
  const money = (amount: number) => formatCurrency(amount, currency);
  const { data: yearly } = useQuery({
    queryKey: ["investments-yearly-return"],
    queryFn: async () => (await reportsAPI.getInvestmentsYearlyReturn()).data,
    staleTime: 10 * 60 * 1000,
  });
  const { data: holdings } = useQuery({
    queryKey: ["investment-holdings"],
    queryFn: async () => (await investmentsAPI.getHoldings()).data,
  });
  const holdingRows = useMemo(() => {
    const list = (holdings?.holdings || []).filter((h: any) => (h.current_value_display ?? 0) > 0);
    const total = list.reduce((sum: number, h: any) => sum + h.current_value_display, 0);
    return {
      total,
      top: [...list].sort((a: any, b: any) => b.current_value_display - a.current_value_display).slice(0, 3)
        .map((h: any) => ({ ...h, share: total > 0 ? Math.round((h.current_value_display / total) * 100) : 0 })),
    };
  }, [holdings]);
  return (
  <section aria-labelledby="inv-title" className={`${card} p-6 flex flex-wrap gap-8`}>
    <div className="flex-1 min-w-[220px]">
      <h2 id="inv-title" className="text-sm font-semibold text-foreground-muted mb-2">Investments</h2>
      <div className="text-3xl font-semibold tabular-nums text-foreground">{money(holdingRows.total)}</div>
      {yearly?.yearly_return_pct != null && (
        <>
          <div className={`text-sm mt-1 ${yearly.yearly_return_pct >= 0 ? "text-success" : "text-error"}`}>
            {yearly.yearly_return_pct >= 0 ? "Growing" : "Losing"} {Math.abs(yearly.yearly_return_pct).toLocaleString(undefined, { maximumFractionDigits: 1 })}% a year
          </div>
          <div className="text-xs text-foreground-subtle">Since {format(new Date(`${yearly.since}T00:00:00`), "MMMM yyyy")}, after what you put in yourself.</div>
        </>
      )}
      <Link to="/reports" className="inline-block mt-2 text-sm text-primary hover:underline">How they are doing →</Link>
    </div>
    <div className="flex-[3] min-w-[280px] flex flex-col">
      {holdingRows.top.length === 0 ? (
        <p className="text-sm text-foreground-muted">
          No investments yet. Add an investment account on the Accounts page, then a purchase from the Add button.
        </p>
      ) : holdingRows.top.map((h: any) => (
        <div key={h.id} className="grid items-center gap-3 py-3 border-b border-border last:border-0 text-sm"
             style={{ gridTemplateColumns: "minmax(0, 1fr) auto 3rem" }}>
          <span className="min-w-0">
            <span className="block truncate text-foreground">{h.name || h.symbol}</span>
            <span className="block text-xs text-foreground-subtle">{h.account_name}</span>
          </span>
          <span className="tabular-nums font-semibold text-foreground text-right">{money(h.current_value_display)}</span>
          <span className="tabular-nums text-foreground-muted text-right">{h.share}%</span>
        </div>
      ))}
    </div>
  </section>
  );
}
