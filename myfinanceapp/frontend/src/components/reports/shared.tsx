// Reports: helpers the tabs share.
import type { SunburstSlice } from "../CategorySunburst";
import { Card, Spinner } from "../shadcn";
import { TrendingUp, TrendingDown } from "lucide-react";
import { format } from "date-fns";
import { sliceMoney } from "../../lib/money";

// Enhanced KPI Card with percentage changes (matching Dashboard style)
export function KPICard({
  title,
  value,
  change,
  changeLabel,
  icon,
  iconColor,
  colorClass,
  loading,
}: any) {
  const isPositive = change && change > 0;
  const isNegative = change && change < 0;

  return (
    <Card className="relative overflow-hidden p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
      {/* Background gradient effect */}
      <div
        className={`absolute top-0 right-0 w-32 h-32 ${iconColor} opacity-5 blur-3xl rounded-full`}
      />

      <div className="relative">
        <div className="flex items-start justify-between mb-4">
          <div className={`p-3 rounded-lg ${iconColor} bg-opacity-10`}>
            {icon}
          </div>
          {change !== undefined && (
            <div
              className={`flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium ${
                isPositive
                  ? "bg-success/10 text-success"
                  : isNegative
                    ? "bg-error/10 text-error"
                    : "bg-foreground-muted/10 text-foreground-muted"
              }`}
            >
              {isPositive && <TrendingUp size={12} />}
              {isNegative && <TrendingDown size={12} />}
              {change > 0 ? "+" : ""}
              {change.toFixed(1)}%
            </div>
          )}
        </div>

        <div>
          <p className="text-sm text-foreground-muted mb-1">{title}</p>
          {loading ? (
            <div className="h-8 flex items-center">
              <Spinner className="w-5 h-5" />
            </div>
          ) : (
            <p
              className={`text-2xl font-bold ${colorClass || "text-foreground"}`}
            >
              {value}
            </p>
          )}
          {changeLabel && (
            <p className="text-xs text-foreground-muted mt-1">{changeLabel}</p>
          )}
        </div>
      </div>
    </Card>
  );
}

// Duration presets for the period filters ("Custom Range" is appended by the
// PeriodFilter component itself)
export const MONTH_PRESETS = [
  { value: "3", label: "3 Months" },
  { value: "6", label: "6 Months" },
  { value: "12", label: "12 Months" },
  { value: "24", label: "24 Months" },
];

export const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
].map((label, idx) => ({ value: (idx + 1).toString(), label }));

export const NET_WORTH_PRESETS = [
  { value: "6", label: "6 Months" },
  { value: "12", label: "12 Months" },
  { value: "24", label: "2 Years" },
  { value: "36", label: "3 Years" },
  { value: "60", label: "5 Years" },
];

// Series colors for the stacked monthly subcategory chart
export const SUBCATEGORY_COLORS = [
  "#ef4444",
  "#f59e0b",
  "#10b981",
  "#3b82f6",
  "#8b5cf6",
  "#ec4899",
  "#06b6d4",
  "#84cc16",
];

// ── Spending trends ──────────────────────────────────────────────────────────

/** What kind of change a category's last complete month is (see the API). */
export const CHANGE_LABELS: Record<
  string,
  { text: string; variant: "error" | "success" | "warning" | "outline" }
> = {
  above: { text: "Above usual", variant: "error" },
  below: { text: "Below usual", variant: "success" },
  rising: { text: "Rising", variant: "error" },
  falling: { text: "Falling", variant: "success" },
  new: { text: "New", variant: "warning" },
  occasional: { text: "Occasional", variant: "outline" },
  usual: { text: "As usual", variant: "outline" },
};

/** "Oct 26", with "(so far)" for the month in progress. */
export function trendMonthLabel(month: { date: string; complete: boolean }) {
  const label = format(new Date(`${month.date}-01T00:00:00`), "MMM yy");
  if (month.complete) return label;
  return month.date === format(new Date(), "yyyy-MM")
    ? `${label} (so far)`
    : `${label} (part)`;
}

/** The months of a category as a small line, last month marked. */
export function Sparkline({ values }: { values: number[] }) {
  const width = 80;
  const height = 24;
  const max = Math.max(...values, 0);
  const min = Math.min(...values, 0);
  const span = max - min || 1;
  const points = values.map((v, i) => [
    values.length > 1 ? (i / (values.length - 1)) * (width - 4) + 2 : width / 2,
    height - 2 - ((v - min) / span) * (height - 4),
  ]);
  const [lastX, lastY] = points[points.length - 1] || [0, 0];
  return (
    <svg width={width} height={height} aria-hidden="true" className="text-primary">
      <polyline
        points={points.map((p) => p.join(",")).join(" ")}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.5}
        strokeLinejoin="round"
      />
      <circle cx={lastX} cy={lastY} r={2.5} fill="currentColor" />
    </svg>
  );
}

// Category/subcategory breakdowns come back from the API as
// [{ category, <amountKey>, subcategories: [{ category, <amountKey> }] }]
export function toSunburstSlices(
  categories: any[] | undefined,
  amountKey: "total" | "amount",
): SunburstSlice[] {
  return (categories || []).map((cat: any) => ({
    name: cat.category,
    value: sliceMoney(cat[amountKey] ?? 0),
    subcategories: (cat.subcategories || []).map((sub: any) => ({
      name: sub.category,
      value: sliceMoney(sub[amountKey] ?? 0),
    })),
  }));
}
