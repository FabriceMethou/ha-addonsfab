/**
 * The top of the dashboard (2.80.0): what is left in the month's budgets, then
 * what needs someone, one coloured tile each. White text on the solid `tile-*`
 * colours reads the same in both themes.
 */
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2 } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { endOfMonth, format, isSameMonth } from "date-fns";
import { useLastLineEntered } from "../../hooks/useLastLineEntered";
import { formatCurrency, formatWhole } from "../../lib/utils";
import { subtractMoney, sumMoney } from "../../lib/money";
import { phoneAPI } from "../../services/api";
import { leftToClose, showsMonthClose, useMonthClose } from "../MonthClose";
import { BigFigure } from "./BigFigure";
import { card, useBudgetsVsActual } from "./DashboardBlocks";
import { useMonthAhead } from "./useMonthAhead";

const budgetName = (b: any) => (b.owner_name ? `${b.type_name} (${b.owner_name})` : b.type_name);

export function BudgetHero({ viewDate, currency, spent }: { viewDate: Date; currency: string; spent: number }) {
  const today = new Date();
  const current = isSameMonth(viewDate, today);
  const whole = (amount: number) => formatWhole(amount, currency);
  const { data: budgets } = useBudgetsVsActual(viewDate);
  const { data: ahead } = useMonthAhead(current);
  const lastLineEntered = useLastLineEntered();

  const monthly = (budgets ?? []).filter((b: any) => b.period !== "yearly");
  const budgeted = sumMoney(monthly, (b: any) => b.budget || 0);
  if (!(budgeted > 0)) {
    return (
      <section aria-labelledby="hero-title" className={`${card} p-7 flex flex-col justify-center`}>
        <h2 id="hero-title" className="text-xl font-medium text-foreground">Spent so far in {format(viewDate, "MMMM")}</h2>
        <BigFigure text={whole(spent)} max={112} className="text-foreground" />
        <p className="text-foreground-muted mt-2">
          Set monthly budgets on the <Link to="/budgets" className="text-primary hover:underline">Budgets page</Link> to see here what is left to spend.
        </p>
      </section>
    );
  }

  const used = sumMoney(monthly, (b: any) => Math.max(0, b.actual || 0));
  const left = subtractMoney(budgeted, used);
  const usedPct = Math.round((used / budgeted) * 100);
  const days = endOfMonth(viewDate).getDate();
  const gonePct = Math.round((today.getDate() / days) * 100);
  const bills = ahead && ahead.bills.length > 0 ? ", once the bills are paid" : "";
  const aDay = ahead && (
    left < 0 || ahead.rest <= 0
      ? { figure: "Nothing left a day",
          note: ahead.short > 0 ? `The bills still to come take ${whole(ahead.short)} more than what is left` : `for the rest of the month${bills}` }
      : ahead.days_left === 0
        ? { figure: `${whole(Math.floor(ahead.per_day))} for today`, note: `The last day of the month${bills}` }
        : { figure: `${whole(Math.floor(ahead.per_day))} a day`, note: `for ${ahead.days_left} day${ahead.days_left === 1 ? "" : "s"}${bills}` }
  );

  return (
    <section aria-labelledby="hero-title"
             className={`${left < 0 ? "bg-tile-red" : "bg-tile-blue"} rounded-[28px] text-white p-6 sm:p-7 flex flex-col justify-between gap-6`}>
      <div>
        <h2 id="hero-title" className="text-xl font-medium">
          {left < 0 ? "Over " : "Left in "}{current ? "this month's" : `${format(viewDate, "MMMM")}'s`} budgets
        </h2>
        <div title={formatCurrency(Math.abs(left), currency)}>
          <BigFigure text={whole(Math.abs(left))} max={136} />
        </div>
        {aDay && (
          <>
            <div className="text-4xl sm:text-5xl font-semibold tabular-nums tracking-tight">{aDay.figure}</div>
            <div className="mt-2">{aDay.note}</div>
          </>
        )}
        {current && lastLineEntered && <div className="mt-1 text-sm">{lastLineEntered}</div>}
      </div>
      <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] gap-x-4 gap-y-2.5 items-center font-medium tabular-nums">
        <span>Budget used</span>
        <span role="img" aria-label={`${whole(used)} spent of ${whole(budgeted)} budgeted`} className="h-5 rounded-md bg-black/25 overflow-hidden">
          <span className="block h-full rounded-md bg-white" style={{ width: `${Math.min(100, usedPct)}%` }} />
        </span>
        <span className="text-right">{usedPct}%</span>
        {current && (
          <>
            <span>Month gone</span>
            <span className="h-5 flex gap-0.5" aria-hidden="true">
              {Array.from({ length: days }, (_, i) => (
                <span key={i} className={`flex-1 rounded-sm ${i < today.getDate() ? "bg-white" : "bg-black/25"}`} />
              ))}
            </span>
            <span className="text-right">{gonePct}%</span>
          </>
        )}
      </div>
    </section>
  );
}

/** Over budget, going too fast, phone payments to sort, last month to close. */
export function ActionTiles({ currency, closing, onClosing }: { currency: string; closing: boolean; onClosing: () => void }) {
  const navigate = useNavigate();
  const whole = (amount: number) => formatWhole(amount, currency);
  const { data: budgets } = useBudgetsVsActual(new Date());
  const { data: ahead } = useMonthAhead();
  const { data: close } = useMonthClose();
  // The menu's counter, which keeps it up to date.
  const { data: phone } = useQuery({
    queryKey: ["phone-waiting"],
    queryFn: async () => (await phoneAPI.waiting()).data,
  });
  const waiting: number = phone?.waiting ?? 0;

  const all: any[] = budgets ?? [];
  const over = all.filter((b) => (b.difference ?? 0) < 0).sort((a, b) => a.difference - b.difference);
  const fast = all.filter((b) => ahead?.too_fast.includes(b.budget_id)).sort((a, b) => b.percentage - a.percentage);
  const others = (list: any[], first: string) =>
    list.length > 1 ? `And ${list.slice(1, 4).map(budgetName).join(", ")}${list.length > 4 ? "…" : ""}` : first;
  const toClose = showsMonthClose(close) && !close!.review_sent_at ? close! : undefined;

  const tiles = [
    over.length > 0 && {
      key: "over", colour: "bg-tile-red", label: "Over budget",
      title: `${budgetName(over[0])}, ${whole(-over[0].difference)} over`,
      note: others(over, `${whole(over[0].actual)} of ${whole(over[0].budget)}${over[0].period === "yearly" ? " for the year" : ""}`),
      go: () => navigate("/budgets"),
    },
    fast.length > 0 && {
      key: "fast", colour: "bg-tile-ochre", label: "Going too fast",
      title: `${budgetName(fast[0])}, ${whole(fast[0].difference)} left`,
      note: others(fast, `${Math.round(fast[0].percentage)}% used already`),
      go: () => navigate("/budgets"),
    },
    waiting > 0 && {
      key: "phone", colour: "bg-tile-violet", label: "To check",
      title: `${waiting} phone payment${waiting === 1 ? "" : "s"}`,
      note: "Waiting for your OK before they count",
      go: () => navigate("/phone-payments"),
    },
    toClose && {
      key: "close", colour: "bg-tile-teal", label: "To finish",
      title: `Close ${toClose.label}`,
      note: leftToClose(toClose) ? `${leftToClose(toClose)} left` : "All done",
      go: onClosing, expanded: closing,
    },
  ].filter(Boolean) as { key: string; colour: string; label: string; title: string; note: string; go: () => void; expanded?: boolean }[];

  return (
    <section aria-labelledby="needs-title" className="flex flex-col gap-3">
      <h2 id="needs-title" className="sr-only">Needs you</h2>
      {tiles.length === 0 ? (
        <div className={`${card} flex-1 p-6 flex flex-col justify-center gap-2`}>
          <CheckCircle2 className="w-8 h-8 text-success" />
          <div className="text-2xl font-semibold text-foreground">All on track</div>
          <div className="text-foreground-muted">No budget is over, and nothing waits for you.</div>
        </div>
      ) : tiles.map((t) => (
        <button key={t.key} type="button" onClick={t.go} aria-expanded={t.expanded}
                className={`${t.colour} flex-1 min-h-[96px] rounded-3xl px-6 py-4 text-left text-white flex flex-col justify-center gap-0.5 hover:brightness-110 transition`}>
          <span className="text-[15px] font-medium">{t.label}</span>
          <span className="text-2xl font-semibold tracking-tight leading-tight">{t.title}</span>
          <span className="text-[15px]">{t.note}</span>
        </button>
      ))}
    </section>
  );
}
