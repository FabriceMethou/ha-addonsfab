// The sections of Reports › Review that only read their own part of the
// review: budgets, what you own, loans and savings goals.
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { format } from "date-fns";
import { Landmark, PiggyBank, Target } from "lucide-react";
import { Button, Card, Progress } from "../shadcn";
import { formatCurrency } from "../../lib/utils";
import { BudgetSquares, BudgetSquaresLegend, NetWorthLine } from "./ReviewCharts";

type Money = (amount: number) => string;

/** Her rule for amounts (2.41.0): green for good money, red for money
 *  going out or lost, grey for nothing. `good` says whether a positive
 *  amount is good (money in, saved) or not (money out). */
export function tone(amount: number | null | undefined, good = true) {
  if (amount == null || Math.abs(amount) < 0.005)
    return "text-foreground-muted";
  return amount > 0 === good ? "text-success" : "text-error";
}

/** "+€120.00" / "−€80.00": a difference, always signed. */
export function signed(amount: number, currency: string) {
  const text = formatCurrency(Math.abs(amount), currency);
  if (Math.abs(amount) < 0.005) return text;
  return `${amount > 0 ? "+" : "−"}${text}`;
}

export function Section({
  icon,
  title,
  sentence,
  children,
}: {
  icon: ReactNode;
  title: string;
  sentence?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Card className="p-6 rounded-xl border border-border bg-card/50 break-inside-avoid">
      <h3 className="text-lg font-semibold text-foreground flex items-center gap-2">
        {icon}
        {title}
      </h3>
      {sentence && (
        <p className="text-sm text-foreground-muted mt-1 mb-4">{sentence}</p>
      )}
      <div className={sentence ? "" : "mt-4"}>{children}</div>
    </Card>
  );
}

export function BudgetsSection({ budgets, year, money }: { budgets: any; year: number; money: Money }) {
  return (
    <Section
      icon={<Target className="w-5 h-5 text-primary" />}
      title="Budgets"
      sentence={
        budgets.budgets.length === 0
          ? undefined
          : budgets.kind === "year"
            ? `How many of the ${budgets.finished_months} finished months each budget was kept.`
            : budgets.in_progress
              ? "The month is not over: what is spent so far."
              : "Each budget for the month."
      }
    >
      {budgets.budgets.length === 0 ? (
        <p className="text-sm text-foreground-muted">
          No budgets yet: set them in{" "}
          <Link to="/budgets" className="text-primary underline">
            Budgets &amp; Savings goals
          </Link>
          .
        </p>
      ) : (
        <div className="space-y-3">
          {budgets.kind === "year" && <BudgetSquaresLegend />}
          {budgets.budgets.map((b: any, i: number) => {
            const over =
              b.period === "monthly" && budgets.kind === "year"
                ? b.months_over.length > 0
                : !b.kept;
            return (
              <div
                key={i}
                className="border-b border-border last:border-0 pb-3"
              >
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-sm text-foreground">
                    {b.name}
                    {b.owner ? (
                      <span className="text-foreground-muted">
                        {" "}
                        · {b.owner}
                      </span>
                    ) : null}
                    {b.period === "yearly" && (
                      <span className="text-foreground-muted">
                        {" "}
                        · yearly budget
                      </span>
                    )}
                  </span>
                  <span className="text-sm tabular-nums text-foreground">
                    {money(b.spent)}{" "}
                    <span className="text-foreground-muted">
                      of {money(b.budget)}
                    </span>
                  </span>
                </div>
                {b.by_month ? (
                  <BudgetSquares statuses={b.by_month} year={year} />
                ) : (
                  // As on the Budgets page: grey, red only once over.
                  <div className="mt-1 h-1.5 rounded-full bg-border print-keep">
                    <div
                      className={`h-full rounded-full ${b.spent > b.budget ? "bg-error" : "bg-foreground-subtle/50"}`}
                      style={{ width: `${Math.min(100, b.budget > 0 ? (b.spent / b.budget) * 100 : 0)}%` }}
                    />
                  </div>
                )}
                <p
                  className={`text-xs mt-1 ${over ? "text-error" : "text-foreground-muted"}`}
                >
                  {b.period === "monthly" && budgets.kind === "year"
                    ? b.months === 0
                      ? "Not in place in a finished month yet."
                      : `Kept ${b.months_kept} month${b.months_kept === 1 ? "" : "s"} out of ${b.months}` +
                        (b.months_over.length
                          ? `, over in ${b.months_over.join(", ")}`
                          : "")
                    : b.kept
                      ? `${money(b.difference)} left`
                      : `${money(-b.difference)} over`}
                </p>
              </div>
            );
          })}
        </div>
      )}
    </Section>
  );
}

export function WhatYouOwnSection({
  netWorth,
  investments,
  currency,
  money,
  onOpenTab,
}: {
  netWorth: any;
  investments: any;
  currency: string;
  money: Money;
  onOpenTab: (tab: string) => void;
}) {
  return (
    <Section
      icon={<Landmark className="w-5 h-5 text-primary" />}
      title="What you own"
      sentence="Everything on your accounts and investments, minus what you owe."
    >
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div>
          <p className="text-xs text-foreground-muted">At the start</p>
          <p className="text-xl font-semibold tabular-nums text-foreground">
            {money(netWorth.start)}
          </p>
        </div>
        <div>
          <p className="text-xs text-foreground-muted">At the end</p>
          <p className="text-xl font-semibold tabular-nums text-foreground">
            {money(netWorth.end)}
          </p>
        </div>
        <div>
          <p className="text-xs text-foreground-muted">Change</p>
          <p
            className={`text-xl font-semibold tabular-nums ${tone(netWorth.change)}`}
          >
            {signed(netWorth.change, currency)}
          </p>
        </div>
      </div>
      <div className="mt-4">
        <NetWorthLine series={netWorth.series} currency={currency} />
      </div>
      {investments && (
        <div className="mt-5 pt-4 border-t border-border grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <p className="text-xs text-foreground-muted">
              Investments’ return
            </p>
            <p
              className={`text-lg font-semibold tabular-nums ${tone(investments.yearly_return_pct ?? investments.period_return_pct)}`}
            >
              {investments.yearly_return_pct != null
                ? `${investments.yearly_return_pct > 0 ? "+" : ""}${investments.yearly_return_pct}% a year`
                : investments.period_return_pct != null
                  ? `${investments.period_return_pct > 0 ? "+" : ""}${investments.period_return_pct}% in this period`
                  : "—"}
            </p>
          </div>
          <div>
            <p className="text-xs text-foreground-muted">
              Gain or loss in value
            </p>
            <p
              className={`text-lg font-semibold tabular-nums ${tone(investments.market_gain)}`}
            >
              {signed(investments.market_gain, currency)}
            </p>
          </div>
          <div>
            <p className="text-xs text-foreground-muted">
              Dividends received
            </p>
            <p
              className={`text-lg font-semibold tabular-nums ${tone(investments.dividends)}`}
            >
              {money(investments.dividends)}
            </p>
          </div>
        </div>
      )}
      <div className="flex flex-wrap gap-2 mt-4 no-print">
        <Button
          variant="outline"
          size="sm"
          onClick={() => onOpenTab("networth")}
        >
          Net worth history
        </Button>
        {investments && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => onOpenTab("investments")}
          >
            Investments in detail
          </Button>
        )}
      </div>
    </Section>
  );
}

export function LoansSection({ loans, money }: { loans: any[]; money: Money }) {
  return (
    <Section
      icon={<Landmark className="w-5 h-5 text-primary" />}
      title="Loans"
      sentence={
        loans.length
          ? "Repaid in the period, and what is still owed today."
          : undefined
      }
    >
      {loans.length === 0 ? (
        <p className="text-sm text-foreground-muted">
          No loans. Loans are kept on the{" "}
          <Link to="/debts" className="text-primary underline">
            Debts
          </Link>{" "}
          page.
        </p>
      ) : (
        loans.map((loan: any) => (
          <div
            key={loan.name}
            className="border-b border-border last:border-0 py-2"
          >
            <p className="text-sm text-foreground">{loan.name}</p>
            <p className="text-xs text-foreground-muted">
              {loan.payments === 0
                ? "No payment in this period"
                : `Repaid ${money(loan.capital_repaid)}, plus ${money(loan.interest_paid)} interest`}
              {" · "}
              {loan.owed_today === null ? "since deleted from your loans" : `still owed today ${money(loan.owed_today)}`}
            </p>
          </div>
        ))
      )}
    </Section>
  );
}

export function GoalsSection({ goals, money }: { goals: any[]; money: Money }) {
  return (
    <Section
      icon={<PiggyBank className="w-5 h-5 text-primary" />}
      title="Savings goals"
      sentence={
        goals.length
          ? "Put aside in the period, and where each goal stands today."
          : undefined
      }
    >
      {goals.length === 0 ? (
        <p className="text-sm text-foreground-muted">
          No savings goals yet: create one in{" "}
          <Link to="/envelopes" className="text-primary underline">
            Budgets &amp; Savings goals
          </Link>
          .
        </p>
      ) : (
        goals.map((goal: any) => (
          <div
            key={goal.name}
            className="border-b border-border last:border-0 py-2"
          >
            <div className="flex justify-between gap-3">
              <span className="text-sm text-foreground">{goal.name}</span>
              <span className="text-sm tabular-nums text-foreground">
                {money(goal.kind === "invest" ? goal.put_in : goal.saved)}
                {goal.target > 0 && (
                  <span className="text-foreground-muted">
                    {" "}
                    of {money(goal.target)}
                  </span>
                )}
              </span>
            </div>
            {goal.target > 0 && (
              <Progress
                value={goal.saved}
                max={goal.target}
                size="sm"
                className="mt-1 print-keep"
              />
            )}
            <p className="text-xs text-foreground-muted mt-1">
              {goal.kind === "invest"
                ? goal.put_in > 0
                  ? `${money(goal.put_in)} invested in this period · worth ${money(goal.saved)} today`
                  : `Nothing invested in this period · worth ${money(goal.saved)} today`
                : goal.put_in > 0
                  ? `${money(goal.put_in)} put aside in this period`
                  : "Nothing put aside in this period"}
              {goal.deadline &&
                ` · for ${format(new Date(goal.deadline), "d MMMM yyyy")}`}
            </p>
          </div>
        ))
      )}
    </Section>
  );
}
