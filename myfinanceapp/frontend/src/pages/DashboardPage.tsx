/**
 * The dashboard: the month in progress (2.80.0, mockup "The month").
 *
 * The answer first (what is left in the budgets, and a day), beside what needs
 * someone. Then the money on the month's last day with the bills and salaries
 * to come, the month's totals, the budgets, and what was spent outside them.
 * The other blocks are hidden until chosen: "Edit dashboard" shows, hides and
 * moves each one, per person, on this browser.
 *
 * Its cache keys are shared with other pages: a key must hold the same data
 * shape everywhere (2.44.1).
 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { addMonths, endOfMonth, format, isSameMonth, startOfMonth, subMonths } from "date-fns";
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Eye, EyeOff, SlidersHorizontal } from "lucide-react";
import { investmentsAPI, settingsAPI, transactionsAPI } from "../services/api";
import { DashboardSkeleton } from "../components/shadcn";
import QueryError from "../components/QueryError";
import MonthClose from "../components/MonthClose";
import SpendingForecast from "../components/SpendingForecast";
import { formatCurrency, formatWhole } from "../lib/utils";
import { subtractMoney } from "../lib/money";
import { useAuth } from "../contexts/AuthContext";
import {
  AccountsBlock, BudgetsBlock, GoalsBlock, IncomeBlock, InOutBlock, InvestmentsBlock, NetWorthBlock,
  OutsideBudgetsBlock, SpendingBlock, card, useSpendingByCategory,
} from "../components/dashboard/DashboardBlocks";
import { BigFigure } from "../components/dashboard/BigFigure";
import MonthAheadBlock from "../components/dashboard/MonthAhead";
import { ActionTiles, BudgetHero } from "../components/dashboard/MonthTop";
import { useMonthAhead } from "../components/dashboard/useMonthAhead";

type BlockId = "ahead" | "month" | "budgets" | "outside" | "networth" | "accounts" | "spending" | "income"
  | "trend" | "forecast" | "goals" | "investments";
const BLOCKS: { id: BlockId; label: string; hidden?: boolean }[] = [
  { id: "ahead", label: "The end of the month and the bills to come" },
  { id: "month", label: "Money in, spent, saved" },
  { id: "budgets", label: "Budgets" },
  { id: "outside", label: "Outside the budgets, and who spent what" },
  { id: "networth", label: "What you own, minus debts", hidden: true },
  { id: "accounts", label: "Accounts", hidden: true },
  { id: "spending", label: "Where the money went", hidden: true },
  { id: "income", label: "Where the money came from", hidden: true },
  { id: "trend", label: "In and out, last 6 months", hidden: true },
  { id: "forecast", label: "Spending forecast", hidden: true },
  { id: "goals", label: "Savings goals", hidden: true },
  { id: "investments", label: "Investments", hidden: true },
];
/** Side by side when there is room; every other block takes the whole width. */
const WIDTH: Partial<Record<BlockId, string>> = { budgets: "flex-[7_1_460px]", outside: "flex-[5_1_330px]" };

interface Layout { order: BlockId[]; hidden: BlockId[] }
const DEFAULT_LAYOUT: Layout = {
  order: BLOCKS.map((b) => b.id),
  hidden: BLOCKS.filter((b) => b.hidden).map((b) => b.id),
};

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

export default function DashboardPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const today = new Date();
  const [viewDate, setViewDate] = useState(today);
  const isCurrentMonth = isSameMonth(viewDate, today);
  const monthStart = format(startOfMonth(viewDate), "yyyy-MM-dd");
  const monthEnd = format(endOfMonth(viewDate), "yyyy-MM-dd");

  // A new key in 2.80.0: every block changed, so everyone starts from the new layout.
  const layoutKey = `dashboard-month:${user?.username ?? ""}`;
  const [layout, setLayout] = useState<Layout>(() => readLayout(layoutKey));
  const [editing, setEditing] = useState(false);
  const [closing, setClosing] = useState(false);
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
  const whole = (amount: number) => formatWhole(amount, currency);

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
  const { data: invested } = useQuery({
    queryKey: ["monthly-investments", monthStart, monthEnd],
    queryFn: async () => (await investmentsAPI.getMonthly({ start_date: monthStart, end_date: monthEnd })).data,
  });
  const { data: spending } = useSpendingByCategory(viewDate);
  const { data: ahead } = useMonthAhead(isCurrentMonth);

  const showTransactions = (flow: string, occasion?: string) =>
    navigate("/transactions", { state: { presetFilters: { start_date: monthStart, end_date: monthEnd, flow, occasion } } });

  // ── Figures ───────────────────────────────────────────────────────────────
  const income = summary.data?.total_income ?? 0;
  const spent = summary.data?.total_expense ?? 0;
  const exceptional = exceptionalSummary?.total_expense ?? 0;
  const saved = subtractMoney(income, spent);
  const investedNow = invested?.total_invested ?? 0;
  // Paid back on loans (2.43.0): it left the accounts without being spent.
  const repaidNow = invested?.loan_capital_repaid ?? 0;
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

  // Until the month's salaries are in, "saved" would read as a loss: say where it is heading.
  const heading = isCurrentMonth && ahead && ahead.income.length > 0 ? ahead : undefined;
  const largest = (spending ?? []).filter((c: any) => !c.with_loans && (c.total ?? 0) > 0)
    .sort((a: any, b: any) => b.total - a.total)[0];
  const result = heading
    ? {
        label: heading.on_track < 0 ? "On track to spend more than comes in" : "On track to save",
        value: Math.abs(heading.on_track), good: heading.on_track >= 0,
        note: !heading.has_budgets ? "Not counting the everyday spending still to come"
          : heading.on_track < 0 ? "If every budget is used up" : "Even if every budget is used up",
      }
    : {
        label: "Saved", value: saved, good: saved >= 0,
        note: income <= 0 && spent <= 0 ? "Nothing came in yet"
          : `${income > 0 ? `${Math.round((saved / income) * 100)}% of what came in` : "Nothing came in yet"}. ${savingsWent}`,
      };
  const apart = [
    { label: "Exceptional", value: exceptional, flow: "expense", occasion: "exceptional", hint: "Holiday, friends & family: part of Spent" },
    { label: "Invested", value: investedNow, flow: "invested", hint: "Not spending: it is still yours" },
    { label: "Paid back on loans", value: repaidNow, flow: "loan_repaid", hint: "Not spending: what you owe went down" },
  ].filter((k) => k.value > 0.005);

  if (summary.isLoading) return <DashboardSkeleton />;
  if (summary.isError) {
    return <QueryError message="The dashboard could not load. Please try again." onRetry={() => window.location.reload()} />;
  }

  // ── Blocks ────────────────────────────────────────────────────────────────
  const blocks: Record<BlockId, JSX.Element | null> = {
    ahead: isCurrentMonth ? <MonthAheadBlock /> : null,
    month: (
      <section aria-labelledby="month-title" className="flex flex-col gap-3">
        <h2 id="month-title" className="sr-only">{isCurrentMonth ? "This month" : format(viewDate, "MMMM")}</h2>
        <div className="grid gap-3 sm:grid-cols-3">
          {[
            { label: "Money in", value: income, flow: "income", tile: `${card} text-foreground hover:bg-card-hover`,
              note: heading ? `And ${whole(heading.income_total)} still to come` : income > 0 ? "" : "Nothing came in yet" },
            { label: "Spent", value: spent, flow: "expense", tile: `${card} text-foreground hover:bg-card-hover`,
              note: largest ? `${whole(largest.total)} of it is ${largest.category}` : "" },
            { ...result, flow: "savings",
              tile: Math.abs(result.value) < 0.005 ? `${card} text-foreground hover:bg-card-hover`
                : `rounded-2xl text-white hover:brightness-110 ${result.good ? "bg-tile-green" : "bg-tile-red"}` },
          ].map((k) => (
            <button key={k.flow} type="button" onClick={() => showTransactions(k.flow)}
                    className={`${k.tile} p-6 sm:px-7 text-left flex flex-col justify-start gap-1 transition`}
                    aria-label={`${k.label}: ${money(k.value)}. ${k.note ? `${k.note}. ` : ""}Show the lines`}>
              <span className="text-lg font-medium">{k.label}</span>
              <span className="w-full"><BigFigure text={whole(k.value)} max={56} /></span>
              <span className="text-[15px]">{k.note}</span>
            </button>
          ))}
        </div>
        {apart.length > 0 && (
          <div className="flex flex-wrap gap-3">
            {apart.map((k) => (
              <button key={k.label} type="button" onClick={() => showTransactions(k.flow, k.occasion)} title={k.hint}
                      aria-label={`${k.label}: ${money(k.value)}. ${k.hint}. Show the lines`}
                      className={`${card} flex-1 basis-[240px] px-6 py-3 flex items-baseline justify-between gap-4 text-left hover:bg-card-hover transition-colors`}>
                <span className="text-foreground-muted">{k.label}</span>
                <span className="font-semibold tabular-nums text-foreground">{money(k.value)}</span>
              </button>
            ))}
          </div>
        )}
      </section>
    ),
    budgets: <BudgetsBlock viewDate={viewDate} currency={currency} />,
    outside: <OutsideBudgetsBlock viewDate={viewDate} currency={currency} />,
    networth: <NetWorthBlock viewDate={viewDate} currency={currency} />,
    accounts: <AccountsBlock currency={currency} />,
    spending: <SpendingBlock viewDate={viewDate} currency={currency} />,
    income: <IncomeBlock viewDate={viewDate} currency={currency} />,
    trend: <InOutBlock currency={currency} />,
    forecast: <SpendingForecast viewDate={viewDate} currency={currency} className={`${card} p-6`} />,
    goals: <GoalsBlock currency={currency} />,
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
    <div className="flex flex-col gap-3 max-w-[1400px]">
      {/* Month */}
      <header className="flex flex-wrap items-center gap-3 mb-2">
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

      {/* The answer first, then what needs someone */}
      <div className="flex flex-wrap gap-3">
        <div className="flex-[8_1_480px] min-w-0 grid">
          <BudgetHero viewDate={viewDate} currency={currency} spent={spent} />
        </div>
        {isCurrentMonth && (
          <div className="flex-[4_1_300px] min-w-0 grid">
            <ActionTiles currency={currency} closing={closing} onClosing={() => setClosing(!closing)} />
          </div>
        )}
      </div>
      {isCurrentMonth && closing && <MonthClose className={`${card} p-6`} />}

      <div className="flex flex-wrap gap-3">
        {layout.order.filter((id) => !layout.hidden.includes(id) && blocks[id]).map((id) => (
          // A block with nothing to show renders nothing: no empty gap for it.
          <div key={id} className={`${WIDTH[id] ?? "basis-full"} min-w-0 empty:hidden`}>{blocks[id]}</div>
        ))}
      </div>
    </div>
  );
}
