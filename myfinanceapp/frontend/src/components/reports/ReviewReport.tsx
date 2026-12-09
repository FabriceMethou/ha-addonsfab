// Reports › Review (2.39.0): a month or a year on one page, for the monthly
// and yearly reviews. Every figure comes from the same rules as the other
// tabs (app/review.py), so they always agree.
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { format, subMonths } from "date-fns";
import {
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  Activity,
  Landmark,
  PiggyBank,
  Printer,
  Sparkles,
  Target,
  TrendingUp,
  Wallet,
} from "lucide-react";
import {
  Button,
  Card,
  Progress,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Spinner,
} from "../shadcn";
import QueryError from "../QueryError";
import { reportsAPI } from "../../services/api";
import { formatCurrency } from "../../lib/utils";
import "../../styles/print.css";
import {
  BudgetSquares,
  BudgetSquaresLegend,
  CategoryBars,
  MonthByMonth,
  NetWorthLine,
  PaceChart,
} from "./ReviewCharts";

const MONTHS = Array.from({ length: 12 }, (_, i) => ({
  value: String(i + 1),
  label: format(new Date(2000, i, 1), "MMMM"),
}));

type Line = {
  id: number;
  date: string;
  recipient: string;
  description: string;
  category: string;
  subcategory: string;
  account: string;
  owner: string;
  amount: number;
};

/** Her rule for amounts (2.41.0): green for good money, red for money
 *  going out or lost, grey for nothing. `good` says whether a positive
 *  amount is good (money in, saved) or not (money out). */
function tone(amount: number | null | undefined, good = true) {
  if (amount == null || Math.abs(amount) < 0.005)
    return "text-foreground-muted";
  return amount > 0 === good ? "text-success" : "text-error";
}

/** "+€120.00" / "−€80.00": a difference, always signed. */
function signed(amount: number, currency: string) {
  const text = formatCurrency(Math.abs(amount), currency);
  if (Math.abs(amount) < 0.005) return text;
  return `${amount > 0 ? "+" : "−"}${text}`;
}

function Section({
  icon,
  title,
  sentence,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  sentence?: React.ReactNode;
  children: React.ReactNode;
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

export default function ReviewReport({
  owners,
  onOpenTab,
}: {
  owners?: any[];
  onOpenTab: (tab: string) => void;
}) {
  const navigate = useNavigate();
  // The last finished month by default: the one a monthly review is about.
  const lastMonth = subMonths(new Date(), 1);
  const [kind, setKind] = useState<"month" | "year">("month");
  const [year, setYear] = useState(String(lastMonth.getFullYear()));
  const [month, setMonth] = useState(String(lastMonth.getMonth() + 1));
  const [ownerId, setOwnerId] = useState("");

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ["report-review", kind, year, month, ownerId],
    queryFn: async () =>
      (
        await reportsAPI.getReview({
          year: Number(year),
          ...(kind === "month" ? { month: Number(month) } : {}),
          ...(ownerId ? { owner_id: Number(ownerId) } : {}),
        })
      ).data,
  });

  const thisYear = new Date().getFullYear();
  const firstYear = Math.min(data?.first_year ?? thisYear - 4, Number(year));
  const years = Array.from({ length: thisYear - firstYear + 1 }, (_, i) =>
    String(thisYear - i),
  );
  // A month that has not started is not offered.
  const months =
    Number(year) === thisYear
      ? MONTHS.filter((m) => Number(m.value) <= new Date().getMonth() + 1)
      : MONTHS;

  const currency = data?.currency || "EUR";
  const money = (amount: number) => formatCurrency(amount, currency);
  const period = data?.period;
  const openLines = (filters: Record<string, string | undefined>) =>
    navigate("/transactions", {
      state: {
        presetFilters: {
          start_date: period?.start_date,
          end_date: period?.end_date,
          ...filters,
        },
      },
    });

  const controls = (
    <div className="flex flex-wrap items-end gap-3 no-print">
      <div
        role="group"
        aria-label="Review a month or a whole year"
        className="flex rounded-lg border border-border overflow-hidden"
      >
        {(["month", "year"] as const).map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={kind === value}
            onClick={() => setKind(value)}
            className={`px-4 h-10 text-sm ${
              kind === value
                ? "bg-primary text-white"
                : "text-foreground-muted hover:text-foreground"
            }`}
          >
            {value === "month" ? "A month" : "A whole year"}
          </button>
        ))}
      </div>
      {kind === "month" && (
        <Select value={month} onValueChange={(value) => setMonth(value)}>
          <SelectTrigger className="w-full sm:w-[150px]" aria-label="Month">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {months.map((m) => (
              <SelectItem key={m.value} value={m.value}>
                {m.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
      <Select
        value={year}
        onValueChange={(value) => {
          setYear(value);
          // This year's months stop at this month.
          if (
            Number(value) === thisYear &&
            Number(month) > new Date().getMonth() + 1
          )
            setMonth(String(new Date().getMonth() + 1));
        }}
      >
        <SelectTrigger className="w-full sm:w-[110px]" aria-label="Year">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {years.map((y) => (
            <SelectItem key={y} value={y}>
              {y}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {owners && owners.length > 1 && (
        <Select value={ownerId} onValueChange={setOwnerId}>
          <SelectTrigger
            className="w-full sm:w-[150px]"
            aria-label="Whose money"
          >
            <SelectValue placeholder="Both of you" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="">Both of you</SelectItem>
            {owners.map((owner: any) => (
              <SelectItem key={owner.id} value={String(owner.id)}>
                {owner.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
      <Button
        variant="outline"
        onClick={() => window.print()}
        disabled={!data}
        className="ml-auto"
      >
        <Printer className="w-4 h-4 mr-2" />
        Print / Save as PDF
      </Button>
    </div>
  );

  if (isLoading)
    return (
      <div className="space-y-6">
        {controls}
        <div className="flex justify-center py-16">
          <Spinner />
        </div>
      </div>
    );
  if (isError || !data)
    return (
      <div className="space-y-6">
        {controls}
        <QueryError
          message={`Could not load the review: ${(error as any)?.response?.data?.detail || (error as any)?.message || ""}`}
          onRetry={() => refetch()}
        />
      </div>
    );

  const totals = data.totals;
  const comparisons: any[] = period.comparisons.map(
    (c: any) => data.compared[c.key],
  );
  const lastYear = data.compared.last_year;
  // The sentence compares a month with the month before, a year with the
  // year before, and only with a period that was tracked (2.39.1).
  const against =
    period.kind === "month" && data.compared.previous?.lines > 0
      ? data.compared.previous
      : lastYear;
  const savedMore = totals.savings - against.savings;
  const whoseLabel = ownerId
    ? owners?.find((o: any) => String(o.id) === ownerId)?.name
    : null;

  // ── 1. The answer ──────────────────────────────────────────────────────
  const answer =
    totals.income <= 0 && totals.expenses <= 0 ? (
      <>Nothing was recorded in {period.label}.</>
    ) : totals.savings >= 0 ? (
      <>
        In {period.label}
        {whoseLabel ? `, ${whoseLabel}` : " you"} saved{" "}
        <strong className={tone(totals.savings)}>
          {money(totals.savings)}
        </strong>
        {totals.savings_rate != null && (
          <>, {totals.savings_rate}% of what came in</>
        )}
        {against.lines > 0 && Math.abs(savedMore) >= 1 && (
          <>
            : {money(Math.abs(savedMore))} {savedMore > 0 ? "more" : "less"}{" "}
            than in {against.label}
          </>
        )}
        .
      </>
    ) : (
      <>
        In {period.label},{" "}
        <strong className="text-error">{money(-totals.savings)}</strong> more
        went out than came in
        {against.lines > 0 && Math.abs(savedMore) >= 1 && (
          <>
            {" "}
            ({savedMore > 0 ? "better" : "worse"} than {against.label} by{" "}
            {money(Math.abs(savedMore))})
          </>
        )}
        .
      </>
    );

  // ── 2. In, out, saved ──────────────────────────────────────────────────
  const figures = [
    {
      key: "income",
      title: "Money in",
      hint: "Salaries and other income",
      up: "good",
    },
    {
      key: "expenses",
      title: "Money out",
      hint: "Spending, refunds deducted",
      up: "bad",
    },
    {
      key: "savings",
      title: "Saved",
      hint: "Money in minus money out",
      up: "good",
    },
  ] as const;

  const changes = data.changes;
  // "Debt" counts loan payments too in these views (2.42.1), as the Debt
  // budget does: say so where it does.
  const categoryLabel = (name: string) =>
    name === "Debt" && data.debt_with_loans
      ? "Debt (with loans paid back)"
      : name;
  // Something earlier to compare with: a last year with lines, or two usual months.
  const comparable =
    changes.against === "last_year" ? lastYear.lines > 0 : changes.months >= 2;
  const budgets = data.budgets;
  const reviewedYear = Number(period.start_date.slice(0, 4));
  const reviewedMonth = Number(period.start_date.slice(5, 7));
  // What the charts compare with, when there is something to compare with.
  const comparedLabel =
    changes.against === "last_year"
      ? lastYear.lines > 0
        ? `${lastYear.label}${period.partial ? " (same dates)" : ""}`
        : null
      : changes.months >= 2
        ? "Usual month"
        : null;
  const pickMonth = (key: string) => {
    setKind("month");
    setYear(key.slice(0, 4));
    setMonth(String(Number(key.slice(5, 7))));
  };

  const lineRow = (line: Line) => (
    <button
      key={line.id}
      type="button"
      onClick={() =>
        openLines({
          recipient: line.recipient || undefined,
          category_name: line.category,
        })
      }
      className="w-full flex items-center gap-3 py-2 text-left border-b border-border last:border-0 hover:bg-card/50 rounded"
    >
      <span className="text-xs text-foreground-muted tabular-nums w-20 shrink-0">
        {format(new Date(line.date), "d MMM")}
      </span>
      <span className="flex-1 min-w-0">
        <span className="block text-sm text-foreground truncate">
          {line.recipient || line.description || "—"}
        </span>
        <span className="block text-xs text-foreground-muted truncate">
          {line.category} › {line.subcategory}
          {line.owner && !ownerId ? ` · ${line.owner}` : ""}
        </span>
      </span>
      <span className="text-sm text-foreground tabular-nums text-right">
        {money(line.amount)}
      </span>
    </button>
  );

  return (
    <div className="space-y-6" id="review-print">
      {controls}

      {/* On paper: what this is */}
      <h2 className="print-only text-xl font-semibold">
        Review — {period.label}
        {whoseLabel ? ` — ${whoseLabel}` : ""}
      </h2>

      <Card className="p-6 rounded-xl border border-border bg-card/50">
        <p className="text-lg text-foreground">{answer}</p>
        {period.partial && comparisons.some((c) => c.lines > 0) && (
          <p className="text-sm text-foreground-muted mt-2">
            {period.label} is not over yet: it is compared with the same days of{" "}
            {comparisons
              .filter((c) => c.lines > 0)
              .map((c) => c.label)
              .join(" and of ")}
            .
          </p>
        )}
      </Card>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        {figures.map((f) => (
          <Card
            key={f.key}
            className="p-5 rounded-xl border border-border bg-card/50"
          >
            <p className="text-sm text-foreground-muted">{f.title}</p>
            <p
              className={`text-2xl font-semibold tabular-nums mt-1 ${tone(totals[f.key], f.up === "good")}`}
            >
              {money(totals[f.key])}
            </p>
            <p className="text-xs text-foreground-muted mb-3">{f.hint}</p>
            {/* Paid back on loans: money that left, not spending (2.41.1) */}
            {f.key === "expenses" && data.loan_repaid > 0.005 && (
              <p className="text-xs text-foreground-muted -mt-2 mb-3">
                Also paid back on loans:{" "}
                <span className="text-error tabular-nums font-semibold">
                  {money(data.loan_repaid)}
                </span>
                <br />
                Not spending: it makes what you owe smaller.
              </p>
            )}
            {comparisons.map((c) => {
              const difference = totals[f.key] - c[f.key];
              const good = f.up === "good" ? difference > 0 : difference < 0;
              return (
                <p key={c.key} className="text-xs flex justify-between gap-2">
                  <span className="text-foreground-muted">
                    Against {c.label}
                  </span>
                  {c.lines === 0 ? (
                    <span className="text-foreground-muted">Not tracked</span>
                  ) : (
                    <span
                      className={`tabular-nums ${
                        Math.abs(difference) < 0.5
                          ? "text-foreground-muted"
                          : good
                            ? "text-success"
                            : "text-error"
                      }`}
                    >
                      {signed(difference, currency)}
                    </span>
                  )}
                </p>
              );
            })}
          </Card>
        ))}
        <Card className="p-5 rounded-xl border border-border bg-card/50">
          <p className="text-sm text-foreground-muted">
            Share of money in saved
          </p>
          <p
            className={`text-2xl font-semibold tabular-nums mt-1 ${tone(totals.savings_rate)}`}
          >
            {totals.savings_rate == null ? "—" : `${totals.savings_rate}%`}
          </p>
          <p className="text-xs text-foreground-muted mb-3">
            Saved, out of every 100 that came in
          </p>
          {comparisons.map((c) => (
            <p key={c.key} className="text-xs flex justify-between gap-2">
              <span className="text-foreground-muted">In {c.label}</span>
              <span className="tabular-nums text-foreground">
                {c.lines === 0
                  ? "Not tracked"
                  : c.savings_rate == null
                    ? "—"
                    : `${c.savings_rate}%`}
              </span>
            </p>
          ))}
        </Card>
      </div>

      {/* ── Where the money went (2.42.1): spent, invested, paid back, kept ── */}
      <Section
        icon={<Wallet className="w-5 h-5 text-primary" />}
        title="Where the money went"
        sentence={`What came in (${money(totals.income)}) and what became of it.`}
      >
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            {
              label: "Spent",
              value: data.where_money_went.spent,
              hint: "Money out, as above",
              tone: tone(data.where_money_went.spent, false),
            },
            {
              label: "Invested",
              value: data.where_money_went.invested,
              hint: "Put into investments, minus what was sold",
              tone: "text-foreground",
            },
            {
              label: "Paid back on loans",
              value: data.where_money_went.loan_repaid,
              hint: "What you owe went down by this",
              tone: "text-foreground",
            },
            {
              label: "Kept in cash",
              value: data.where_money_went.kept,
              hint:
                data.where_money_went.kept < -0.005
                  ? "Negative: taken from what you already had"
                  : "Left on your accounts",
              tone: tone(data.where_money_went.kept),
            },
          ].map((item) => (
            <div key={item.label}>
              <p className="text-xs text-foreground-muted">{item.label}</p>
              <p className={`text-xl font-semibold tabular-nums ${item.tone}`}>
                {money(item.value)}
              </p>
              <p className="text-xs text-foreground-muted">{item.hint}</p>
            </div>
          ))}
        </div>
      </Section>

      {/* ── Chart: month by month ────────────────────────────────────── */}
      <Section
        icon={<BarChart3 className="w-5 h-5 text-primary" />}
        title="Month by month"
        sentence={
          period.kind === "year"
            ? "Money in, money out and what was saved each month. Click a month to review it."
            : `The 12 months up to ${period.label}, which stands out. Click a month to review it.`
        }
      >
        {data.monthly.length === 0 ? (
          <p className="text-sm text-foreground-muted">
            No month of this period was tracked.
          </p>
        ) : (
          <MonthByMonth
            points={data.monthly}
            currency={currency}
            kind={period.kind}
            onPick={pickMonth}
          />
        )}
      </Section>

      {/* ── 3. What changed most ─────────────────────────────────────── */}
      <Section
        icon={<TrendingUp className="w-5 h-5 text-primary" />}
        title="What changed most"
        sentence={
          changes.against === "last_year"
            ? lastYear.lines === 0
              ? `Nothing to compare with: ${lastYear.label} was not tracked.`
              : `Spending by category, against ${lastYear.label}${period.partial ? " (same dates)" : ""}. Click a category to see its lines.`
            : changes.months >= 2
              ? `Spending by category, against a usual month (the middle value of the ${changes.months} months before). Click a category to see its lines.`
              : "Needs at least two earlier months of history to say what a usual month is."
        }
      >
        {comparable && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {(["up", "down"] as const).map((direction) => (
              <div key={direction}>
                <p className="text-sm font-semibold text-foreground mb-2 flex items-center gap-1">
                  {direction === "up" ? (
                    <ArrowUpRight className="w-4 h-4 text-error" />
                  ) : (
                    <ArrowDownRight className="w-4 h-4 text-success" />
                  )}
                  {direction === "up" ? "Spent more on" : "Spent less on"}
                </p>
                {changes[direction].length === 0 ? (
                  <p className="text-sm text-foreground-muted">Nothing.</p>
                ) : (
                  changes[direction].map((c: any) => (
                    <button
                      key={c.category}
                      type="button"
                      onClick={() => openLines({ category_name: c.category })}
                      className="w-full flex items-center gap-3 py-2 text-left border-b border-border last:border-0 hover:bg-card/50 rounded"
                    >
                      <span className="flex-1 text-sm text-foreground truncate">
                        {categoryLabel(c.category)}
                      </span>
                      <span className="text-xs text-foreground-muted tabular-nums">
                        {money(c.before)} → {money(c.now)}
                      </span>
                      <span
                        className={`text-sm tabular-nums w-28 text-right ${direction === "up" ? "text-error" : "text-success"}`}
                      >
                        {signed(c.difference, currency)}
                      </span>
                    </button>
                  ))
                )}
              </div>
            ))}
          </div>
        )}
      </Section>

      {/* ── Charts: where the money went, and its pace ───────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Section
          icon={<BarChart3 className="w-5 h-5 text-primary" />}
          title="By category"
          sentence={
            comparedLabel
              ? `Spending by category, beside ${comparedLabel === "Usual month" ? "a usual month" : comparedLabel}. Click a bar to see its lines.`
              : "Spending by category. Click a bar to see its lines."
          }
        >
          {data.by_category.length === 0 ? (
            <p className="text-sm text-foreground-muted">
              No spending in this period.
            </p>
          ) : (
            <CategoryBars
              categories={data.by_category.map((c: any) => ({
                ...c,
                label: categoryLabel(c.category),
              }))}
              currency={currency}
              periodLabel={period.label}
              comparedLabel={comparedLabel}
              onPick={(category) => openLines({ category_name: category })}
            />
          )}
        </Section>

        <Section
          icon={<Activity className="w-5 h-5 text-primary" />}
          title={
            period.kind === "month"
              ? "Spending through the month"
              : "Spending through the year"
          }
          sentence={
            comparedLabel
              ? period.kind === "month"
                ? "Added up day by day, against how a usual month goes: above the dotted line, you are spending faster than usual."
                : `Added up month by month, against ${lastYear.label}: above the dotted line, you are spending more than then.`
              : period.kind === "month"
                ? "Added up day by day."
                : "Added up month by month."
          }
        >
          <PaceChart
            kind={data.pace.kind}
            points={data.pace.points}
            currency={currency}
            year={reviewedYear}
            month={reviewedMonth}
            comparedLabel={comparedLabel}
          />
        </Section>
      </div>

      {/* ── 4. Biggest expenses / 5. Unusual purchases ───────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Section
          icon={<Wallet className="w-5 h-5 text-primary" />}
          title="Biggest expenses"
          sentence="The largest lines of the period, bills included. Click one to see it."
        >
          {data.biggest.length === 0 ? (
            <p className="text-sm text-foreground-muted">
              No spending in this period.
            </p>
          ) : (
            data.biggest.map(lineRow)
          )}
        </Section>

        <Section
          icon={<Sparkles className="w-5 h-5 text-warning" />}
          title="Unusual purchases"
          sentence={
            data.unusual.enough_history
              ? `Not a regular bill, and much bigger than what you usually pay for that kind of thing (over ${money(data.unusual.threshold)}, and at least 3 times the usual amount in its category).`
              : "Needs at least 20 purchases over the past year to know what is usual."
          }
        >
          {data.unusual.enough_history && data.unusual.lines.length === 0 ? (
            <p className="text-sm text-foreground-muted">
              Nothing out of the ordinary in this period.
            </p>
          ) : (
            data.unusual.lines.map(lineRow)
          )}
          {data.unusual.more > 0 && (
            <p className="text-xs text-foreground-muted mt-2">
              And {data.unusual.more} more, smaller.
            </p>
          )}
        </Section>
      </div>

      {/* ── 6. Budgets ───────────────────────────────────────────────── */}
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
                    <BudgetSquares statuses={b.by_month} year={reviewedYear} />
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

      {/* ── 7. What you own ──────────────────────────────────────────── */}
      <Section
        icon={<Landmark className="w-5 h-5 text-primary" />}
        title="What you own"
        sentence="Everything on your accounts and investments, minus what you owe."
      >
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <p className="text-xs text-foreground-muted">At the start</p>
            <p className="text-xl font-semibold tabular-nums text-foreground">
              {money(data.net_worth.start)}
            </p>
          </div>
          <div>
            <p className="text-xs text-foreground-muted">At the end</p>
            <p className="text-xl font-semibold tabular-nums text-foreground">
              {money(data.net_worth.end)}
            </p>
          </div>
          <div>
            <p className="text-xs text-foreground-muted">Change</p>
            <p
              className={`text-xl font-semibold tabular-nums ${tone(data.net_worth.change)}`}
            >
              {signed(data.net_worth.change, currency)}
            </p>
          </div>
        </div>
        <div className="mt-4">
          <NetWorthLine series={data.net_worth.series} currency={currency} />
        </div>
        {data.investments && (
          <div className="mt-5 pt-4 border-t border-border grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <p className="text-xs text-foreground-muted">
                Investments’ return
              </p>
              <p
                className={`text-lg font-semibold tabular-nums ${tone(data.investments.yearly_return_pct ?? data.investments.period_return_pct)}`}
              >
                {data.investments.yearly_return_pct != null
                  ? `${data.investments.yearly_return_pct > 0 ? "+" : ""}${data.investments.yearly_return_pct}% a year`
                  : data.investments.period_return_pct != null
                    ? `${data.investments.period_return_pct > 0 ? "+" : ""}${data.investments.period_return_pct}% in this period`
                    : "—"}
              </p>
            </div>
            <div>
              <p className="text-xs text-foreground-muted">
                Gain or loss in value
              </p>
              <p
                className={`text-lg font-semibold tabular-nums ${tone(data.investments.market_gain)}`}
              >
                {signed(data.investments.market_gain, currency)}
              </p>
            </div>
            <div>
              <p className="text-xs text-foreground-muted">
                Dividends received
              </p>
              <p
                className={`text-lg font-semibold tabular-nums ${tone(data.investments.dividends)}`}
              >
                {money(data.investments.dividends)}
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
          {data.investments && (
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

      {/* ── 8. Loans / 9. Savings goals ──────────────────────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Section
          icon={<Landmark className="w-5 h-5 text-primary" />}
          title="Loans"
          sentence={
            data.loans.length
              ? "Repaid in the period, and what is still owed today."
              : undefined
          }
        >
          {data.loans.length === 0 ? (
            <p className="text-sm text-foreground-muted">
              No loans. Loans are kept on the{" "}
              <Link to="/debts" className="text-primary underline">
                Debts
              </Link>{" "}
              page.
            </p>
          ) : (
            data.loans.map((loan: any) => (
              <div
                key={loan.name}
                className="border-b border-border last:border-0 py-2"
              >
                <p className="text-sm text-foreground">{loan.name}</p>
                <p className="text-xs text-foreground-muted">
                  {loan.payments === 0
                    ? "No payment in this period"
                    : `Repaid ${money(loan.capital_repaid)}, plus ${money(loan.interest_paid)} interest`}
                  {" · "}still owed today {money(loan.owed_today)}
                </p>
              </div>
            ))
          )}
        </Section>

        <Section
          icon={<PiggyBank className="w-5 h-5 text-primary" />}
          title="Savings goals"
          sentence={
            data.savings_goals.length
              ? "Put aside in the period, and where each goal stands today."
              : undefined
          }
        >
          {data.savings_goals.length === 0 ? (
            <p className="text-sm text-foreground-muted">
              No savings goals yet: create one in{" "}
              <Link to="/envelopes" className="text-primary underline">
                Budgets &amp; Savings goals
              </Link>
              .
            </p>
          ) : (
            data.savings_goals.map((goal: any) => (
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
      </div>
    </div>
  );
}
