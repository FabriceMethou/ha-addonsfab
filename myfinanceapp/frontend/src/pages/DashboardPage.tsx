/**
 * The dashboard (new look 2.32.0, the only one since 2.52.0).
 *
 * One answer first (what is left in this month's budgets), then what needs a
 * look, the month in numbers, net worth, where the money went and the
 * investments. Each block can be hidden or moved ("Edit dashboard"), per
 * person, on this browser. Blocks that need features not built yet (bills to
 * come, payments to check, the yearly return) are left out until they exist.
 *
 * Its cache keys are shared with other pages: a key must hold the same data
 * shape everywhere (2.44.1).
 */
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "react-router-dom";
import { addMonths, endOfMonth, format, isSameMonth, startOfMonth, subMonths } from "date-fns";
import { ArrowDown, ArrowUp, CheckCircle2, ChevronLeft, ChevronRight, Eye, EyeOff, SlidersHorizontal } from "lucide-react";
import {
  investmentsAPI, reportsAPI, settingsAPI, transactionsAPI,
} from "../services/api";
import { DashboardSkeleton } from "../components/shadcn";
import QueryError from "../components/QueryError";
import { useLastLineEntered } from "../hooks/useLastLineEntered";
import UpcomingBills, { useUpcomingBills } from "../components/UpcomingBills";
import MonthClose, { showsMonthClose, useMonthClose } from "../components/MonthClose";
import SpendingForecast, { useSpendingForecast } from "../components/SpendingForecast";
import { formatCurrency } from "../lib/utils";
import { subtractMoney } from "../lib/money";
import { useAuth } from "../contexts/AuthContext";
import {
  AccountsBlock, BudgetsBlock, GoalsBlock, IncomeBlock, InOutBlock, InvestmentsBlock, NetWorthBlock, OwnersBlock,
  SpendingBlock, card, useBudgetsVsActual,
} from "../components/dashboard/DashboardBlocks";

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


// Spelled out so Tailwind keeps each class: 4 to 6 cards in "This month".
const XL_COLUMNS: Record<number, string> = { 4: "xl:grid-cols-4", 5: "xl:grid-cols-5", 6: "xl:grid-cols-6" };

export default function DashboardPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const today = new Date();
  const [viewDate, setViewDate] = useState(today);
  const isCurrentMonth = isSameMonth(viewDate, today);
  const monthStart = format(startOfMonth(viewDate), "yyyy-MM-dd");
  const monthEnd = format(endOfMonth(viewDate), "yyyy-MM-dd");
  const previous = subMonths(viewDate, 1);
  const prevStart = format(startOfMonth(previous), "yyyy-MM-dd");
  const prevEnd = format(endOfMonth(previous), "yyyy-MM-dd");

  const layoutKey = `dashboard-layout:${user?.username ?? ""}`;
  const [layout, setLayout] = useState<Layout>(() => readLayout(layoutKey));
  const [editing, setEditing] = useState(false);
  const saveLayout = (next: Layout) => {
    setLayout(next);
    try { localStorage.setItem(layoutKey, JSON.stringify(next)); } catch { /* this visit only */ }
  };

  // ── Data ─────────────────────────────────────────────────────────────────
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
  // Spending marked as holiday or friends & family: part of Spent, shown apart.
  const { data: exceptionalSummary } = useQuery({
    queryKey: ["transactions-summary", "exceptional", monthStart, monthEnd],
    queryFn: async () => (await transactionsAPI.getSummary({
      start_date: monthStart, end_date: monthEnd, occasion: "exceptional" })).data,
  });
  const { data: prevSummary } = useQuery({
    queryKey: ["transactions-summary-previous", prevStart, prevEnd],
    queryFn: async () => (await transactionsAPI.getSummary({ start_date: prevStart, end_date: prevEnd })).data,
  });
  const netWorth = useQuery({
    queryKey: ["net-worth"],
    queryFn: async () => (await reportsAPI.getNetWorth()).data,
  });
  const { data: budgets } = useBudgetsVsActual(viewDate);
  const { data: invested } = useQuery({
    queryKey: ["monthly-investments", monthStart, monthEnd],
    queryFn: async () => (await investmentsAPI.getMonthly({ start_date: monthStart, end_date: monthEnd })).data,
  });
  const { data: prevInvested } = useQuery({
    queryKey: ["monthly-investments-previous", prevStart, prevEnd],
    queryFn: async () => (await investmentsAPI.getMonthly({ start_date: prevStart, end_date: prevEnd })).data,
  });

  const { data: forecast } = useSpendingForecast(viewDate);

  const showTransactions = (flow: string, occasion?: string) =>
    navigate("/transactions", { state: { presetFilters: { start_date: monthStart, end_date: monthEnd, flow, occasion } } });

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
  const lastLineEntered = useLastLineEntered();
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
  const exceptional = exceptionalSummary?.total_expense ?? 0;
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


  if (summary.isLoading || netWorth.isLoading) return <DashboardSkeleton />;
  if (summary.isError || netWorth.isError) {
    return <QueryError message="The dashboard could not load. Please try again." onRetry={() => window.location.reload()} />;
  }

  // ── Blocks ────────────────────────────────────────────────────────────────
  const tone = (t: string) => (t === "good" ? "text-success" : "text-foreground-muted");

  const blocks: Record<BlockId, JSX.Element | null> = {
    owners: <OwnersBlock viewDate={viewDate} currency={currency} />,
    accounts: <AccountsBlock currency={currency} />,
    income: <IncomeBlock viewDate={viewDate} currency={currency} />,
    trend: <InOutBlock currency={currency} />,
    budgets: <BudgetsBlock viewDate={viewDate} currency={currency} />,
    forecast: forecast?.prediction ? <SpendingForecast viewDate={viewDate} currency={currency} className={`${card} p-6`} /> : null,
    goals: <GoalsBlock currency={currency} />,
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
        <div className={`grid gap-4 grid-cols-2 ${XL_COLUMNS[4 + Number(repaidNow > 0.005 || repaidBefore > 0.005) + Number(exceptional > 0.005)]}`}>
          {[
            { label: "Money in", value: income, note: compare(income, prevIncome, true), flow: "income" },
            { label: "Spent", value: spent, note: compare(spent, prevSpent, false), flow: "expense" },
            ...(exceptional > 0.005
              ? [{ label: "Exceptional", value: exceptional,
                   note: { text: "Holiday, friends & family: part of Spent", tone: "muted" },
                   flow: "expense", occasion: "exceptional" }]
              : []),
            { label: "Saved", value: saved,
              note: { text: `${income > 0 ? `${Math.round((saved / income) * 100)}% of what came in` : "Nothing came in yet"}. ${savingsWent}`, tone: "muted" },
              flow: "savings" },
            { label: "Invested", value: investedNow, note: compare(investedNow, investedBefore, true), flow: "invested" },
            ...(repaidNow > 0.005 || repaidBefore > 0.005
              ? [{ label: "Paid back on loans", value: repaidNow,
                   note: { text: "Not spending: what you owe went down", tone: "muted" }, flow: "loan_repaid" }]
              : []),
          ].map((k) => (
            <button key={k.label} type="button" onClick={() => showTransactions(k.flow, "occasion" in k ? k.occasion : undefined)}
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
    networth: <NetWorthBlock viewDate={viewDate} currency={currency} />,
    spending: <SpendingBlock viewDate={viewDate} currency={currency} />,
    // Nothing to close (switched off, or nothing to check): no block.
    close: showsMonthClose(monthClose) ? <MonthClose compact className={`${card} p-5`} /> : null,
    bills: (
      <div className={`${card} p-5`}>
        <UpcomingBills />
      </div>
    ),
    investments: <InvestmentsBlock currency={currency} />,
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
              {isCurrentMonth && lastLineEntered && (
                <div className="text-sm text-foreground-muted mt-1">{lastLineEntered}</div>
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
        // A block with nothing to show renders nothing: no empty gap for it.
        <div key={id} className="empty:hidden">{blocks[id]}</div>
      ))}
    </div>
  );
}
