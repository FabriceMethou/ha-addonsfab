/**
 * The dashboard in the new look (2.32.0), from the approved mockup.
 *
 * One answer first (what is left in this month's budgets), then what needs a
 * look, the month in numbers, net worth, where the money went and the
 * investments. Each block can be hidden or moved ("Edit dashboard"), per
 * person, on this browser. Blocks that need features not built yet (bills to
 * come, payments to check, the yearly return) are left out until they exist.
 *
 * It reads the same queries as the classic DashboardPage, so both share the
 * cache; the classic page is unchanged.
 */
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "react-router-dom";
import { addMonths, endOfMonth, format, isSameMonth, startOfMonth, subMonths } from "date-fns";
import { Area, AreaChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ArrowDown, ArrowUp, CheckCircle2, ChevronLeft, ChevronRight, Eye, EyeOff, SlidersHorizontal } from "lucide-react";
import {
  accountsAPI, budgetsAPI, envelopesAPI, investmentsAPI, reportsAPI, settingsAPI, transactionsAPI,
} from "../services/api";
import { DashboardSkeleton } from "../components/shadcn";
import QueryError from "../components/QueryError";
import UpcomingBills, { useUpcomingBills } from "../components/UpcomingBills";
import MonthClose, { showsMonthClose, useMonthClose } from "../components/MonthClose";
import SpendingForecast, { useSpendingForecast } from "../components/SpendingForecast";
import { formatCurrency } from "../lib/utils";
import { subtractMoney } from "../lib/money";
import { useAuth } from "../contexts/AuthContext";
import { useAppearance } from "../contexts/AppearanceContext";

/** The accent of styles/new-look.css (--n-primary): SVG attributes cannot read CSS variables. */
const CHART_ACCENT = { light: "rgb(58, 95, 192)", dark: "rgb(155, 188, 243)" };
/** Money in and money out in charts (--n-good / --n-bad), the household's colour rule. */
const CHART_GOOD = { light: "rgb(42, 125, 93)", dark: "rgb(122, 207, 164)" };
const CHART_BAD = { light: "rgb(181, 71, 60)", dark: "rgb(238, 154, 146)" };
const CHART_GRID = { light: "rgba(15, 23, 42, 0.08)", dark: "rgba(255, 255, 255, 0.08)" };

type BlockId = "attention" | "close" | "bills" | "month" | "owners" | "networth" | "accounts" | "spending" | "income"
  | "trend" | "budgets" | "forecast" | "goals" | "investments";
const BLOCKS: { id: BlockId; label: string }[] = [
  { id: "attention", label: "Budgets nearly used or over" },
  { id: "close", label: "Close last month" },
  { id: "bills", label: "Bills coming up" },
  { id: "month", label: "This month" },
  { id: "owners", label: "Who spent what" },
  { id: "networth", label: "What you own, minus debts" },
  { id: "accounts", label: "Accounts" },
  { id: "spending", label: "Where the money went" },
  { id: "income", label: "Where the money came from" },
  { id: "trend", label: "In and out, last 6 months" },
  { id: "budgets", label: "Budgets" },
  { id: "forecast", label: "Spending forecast" },
  { id: "goals", label: "Savings goals" },
  { id: "investments", label: "Investments" },
];

interface Layout { order: BlockId[]; hidden: BlockId[] }
const DEFAULT_LAYOUT: Layout = { order: BLOCKS.map((b) => b.id), hidden: [] };

function readLayout(key: string): Layout {
  try {
    const saved = JSON.parse(localStorage.getItem(key) || "null");
    if (saved && Array.isArray(saved.order) && Array.isArray(saved.hidden)) {
      const known = BLOCKS.map((b) => b.id);
      const order = saved.order.filter((id: BlockId) => known.includes(id));
      // A block added in a later version shows up at the end.
      known.forEach((id) => { if (!order.includes(id)) order.push(id); });
      return { order, hidden: saved.hidden.filter((id: BlockId) => known.includes(id)) };
    }
  } catch {
    // the default layout
  }
  return DEFAULT_LAYOUT;
}

const card = "glass rounded-2xl border border-border";

export default function DashboardNewPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { resolvedTheme } = useAppearance();
  const accent = CHART_ACCENT[resolvedTheme];
  const today = new Date();
  const [viewDate, setViewDate] = useState(today);
  const isCurrentMonth = isSameMonth(viewDate, today);
  const monthStart = format(startOfMonth(viewDate), "yyyy-MM-dd");
  const monthEnd = format(endOfMonth(viewDate), "yyyy-MM-dd");
  const previous = subMonths(viewDate, 1);
  const prevStart = format(startOfMonth(previous), "yyyy-MM-dd");
  const prevEnd = format(endOfMonth(previous), "yyyy-MM-dd");
  const netWorthAsOf = isCurrentMonth ? format(today, "yyyy-MM-dd") : monthEnd;

  const layoutKey = `dashboard-layout:${user?.username ?? ""}`;
  const [layout, setLayout] = useState<Layout>(() => readLayout(layoutKey));
  const [editing, setEditing] = useState(false);
  const saveLayout = (next: Layout) => {
    setLayout(next);
    try { localStorage.setItem(layoutKey, JSON.stringify(next)); } catch { /* this visit only */ }
  };

  // ── Data: the same queries (and cache keys) as the classic dashboard ──────
  const { data: settings } = useQuery({
    queryKey: ["settings"],
    queryFn: async () => (await settingsAPI.getAll()).data.settings || {},
  });
  const currency = settings?.display_currency || "EUR";
  const money = (amount: number) => formatCurrency(amount, currency);

  const summary = useQuery({
    queryKey: ["transactions-summary", monthStart, monthEnd],
    queryFn: async () => (await transactionsAPI.getSummary({ start_date: monthStart, end_date: monthEnd })).data,
  });
  const { data: prevSummary } = useQuery({
    queryKey: ["transactions-summary-previous", prevStart, prevEnd],
    queryFn: async () => (await transactionsAPI.getSummary({ start_date: prevStart, end_date: prevEnd })).data,
  });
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
  const { data: spending } = useQuery({
    queryKey: ["spending-by-category", monthStart, monthEnd],
    queryFn: async () => (await reportsAPI.getSpendingByCategory({ start_date: monthStart, end_date: monthEnd })).data.categories || [],
  });
  const { data: budgets } = useQuery({
    queryKey: ["budgets-vs-actual", viewDate.getFullYear(), viewDate.getMonth()],
    queryFn: async () => {
      const categories = (await budgetsAPI.getVsActual(viewDate.getFullYear(), viewDate.getMonth() + 1)).data.categories || [];
      return categories.map((item: any) => ({
        category_name: item.type_name, budget_amount: item.budget, spent: item.actual, ...item,
      }));
    },
  });
  const { data: invested } = useQuery({
    queryKey: ["monthly-investments", monthStart, monthEnd],
    queryFn: async () => (await investmentsAPI.getMonthly({ start_date: monthStart, end_date: monthEnd })).data,
  });
  const { data: prevInvested } = useQuery({
    queryKey: ["monthly-investments-previous", prevStart, prevEnd],
    queryFn: async () => (await investmentsAPI.getMonthly({ start_date: prevStart, end_date: prevEnd })).data,
  });
  const { data: yearly } = useQuery({
    queryKey: ["investments-yearly-return"],
    queryFn: async () => (await reportsAPI.getInvestmentsYearlyReturn()).data,
    staleTime: 10 * 60 * 1000,
  });
  const { data: holdings } = useQuery({
    queryKey: ["investment-holdings"],
    queryFn: async () => (await investmentsAPI.getHoldings()).data,
  });

  const { data: byOwner } = useQuery({
    queryKey: ["summary-by-owner", monthStart, monthEnd],
    queryFn: async () => (await transactionsAPI.getSummaryByOwner({ start_date: monthStart, end_date: monthEnd })).data.by_owner || [],
  });
  const { data: accounts } = useQuery({
    queryKey: ["accounts"],
    queryFn: async () => (await accountsAPI.getAll()).data.accounts || [],
    staleTime: 30 * 60 * 1000,
  });
  const { data: incomeByCategory } = useQuery({
    queryKey: ["income-by-category", monthStart, monthEnd],
    queryFn: async () => (await reportsAPI.getIncomeVsExpenses({ start_date: monthStart, end_date: monthEnd })).data.income_categories || [],
  });
  const { data: trends } = useQuery({
    queryKey: ["spending-trends"],
    queryFn: async () => (await reportsAPI.getSpendingTrends({ months: 6 })).data.trends || [],
  });
  const { data: goals } = useQuery({
    queryKey: ["active-envelopes"],
    queryFn: async () => ((await envelopesAPI.getAll()).data.envelopes || [])
      .filter((e: any) => e.is_active && e.current_amount < e.target_amount)
      .slice(0, 5),
  });
  const { data: forecast } = useSpendingForecast(viewDate);

  const showTransactions = (flow: string) =>
    navigate("/transactions", { state: { presetFilters: { start_date: monthStart, end_date: monthEnd, flow } } });

  // ── Figures ───────────────────────────────────────────────────────────────
  const monthly = useMemo(
    () => (Array.isArray(budgets) ? budgets : []).filter((b: any) => b.period !== "yearly"),
    [budgets],
  );
  const budgeted = monthly.reduce((sum: number, b: any) => sum + (b.budget || 0), 0);
  const spentInBudgets = monthly.reduce((sum: number, b: any) => sum + Math.max(0, b.actual || 0), 0);
  const leftInBudgets = subtractMoney(budgeted, spentInBudgets);
  const spentPct = budgeted > 0 ? Math.min(100, (spentInBudgets / budgeted) * 100) : 0;

  const { data: bills } = useUpcomingBills();
  const { data: monthClose } = useMonthClose();
  const monthKey = format(today, "yyyy-MM");
  const billsThisMonth = (bills?.soon || [])
    .filter((b) => b.due_date.startsWith(monthKey))
    .reduce((sum, b) => sum + b.amount, 0);

  const nearlyUsed = (Array.isArray(budgets) ? budgets : [])
    .filter((b: any) => (b.percentage ?? 0) >= 80)
    .sort((a: any, b: any) => (b.percentage ?? 0) - (a.percentage ?? 0))
    .slice(0, 4);

  const income = summary.data?.total_income ?? 0;
  const spent = summary.data?.total_expense ?? 0;
  const saved = subtractMoney(income, spent);
  const prevIncome = prevSummary?.total_income ?? 0;
  const prevSpent = prevSummary?.total_expense ?? 0;
  const investedNow = invested?.total_invested ?? 0;
  const investedBefore = prevInvested?.total_invested ?? 0;
  // Paid back on loans (2.43.0): it left the accounts without being spent.
  const repaidNow = invested?.loan_capital_repaid ?? 0;
  const repaidBefore = prevInvested?.loan_capital_repaid ?? 0;
  const prevName = format(previous, "MMMM");
  // Investing is one use of what was saved; net of sales, so swapping funds is not new money.
  const netInvested = invested?.net_invested ?? investedNow;
  const takenOut = subtractMoney(investedNow, netInvested);
  const keptInCash = subtractMoney(subtractMoney(saved, netInvested), repaidNow);
  const fromCashYouHad = Math.max(0, -keptInCash);
  const savingsWent =
    (netInvested < 0
      ? `Took ${money(-netInvested)} out of investments, kept ${money(keptInCash)} in cash`
      : fromCashYouHad > 0
        ? saved > 0
          ? `Invested ${money(netInvested)}: ${money(saved)} saved this month and ${money(fromCashYouHad)} you already had`
          : `Invested ${money(netInvested)} from money you already had`
        : netInvested > 0.005
          ? `Invested ${money(netInvested)}, kept ${money(keptInCash)} in cash`
          : `Kept ${money(keptInCash)} in cash`)
    + (takenOut > 0.005 && netInvested >= 0 ? ` (after ${money(takenOut)} sold or taken out)` : "");

  const compare = (now: number, before: number, moreIsGood: boolean) => {
    // A month in progress against a whole month says nothing yet ("−100%" on
    // the 2nd): show last month's figure as a reference instead.
    if (isCurrentMonth) return { text: `All of ${prevName}: ${money(before)}`, tone: "muted" };
    const diff = subtractMoney(now, before);
    if (Math.abs(diff) < 0.005) return { text: `Same as ${prevName}`, tone: "muted" };
    const more = diff > 0;
    return {
      text: `${money(Math.abs(diff))} ${more ? "more" : "less"} than ${prevName}`,
      tone: more === moreIsGood ? "good" : "muted",
    };
  };

  const netWorthNow = isCurrentMonth ? (netWorth.data?.net_worth ?? 0) : (netWorthMonth?.end_net_worth ?? 0);
  const netWorthChange: number | undefined = netWorthMonth?.change;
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
  const trendData = useMemo(
    () => {
      const points = (Array.isArray(trend) ? trend : []).map((p: any) => ({ month: p.month, value: p.net_worth }));
      // Months before the first account read as 0: they are not a fall, leave them out.
      const first = points.findIndex((p) => Math.abs(p.value) >= 0.005);
      return first < 0 ? [] : points.slice(first);
    },
    [trend],
  );

  const categories = (Array.isArray(spending) ? spending : [])
    .filter((c: any) => (c.total ?? 0) > 0)
    .slice(0, 8);
  const topCategory = categories.length ? Math.max(...categories.map((c: any) => c.total)) : 0;

  const holdingRows = useMemo(() => {
    const list = (holdings?.holdings || []).filter((h: any) => (h.current_value_display ?? 0) > 0);
    const total = list.reduce((sum: number, h: any) => sum + h.current_value_display, 0);
    return {
      total,
      top: [...list].sort((a: any, b: any) => b.current_value_display - a.current_value_display).slice(0, 3)
        .map((h: any) => ({ ...h, share: total > 0 ? Math.round((h.current_value_display / total) * 100) : 0 })),
    };
  }, [holdings]);

  if (summary.isLoading || netWorth.isLoading) return <DashboardSkeleton />;
  if (summary.isError || netWorth.isError) {
    return <QueryError message="The dashboard could not load. Please try again." onRetry={() => window.location.reload()} />;
  }

  // ── Blocks ────────────────────────────────────────────────────────────────
  const tone = (t: string) => (t === "good" ? "text-success" : "text-foreground-muted");

  // ── Blocks from the classic dashboard (2.51.0) ────────────────────────────
  const rows = "flex flex-col";
  const row = "flex items-center justify-between gap-3 py-2.5 border-b border-border last:border-0 text-sm";
  const blockTitle = "text-sm font-semibold text-foreground-muted";
  const incomes = (Array.isArray(incomeByCategory) ? incomeByCategory : []).filter((c: any) => (c.total ?? 0) > 0)
    .sort((a: any, b: any) => b.total - a.total);
  const topIncome = incomes.length ? incomes[0].total : 0;
  const budgetRows = (Array.isArray(budgets) ? budgets : []).slice(0, 10);
  const overCount = budgetRows.filter((b: any) => (b.difference ?? 0) < 0).length;

  const fromClassic = {
    owners: Array.isArray(byOwner) && byOwner.length > 0 ? (
      <section aria-labelledby="own-title" className={`${card} p-6 flex flex-col gap-2`}>
        <h2 id="own-title" className={blockTitle}>Who spent what in {format(viewDate, "MMMM")}</h2>
        <div className={rows}>
          {byOwner.map((o: any) => (
            <div key={o.owner_id} className={row}>
              <span className="text-foreground">{o.owner_name}</span>
              <span className="flex gap-6 tabular-nums">
                <span className="text-success">{money(o.income)} in</span>
                <span className="text-foreground w-32 text-right">{money(o.expense)} spent</span>
              </span>
            </div>
          ))}
        </div>
      </section>
    ) : null,
    accounts: Array.isArray(accounts) && accounts.length > 0 ? (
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
    ) : null,
    income: (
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
    ),
    trend: inOut.length > 0 ? (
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
              <CartesianGrid stroke={CHART_GRID[resolvedTheme]} vertical={false} />
              <XAxis dataKey="month" tickLine={false} axisLine={false} fontSize={12} stroke={CHART_GRID[resolvedTheme]}
                     tick={{ fill: "currentColor" }} className="text-foreground-subtle" />
              <YAxis tickLine={false} axisLine={false} fontSize={12} width={44} tick={{ fill: "currentColor" }}
                     className="text-foreground-subtle" tickFormatter={(v: number) => `${Math.round(v / 1000)}k`} />
              <Tooltip separator=": " formatter={(value: number, name: string) => [money(value), name === "in" ? "Money in" : "Money out"]} />
              <Line type="monotone" dataKey="in" stroke={CHART_GOOD[resolvedTheme]} strokeWidth={2} dot={false} isAnimationActive={false} />
              <Line type="monotone" dataKey="out" stroke={CHART_BAD[resolvedTheme]} strokeWidth={2} dot={false} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </section>
    ) : null,
    budgets: budgetRows.length > 0 ? (
      <section aria-labelledby="bud-title" className={`${card} p-6 flex flex-col gap-3`}>
        <div className="flex items-baseline justify-between gap-3">
          <h2 id="bud-title" className={blockTitle}>Budgets in {format(viewDate, "MMMM")}{isCurrentMonth ? " so far" : ""}</h2>
          <Link to="/budgets" className="text-sm text-primary hover:underline">All budgets →</Link>
        </div>
        <p className={`text-sm ${overCount > 0 ? "text-error" : "text-success"}`}>
          {overCount > 0 ? `${overCount} of ${budgetRows.length} over budget` : `All ${budgetRows.length} within budget`}
        </p>
        <div className="flex flex-col gap-3">
          {budgetRows.map((b: any) => {
            const over = (b.difference ?? 0) < 0;
            return (
              <div key={b.budget_id} className="flex flex-col gap-1.5 text-sm">
                <div className="flex justify-between gap-3">
                  <span className="truncate text-foreground">{b.type_name}{b.owner_name ? ` (${b.owner_name})` : ""}</span>
                  <span className={`tabular-nums ${over ? "text-error" : "text-foreground-muted"}`}>
                    {money(b.actual)} of {money(b.budget)}
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-surface-hover overflow-hidden" role="img"
                     aria-label={`${Math.round(b.percentage ?? 0)}% used`}>
                  <div className={`h-full rounded-full ${over ? "bg-error" : "bg-primary"}`}
                       style={{ width: `${Math.min(100, b.percentage ?? 0)}%` }} />
                </div>
              </div>
            );
          })}
        </div>
      </section>
    ) : null,
    forecast: forecast?.prediction ? <SpendingForecast viewDate={viewDate} currency={currency} className={`${card} p-6`} /> : null,
    goals: Array.isArray(goals) && goals.length > 0 ? (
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
    ) : null,
  };

  const blocks: Record<BlockId, JSX.Element | null> = {
    ...fromClassic,
    attention: (
      <section aria-labelledby="att-title" className={`${card} p-5 flex flex-col gap-4`}>
        <h2 id="att-title" className="text-base font-semibold text-foreground">Budgets nearly used or over</h2>
        {nearlyUsed.length === 0 ? (
          <p className="flex items-center gap-2 text-sm text-foreground-muted">
            <CheckCircle2 className="w-5 h-5 text-success" />
            All budgets are on track. Nothing to check.
          </p>
        ) : nearlyUsed.map((b: any) => {
          const over = (b.difference ?? 0) < 0;
          const pct = Math.min(100, b.percentage ?? 0);
          return (
            <div key={b.budget_id} className="flex flex-col gap-1.5">
              <div className="flex justify-between gap-3 text-sm">
                <span className="text-foreground">{b.type_name}{b.owner_name ? ` (${b.owner_name})` : ""}</span>
                <span className="tabular-nums text-foreground-muted">{money(b.actual)} of {money(b.budget)}</span>
              </div>
              <div className="h-1.5 rounded-full bg-surface-hover overflow-hidden">
                <div className={`h-full rounded-full ${over ? "bg-error" : "bg-warning"}`}
                     style={{ width: `${pct}%` }} />
              </div>
              <span className={`text-xs ${over ? "text-error" : "text-warning"}`}>
                {over ? `${money(-b.difference)} over` : `${money(b.difference)} left`}
                {b.period === "yearly" ? ` · ${b.period_key} so far` : ""}
              </span>
            </div>
          );
        })}
        <Link to="/budgets" className="mt-auto text-sm text-primary hover:underline">All budgets →</Link>
      </section>
    ),
    month: (
      <section aria-labelledby="month-title" className="flex flex-col gap-3">
        <h2 id="month-title" className="text-lg font-semibold text-foreground">This month</h2>
        <div className={`grid gap-4 grid-cols-2 ${repaidNow > 0.005 || repaidBefore > 0.005 ? "xl:grid-cols-5" : "xl:grid-cols-4"}`}>
          {[
            { label: "Money in", value: income, note: compare(income, prevIncome, true), flow: "income" },
            { label: "Spent", value: spent, note: compare(spent, prevSpent, false), flow: "expense" },
            { label: "Saved", value: saved,
              note: { text: `${income > 0 ? `${Math.round((saved / income) * 100)}% of what came in` : "Nothing came in yet"}. ${savingsWent}`, tone: "muted" },
              flow: "savings" },
            { label: "Invested", value: investedNow, note: compare(investedNow, investedBefore, true), flow: "invested" },
            ...(repaidNow > 0.005 || repaidBefore > 0.005
              ? [{ label: "Paid back on loans", value: repaidNow,
                   note: { text: "Not spending: what you owe went down", tone: "muted" }, flow: "loan_repaid" }]
              : []),
          ].map((k) => (
            <button key={k.label} type="button" onClick={() => showTransactions(k.flow)}
                    className={`${card} p-5 text-left flex flex-col justify-start hover:bg-card-hover transition-colors [&:last-child:nth-child(odd)]:col-span-2 xl:[&:last-child:nth-child(odd)]:col-span-1`}
                    aria-label={`${k.label}: ${money(k.value)}. Show the lines`}>
              <div className="text-sm text-foreground-muted">{k.label}</div>
              <div className="text-2xl font-semibold tabular-nums text-foreground mt-1.5 mb-1">{money(k.value)}</div>
              <div className={`text-xs ${tone(k.note.tone)}`}>{k.note.text}</div>
            </button>
          ))}
        </div>
      </section>
    ),
    networth: (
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
    ),
    spending: (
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
            <span className="truncate text-foreground">{c.category || "Other"}</span>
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
    ),
    // Nothing to close (switched off, or nothing to check): no block.
    close: showsMonthClose(monthClose) ? <MonthClose compact className={`${card} p-5`} /> : null,
    bills: (
      <div className={`${card} p-5`}>
        <UpcomingBills />
      </div>
    ),
    investments: (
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
    ),
  };

  const move = (id: BlockId, step: number) => {
    const order = [...layout.order];
    const at = order.indexOf(id);
    const to = at + step;
    if (to < 0 || to >= order.length) return;
    [order[at], order[to]] = [order[to], order[at]];
    saveLayout({ ...layout, order });
  };
  const toggle = (id: BlockId) =>
    saveLayout({ ...layout, hidden: layout.hidden.includes(id) ? layout.hidden.filter((h) => h !== id) : [...layout.hidden, id] });

  return (
    <div className="flex flex-col gap-6 max-w-[1400px]">
      {/* Month */}
      <header className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => setViewDate(subMonths(viewDate, 1))} aria-label="Previous month"
                className="w-10 h-10 rounded-xl border border-border bg-card flex items-center justify-center text-foreground hover:bg-surface-hover">
          <ChevronLeft className="w-5 h-5" />
        </button>
        <h1 className="text-2xl font-semibold text-foreground tracking-tight">{format(viewDate, "MMMM yyyy")}</h1>
        <button type="button" onClick={() => setViewDate(addMonths(viewDate, 1))} aria-label="Next month"
                disabled={isCurrentMonth}
                className="w-10 h-10 rounded-xl border border-border bg-card flex items-center justify-center text-foreground hover:bg-surface-hover disabled:opacity-40">
          <ChevronRight className="w-5 h-5" />
        </button>
        {!isCurrentMonth && (
          <button type="button" onClick={() => setViewDate(today)} className="text-sm text-primary hover:underline">
            Back to this month
          </button>
        )}
        <button type="button" onClick={() => setEditing(!editing)} aria-pressed={editing}
                aria-label={editing ? "Done" : "Edit dashboard"}
                className="ml-auto flex items-center gap-2 h-10 px-3 sm:px-4 rounded-xl border border-border text-sm text-foreground hover:bg-surface-hover transition-colors">
          <SlidersHorizontal className="w-4 h-4" />
          <span className="hidden sm:inline">{editing ? "Done" : "Edit dashboard"}</span>
        </button>
      </header>

      {editing && (
        <section aria-label="Edit dashboard" className={`${card} p-5`}>
          <p className="text-sm text-foreground-muted mb-3">
            Choose what the dashboard shows, and in which order. It is remembered on this computer for you.
          </p>
          <ul className="flex flex-col divide-y divide-border">
            {layout.order.map((id, index) => {
              const block = BLOCKS.find((b) => b.id === id)!;
              const hidden = layout.hidden.includes(id);
              return (
                <li key={id} className="flex items-center gap-3 py-2">
                  <span className={`flex-1 text-sm ${hidden ? "text-foreground-subtle line-through" : "text-foreground"}`}>{block.label}</span>
                  <button type="button" onClick={() => toggle(id)} aria-label={`${hidden ? "Show" : "Hide"} ${block.label}`}
                          className="w-10 h-10 rounded-lg flex items-center justify-center text-foreground-muted hover:bg-surface-hover">
                    {hidden ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                  <button type="button" onClick={() => move(id, -1)} disabled={index === 0} aria-label={`Move ${block.label} up`}
                          className="w-10 h-10 rounded-lg flex items-center justify-center text-foreground-muted hover:bg-surface-hover disabled:opacity-30">
                    <ArrowUp className="w-4 h-4" />
                  </button>
                  <button type="button" onClick={() => move(id, 1)} disabled={index === layout.order.length - 1}
                          aria-label={`Move ${block.label} down`}
                          className="w-10 h-10 rounded-lg flex items-center justify-center text-foreground-muted hover:bg-surface-hover disabled:opacity-30">
                    <ArrowDown className="w-4 h-4" />
                  </button>
                </li>
              );
            })}
          </ul>
          <button type="button" onClick={() => saveLayout(DEFAULT_LAYOUT)} className="mt-3 text-sm text-primary hover:underline">
            Back to the usual layout
          </button>
        </section>
      )}

      {/* The answer first */}
      <section aria-labelledby="hero-title" className={`${card} p-7 flex flex-col gap-4`}>
        {budgeted > 0 ? (
          <>
            <div>
              <div id="hero-title" className="text-sm text-foreground-muted mb-1.5">
                Left in {isCurrentMonth ? "this month's" : `${format(viewDate, "MMMM")}'s`} budgets
              </div>
              <div className={`text-4xl font-semibold tabular-nums tracking-tight ${leftInBudgets < 0 ? "text-error" : "text-foreground"}`}>
                {leftInBudgets < 0 ? `${money(-leftInBudgets)} over` : money(leftInBudgets)}
              </div>
              {isCurrentMonth && (
                <div className="text-sm text-foreground-muted mt-2">
                  {(() => {
                    const daysLeft = Math.max(0, endOfMonth(today).getDate() - today.getDate());
                    const days = daysLeft === 0 ? "Last day of the month." : `${daysLeft} day${daysLeft === 1 ? "" : "s"} to go.`;
                    return billsThisMonth > 0 ? `${days} Bills still to come this month: ${money(billsThisMonth)}.` : days;
                  })()}
                </div>
              )}
            </div>
            <div role="img" aria-label={`${money(spentInBudgets)} spent of ${money(budgeted)} budgeted`}
                 className="h-2.5 rounded-full bg-surface-hover overflow-hidden">
              <div className={`h-full rounded-full ${leftInBudgets < 0 ? "bg-error" : "bg-primary"}`} style={{ width: `${spentPct}%` }} />
            </div>
            <div className="flex flex-wrap gap-6 text-sm text-foreground-muted">
              <span>Spent <strong className="font-semibold tabular-nums text-foreground">{money(spentInBudgets)}</strong></span>
              <span>of <strong className="font-semibold tabular-nums text-foreground">{money(budgeted)}</strong> budgeted</span>
            </div>
          </>
        ) : (
          <div>
            <div id="hero-title" className="text-sm text-foreground-muted mb-1.5">Spent so far in {format(viewDate, "MMMM")}</div>
            <div className="text-4xl font-semibold tabular-nums tracking-tight text-foreground">{money(spent)}</div>
            <p className="text-sm text-foreground-muted mt-2">
              Set monthly budgets on the <Link to="/budgets" className="text-primary hover:underline">Budgets page</Link> to see here what is left to spend.
            </p>
          </div>
        )}
      </section>

      {layout.order.filter((id) => !layout.hidden.includes(id) && blocks[id]).map((id) => (
        <div key={id}>{blocks[id]}</div>
      ))}
    </div>
  );
}
