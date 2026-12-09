// Reports: helpers the tabs share.
import type { CategorySlice } from "../CategoryBreakdown";
import { TooltipBox } from "./ReviewCharts";
import { useAppearance } from "../../contexts/AppearanceContext";
import { format } from "date-fns";
import { sliceMoney } from "../../lib/money";

/** A chart's hover panel in the app's style, for recharts' `content`. */
export function ChartTooltip({ active, payload, label, format: fmt }: any) {
  if (!active || !payload?.length) return null;
  return (
    <TooltipBox
      title={String(label ?? payload[0]?.payload?.name ?? "")}
      rows={payload.map((p: any) => ({ label: p.name, value: fmt(p.value), color: p.color }))}
    />
  );
}

// Duration presets for the period filters ("Custom range" is appended by the
// PeriodFilter component itself)
export const MONTH_PRESETS = [
  { value: "3", label: "3 months" },
  { value: "6", label: "6 months" },
  { value: "12", label: "12 months" },
  { value: "24", label: "24 months" },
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
  { value: "6", label: "6 months" },
  { value: "12", label: "12 months" },
  { value: "24", label: "2 years" },
  { value: "36", label: "3 years" },
  { value: "60", label: "5 years" },
];

// Colours for charts with several series (categories, tags), per theme.
// No red or green: in this app they mean money out / over and money in.
const SERIES_COLORS = {
  light: ["#3a5fc0", "#c4621c", "#7a5bb5", "#2f8a9c", "#a8862c", "#a3507f", "#5a6b8c", "#8a93a3"],
  dark: ["#5b8def", "#dd7f30", "#a48be0", "#5bb3c4", "#cfae4f", "#cf7fae", "#8fa0c2", "#7c8597"],
};

export function useSeriesColors(): string[] {
  return SERIES_COLORS[useAppearance().resolvedTheme];
}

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
export function toCategorySlices(
  categories: any[] | undefined,
  amountKey: "total" | "amount",
): CategorySlice[] {
  return (categories || []).map((cat: any) => ({
    name: cat.category,
    value: sliceMoney(cat[amountKey] ?? 0),
    subcategories: (cat.subcategories || []).map((sub: any) => ({
      name: sub.category,
      value: sliceMoney(sub[amountKey] ?? 0),
    })),
  }));
}
