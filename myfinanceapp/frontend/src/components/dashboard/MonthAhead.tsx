/**
 * "On the 31st you will have about …" (2.80.0): the money in the everyday
 * accounts on the month's last day and how it is worked out, beside the month's
 * dial with the bills and salaries still to come. Every figure comes from
 * /reports/month-ahead (reports.month_ahead). The bills list, where a bill is
 * added or hidden, opens under it.
 */
import { useState } from "react";
import { formatCurrency, formatWhole, ordinal } from "../../lib/utils";
import { Button } from "../shadcn";
import UpcomingBills from "../UpcomingBills";
import MonthDial, { type DialEvent } from "./MonthDial";
import { card } from "./DashboardBlocks";
import { BigFigure } from "./BigFigure";
import { useMonthAhead, type Income } from "./useMonthAhead";

const dayOf = (iso: string) => Number(iso.slice(8, 10));
const nameOf = (i: Income) => (i.owner_name ? `${i.category} (${i.owner_name})` : i.category);

export default function MonthAheadBlock() {
  const { data } = useMonthAhead();
  const [listOpen, setListOpen] = useState(false);
  if (!data) return null;
  const whole = (amount: number) => formatWhole(amount, data.currency);
  const money = (amount: number) => formatCurrency(amount, data.currency);
  const lastDay = dayOf(data.month_end);

  const events: DialEvent[] = [
    ...data.bills.map((b) => ({ day: dayOf(b.due_date), name: b.payee, amount: b.amount, kind: "bill" as const, late: b.late })),
    ...data.income.map((i) => ({
      day: dayOf(i.due_date), name: i.owner_name ? `${i.category} ${i.owner_name}` : i.category,
      amount: i.amount, kind: "income" as const, late: i.late,
    })),
  ];
  const coming = [
    ...data.bills.map((b) => ({ ...b, name: b.payee, sign: "" })),
    ...data.income.map((i) => ({ ...i, name: nameOf(i), sign: "+ " })),
  ].sort((a, b) => a.due_date.localeCompare(b.due_date));

  const steps = [
    { label: "In your everyday accounts today", value: whole(data.everyday_balance ?? 0), tone: "" },
    ...(data.income.length > 0
      ? [{ label: data.income.every((i) => i.category === "Salary") ? "Salaries to come" : "Money to come in",
           value: `+ ${whole(data.income_total)}`, tone: "text-success" }]
      : []),
    ...(data.bills.length > 0 ? [{ label: "Bills to come", value: `− ${whole(data.bills_total)}`, tone: "" }] : []),
    ...(data.rest > 0
      ? [{ label: data.days_left > 0
             ? `${whole(Math.floor(data.per_day))} a day for ${data.days_left} day${data.days_left === 1 ? "" : "s"}`
             : "Left in the budgets", value: `− ${whole(data.rest)}`, tone: "" }]
      : []),
  ];
  const mark = "w-2 h-[18px] rounded-sm flex-shrink-0";

  return (
    <section aria-labelledby="ahead-title" className={`${card} p-6 sm:p-7 flex flex-col gap-6`}>
      <div className="flex flex-wrap items-center gap-x-10 gap-y-6">
        <div className="flex-[4_1_300px] min-w-0">
          {data.end_balance === null ? (
            <h2 id="ahead-title" className="text-xl font-medium text-foreground">Still to come this month</h2>
          ) : (
            <>
              <h2 id="ahead-title" className="text-xl font-medium text-foreground">
                On the {ordinal(lastDay)} you will have about
              </h2>
              <BigFigure text={whole(data.end_balance)} max={96}
                         className={data.end_balance < 0 ? "text-error" : "text-foreground"} />
              <dl className="mt-5 tabular-nums">
                {steps.map((s) => (
                  <div key={s.label} className="flex justify-between gap-4 py-2.5 border-t border-border">
                    <dt className="text-foreground-muted">{s.label}</dt>
                    <dd className={`whitespace-nowrap font-medium ${s.tone || "text-foreground"}`}>{s.value}</dd>
                  </div>
                ))}
              </dl>
            </>
          )}
          {coming.length === 0 && (
            <p className="mt-3 text-sm text-foreground-muted">
              No bill or salary left this month. One that comes every month shows up here after three payments.
            </p>
          )}
          {data.not_counted.length > 0 && (
            <p className="mt-3 text-sm text-warning">
              Not counted: {data.not_counted.map(nameOf).join(", ")}. The amount changes too much from month to month to guess it.
            </p>
          )}
          {data.end_balance !== null && (
            <p className="mt-3 text-sm text-foreground-muted">
              Bank accounts and cash only, before anything you invest or move to savings.
              {data.has_budgets
                ? " Spending outside the monthly budgets is not guessed, only its bills are."
                : " Everyday spending is not counted: set monthly budgets to include it."}
            </p>
          )}
          <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-sm text-foreground-muted">
            <span className="flex items-center gap-2"><span className={`${mark} bg-foreground`} />Today</span>
            {data.bills.length > 0 && (
              <span className="flex items-center gap-2">
                <span className={`${mark} bg-chart-out`} />A bill to come, longer when it is bigger
              </span>
            )}
            {data.income.length > 0 && (
              <span className="flex items-center gap-2"><span className={`${mark} bg-emerald-500`} />Money to come in</span>
            )}
          </div>
        </div>
        <div className="flex-[6_1_340px] min-w-0">
          <MonthDial days={lastDay} today={lastDay - data.days_left} events={events} money={whole}
                     title="Bills to come" figure={whole(data.bills_total)}
                     note={data.bills.length === 0 ? "nothing left to pay" : `${data.bills.length} before the month ends`} />
        </div>
      </div>

      {coming.length > 0 && !listOpen && (
        <ul className="sm:hidden tabular-nums">
          {coming.map((c) => (
            <li key={`${c.sign}${c.name}|${c.due_date}`} className="flex gap-3 py-2.5 border-t border-border">
              <span className="w-7 text-foreground-muted">{dayOf(c.due_date)}</span>
              <span className="flex-1 min-w-0 text-foreground">
                <span className="block truncate">{c.name}</span>
                {c.late && <span className="block text-xs text-warning">Usually here by now, not seen yet</span>}
              </span>
              <span className={c.sign ? "text-success" : "text-foreground"}>{c.sign}{money(c.amount)}</span>
            </li>
          ))}
        </ul>
      )}
      <Button variant="outline" onClick={() => setListOpen(!listOpen)} aria-expanded={listOpen} className="self-start">
        {listOpen ? "Hide the bills list" : "Open the bills list: add or hide a bill"}
      </Button>
      {listOpen && <UpcomingBills className="border-t border-border pt-5" />}
    </section>
  );
}
