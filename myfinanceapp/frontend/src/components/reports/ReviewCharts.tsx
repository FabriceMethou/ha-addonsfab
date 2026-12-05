// The charts of Reports › Review (2.40.0). Colours are chosen per look and
// theme (a hex in a class would stay the classic colour in the new look), and
// the money-in / money-out pair passed the dataviz palette validator on each
// background: lightness band, chroma, colour-blind separation, contrast.
import { format, parseISO } from "date-fns";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useAppearance } from "../../contexts/AppearanceContext";
import { formatCurrency } from "../../lib/utils";

type Colors = {
  in: string;
  out: string;
  compared: string;
  ink: string;
  muted: string;
  grid: string;
  good: string;
  bad: string;
  idle: string;
};

const COLORS: Record<"classic" | "light" | "dark", Colors> = {
  classic: {
    in: "#4f8ef7",
    out: "#ea7a2a",
    compared: "#7c8597",
    ink: "#e2e8f0",
    muted: "#94a3b8",
    grid: "rgba(255, 255, 255, 0.08)",
    good: "#10b981",
    bad: "#ef4444",
    idle: "rgba(148, 163, 184, 0.25)",
  },
  light: {
    in: "#3a5fc0",
    out: "#c4621c",
    compared: "#8a93a3",
    ink: "rgb(39, 49, 66)",
    muted: "rgb(86, 97, 115)",
    grid: "rgba(15, 23, 42, 0.08)",
    good: "rgb(42, 125, 93)",
    bad: "rgb(181, 71, 60)",
    idle: "rgba(15, 23, 42, 0.1)",
  },
  dark: {
    in: "#5b8def",
    out: "#dd7f30",
    compared: "#7c8597",
    ink: "rgb(221, 226, 234)",
    muted: "rgb(163, 172, 186)",
    grid: "rgba(255, 255, 255, 0.08)",
    good: "rgb(122, 207, 164)",
    bad: "rgb(238, 154, 146)",
    idle: "rgba(255, 255, 255, 0.1)",
  },
};

export function useChartColors(): Colors {
  const { isNew, resolvedTheme } = useAppearance();
  return COLORS[isNew ? resolvedTheme : "classic"];
}

/** "Jan", or "Jan 26" for January and the first month shown. */
function monthTick(month: string, first: boolean) {
  const date = parseISO(`${month}-01`);
  return first || date.getMonth() === 0
    ? format(date, "MMM yy")
    : format(date, "MMM");
}

/** "€12k": an axis label, short. */
export function shortMoney(value: number, currency: string) {
  return new Intl.NumberFormat(undefined, {
    style: "currency",
    currency,
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(value);
}

export function TooltipBox({
  title,
  rows,
}: {
  title: string;
  rows: { label: string; value: string; color?: string; dashed?: boolean }[];
}) {
  return (
    <div className="glass rounded-lg border border-border px-3 py-2 text-xs shadow-sm">
      <p className="font-semibold text-foreground mb-1">{title}</p>
      {rows.map((row) => (
        <p key={row.label} className="flex items-center gap-2 text-foreground">
          {row.color && (
            <span
              aria-hidden
              className="inline-block w-3 h-0.5"
              style={{
                background: row.dashed ? "transparent" : row.color,
                borderTop: row.dashed ? `2px dashed ${row.color}` : undefined,
                height: row.dashed ? 0 : 3,
              }}
            />
          )}
          <span className="text-foreground-muted">{row.label}</span>
          <span className="ml-auto tabular-nums pl-3">{row.value}</span>
        </p>
      ))}
    </div>
  );
}

export const axisProps = (colors: Colors) => ({
  stroke: colors.grid,
  tick: { fill: colors.muted, fontSize: 12 },
  tickLine: false,
});

// ── 1. Month by month ────────────────────────────────────────────────────

export type MonthPoint = {
  month: string;
  income: number;
  expenses: number;
  savings: number;
  partial: boolean;
  reviewed: boolean;
  last_year_savings: number | null;
};

export function MonthByMonth({
  points,
  currency,
  kind,
  onPick,
}: {
  points: MonthPoint[];
  currency: string;
  kind: "month" | "year";
  onPick: (month: string) => void;
}) {
  const colors = useChartColors();
  const money = (v: number) => formatCurrency(v, currency);
  const hasLastYear = points.some((p) => p.last_year_savings != null);
  const data = points.map((p, i) => ({
    ...p,
    tick: `${monthTick(p.month, i === 0)}${p.partial ? " (so far)" : ""}`,
  }));
  // Lighter: months other than the one reviewed, and a month not over yet
  // (its rent may be paid and its salary still to come).
  const opacity = (p: MonthPoint) =>
    (kind === "month" && !p.reviewed) || (kind === "year" && p.partial)
      ? 0.45
      : 1;

  return (
    <ResponsiveContainer width="100%" height={280}>
      <ComposedChart
        data={data}
        margin={{ top: 8, right: 8, bottom: 0, left: 0 }}
        barGap={2}
        onClick={(state: any) => {
          const month = state?.activePayload?.[0]?.payload?.month;
          if (month) onPick(month);
        }}
      >
        <CartesianGrid vertical={false} stroke={colors.grid} />
        <XAxis dataKey="tick" {...axisProps(colors)} />
        <YAxis
          {...axisProps(colors)}
          axisLine={false}
          width={64}
          tickFormatter={(v) => shortMoney(v, currency)}
        />
        <ReferenceLine y={0} stroke={colors.muted} />
        <Tooltip
          cursor={{ fill: colors.grid }}
          content={({ active, payload }) => {
            if (!active || !payload?.length) return null;
            const p = payload[0].payload as MonthPoint;
            return (
              <TooltipBox
                title={`${format(parseISO(`${p.month}-01`), "MMMM yyyy")}${p.partial ? " (so far)" : ""}`}
                rows={[
                  {
                    label: "Money in",
                    value: money(p.income),
                    color: colors.in,
                  },
                  {
                    label: "Money out",
                    value: money(p.expenses),
                    color: colors.out,
                  },
                  {
                    label: "Saved",
                    value: money(p.savings),
                    color: colors.ink,
                  },
                  ...(p.last_year_savings != null
                    ? [
                        {
                          label: "Saved a year before",
                          value: money(p.last_year_savings),
                          color: colors.compared,
                          dashed: true,
                        },
                      ]
                    : []),
                ]}
              />
            );
          }}
        />
        <Legend
          wrapperStyle={{ fontSize: 12, color: colors.muted }}
          iconSize={10}
        />
        <Bar
          dataKey="income"
          name="Money in"
          fill={colors.in}
          radius={[4, 4, 0, 0]}
          maxBarSize={28}
          cursor="pointer"
          isAnimationActive={false}
          shape={(props: any) => (
            <rect
              x={props.x}
              y={props.y}
              width={props.width}
              height={Math.max(0, props.height)}
              rx={3}
              fill={colors.in}
              fillOpacity={opacity(props.payload)}
            />
          )}
        />
        <Bar
          dataKey="expenses"
          name="Money out"
          fill={colors.out}
          radius={[4, 4, 0, 0]}
          maxBarSize={28}
          cursor="pointer"
          isAnimationActive={false}
          shape={(props: any) => (
            <rect
              x={props.x}
              y={props.y}
              width={props.width}
              height={Math.max(0, props.height)}
              rx={3}
              fill={colors.out}
              fillOpacity={opacity(props.payload)}
            />
          )}
        />
        <Line
          dataKey="savings"
          name="Saved"
          stroke={colors.ink}
          strokeWidth={2}
          dot={{ r: 3, fill: colors.ink, strokeWidth: 0 }}
          isAnimationActive={false}
        />
        {hasLastYear && (
          <Line
            dataKey="last_year_savings"
            name="Saved a year before"
            stroke={colors.compared}
            strokeWidth={2}
            strokeDasharray="4 4"
            dot={false}
            connectNulls
            isAnimationActive={false}
          />
        )}
      </ComposedChart>
    </ResponsiveContainer>
  );
}

// ── 2. Where the money went ──────────────────────────────────────────────

export type CategoryPoint = {
  category: string;
  /** What the bar says, when not the category's name ("Debt (with loans paid back)"). */
  label?: string;
  type_id: number | null;
  amount: number;
  compared: number | null;
};

const CATEGORY_BARS = 8;

export function CategoryBars({
  categories,
  currency,
  periodLabel,
  comparedLabel,
  onPick,
}: {
  categories: CategoryPoint[];
  currency: string;
  periodLabel: string;
  comparedLabel: string | null;
  onPick: (category: string) => void;
}) {
  const colors = useChartColors();
  const money = (v: number) => formatCurrency(v, currency);
  // The 8 biggest, then the rest together.
  const shown = categories.slice(0, CATEGORY_BARS);
  const rest = categories.slice(CATEGORY_BARS);
  const data = rest.length
    ? [
        ...shown,
        {
          category: `Other (${rest.length})`,
          label: `Other (${rest.length})`,
          type_id: null,
          amount: rest.reduce((sum, c) => sum + c.amount, 0),
          compared: comparedLabel
            ? rest.reduce((sum, c) => sum + (c.compared || 0), 0)
            : null,
        },
      ]
    : shown;
  const bars = data.map((c) => ({ ...c, label: c.label || c.category }));

  return (
    <ResponsiveContainer
      width="100%"
      height={Math.max(160, data.length * 44 + 40)}
    >
      <BarChart
        data={bars}
        layout="vertical"
        margin={{ top: 0, right: 16, bottom: 0, left: 0 }}
        barGap={2}
        onClick={(state: any) => {
          const point = state?.activePayload?.[0]?.payload as
            CategoryPoint | undefined;
          if (point?.type_id != null) onPick(point.category);
        }}
      >
        <CartesianGrid horizontal={false} stroke={colors.grid} />
        <XAxis
          type="number"
          {...axisProps(colors)}
          tickFormatter={(v) => shortMoney(v, currency)}
        />
        <YAxis
          type="category"
          dataKey="label"
          width={150}
          {...axisProps(colors)}
          axisLine={false}
          tick={{ fill: colors.ink, fontSize: 12 }}
        />
        <Tooltip
          cursor={{ fill: colors.grid }}
          content={({ active, payload }) => {
            if (!active || !payload?.length) return null;
            const p = payload[0].payload as CategoryPoint;
            return (
              <TooltipBox
                title={p.label || p.category}
                rows={[
                  {
                    label: periodLabel,
                    value: money(p.amount),
                    color: colors.out,
                  },
                  ...(comparedLabel && p.compared != null
                    ? [
                        {
                          label: comparedLabel,
                          value: money(p.compared),
                          color: colors.compared,
                        },
                      ]
                    : []),
                ]}
              />
            );
          }}
        />
        {comparedLabel && (
          <Legend
            wrapperStyle={{ fontSize: 12, color: colors.muted }}
            iconSize={10}
          />
        )}
        <Bar
          dataKey="amount"
          name={periodLabel}
          fill={colors.out}
          radius={[0, 4, 4, 0]}
          maxBarSize={16}
          cursor="pointer"
          isAnimationActive={false}
        />
        {comparedLabel && (
          <Bar
            dataKey="compared"
            name={comparedLabel}
            fill={colors.compared}
            radius={[0, 4, 4, 0]}
            maxBarSize={16}
            cursor="pointer"
            isAnimationActive={false}
          />
        )}
      </BarChart>
    </ResponsiveContainer>
  );
}

// ── 3. Spending through the month (or year) ──────────────────────────────

export type PacePoint = {
  at: number;
  spent: number | null;
  compared: number | null;
};

export function PaceChart({
  kind,
  points,
  currency,
  year,
  month,
  comparedLabel,
}: {
  kind: "day" | "month";
  points: PacePoint[];
  currency: string;
  year: number;
  month: number;
  comparedLabel: string | null;
}) {
  const colors = useChartColors();
  const money = (v: number) => formatCurrency(v, currency);
  const label = (at: number) =>
    kind === "day"
      ? format(new Date(year, month - 1, at), "d MMM")
      : format(new Date(year, at - 1, 1), "MMMM");
  const tick = (at: number) =>
    kind === "day" ? String(at) : format(new Date(year, at - 1, 1), "MMM");

  return (
    <ResponsiveContainer width="100%" height={240}>
      <LineChart
        data={points}
        margin={{ top: 8, right: 16, bottom: 0, left: 0 }}
      >
        <CartesianGrid vertical={false} stroke={colors.grid} />
        <XAxis
          dataKey="at"
          {...axisProps(colors)}
          tickFormatter={tick}
          interval={kind === "day" ? 4 : 0}
        />
        <YAxis
          {...axisProps(colors)}
          axisLine={false}
          width={64}
          tickFormatter={(v) => shortMoney(v, currency)}
        />
        <Tooltip
          cursor={{ stroke: colors.muted, strokeDasharray: "3 3" }}
          content={({ active, payload }) => {
            if (!active || !payload?.length) return null;
            const p = payload[0].payload as PacePoint;
            return (
              <TooltipBox
                title={`By ${label(p.at)}`}
                rows={[
                  ...(p.spent != null
                    ? [
                        {
                          label: "Spent",
                          value: money(p.spent),
                          color: colors.out,
                        },
                      ]
                    : []),
                  ...(comparedLabel && p.compared != null
                    ? [
                        {
                          label: comparedLabel,
                          value: money(p.compared),
                          color: colors.compared,
                          dashed: true,
                        },
                      ]
                    : []),
                ]}
              />
            );
          }}
        />
        <Legend
          wrapperStyle={{ fontSize: 12, color: colors.muted }}
          iconSize={10}
        />
        <Line
          dataKey="spent"
          name="Spent"
          stroke={colors.out}
          strokeWidth={2}
          dot={false}
          activeDot={{ r: 4 }}
          isAnimationActive={false}
        />
        {comparedLabel && (
          <Line
            dataKey="compared"
            name={comparedLabel}
            stroke={colors.compared}
            strokeWidth={2}
            strokeDasharray="4 4"
            dot={false}
            activeDot={{ r: 4 }}
            isAnimationActive={false}
          />
        )}
      </LineChart>
    </ResponsiveContainer>
  );
}

// ── 4. Budgets at a glance ───────────────────────────────────────────────

export type MonthStatus = "kept" | "over" | "running" | "none" | "future";

const STATUS_WORDS: Record<MonthStatus, string> = {
  kept: "kept",
  over: "over",
  running: "not over yet",
  none: "no budget yet",
  future: "to come",
};

export function BudgetSquares({
  statuses,
  year,
}: {
  statuses: MonthStatus[];
  year: number;
}) {
  const colors = useChartColors();
  const fill = (s: MonthStatus) =>
    s === "kept" ? colors.good : s === "over" ? colors.bad : colors.idle;
  return (
    <div className="flex gap-1 mt-2" role="list" aria-label="Month by month">
      {statuses.map((status, i) => {
        const name = format(new Date(year, i, 1), "MMMM");
        return (
          <div
            key={i}
            role="listitem"
            className="flex flex-col items-center gap-0.5"
          >
            <span
              title={`${name}: ${STATUS_WORDS[status]}`}
              aria-label={`${name}: ${STATUS_WORDS[status]}`}
              className="print-keep block w-6 h-6 rounded text-[10px] leading-6 text-center font-semibold"
              style={{
                background: fill(status),
                color:
                  status === "kept" || status === "over"
                    ? "white"
                    : colors.muted,
              }}
            >
              {status === "kept" ? "✓" : status === "over" ? "✕" : ""}
            </span>
            <span className="text-[10px] text-foreground-muted">
              {format(new Date(year, i, 1), "MMMMM")}
            </span>
          </div>
        );
      })}
    </div>
  );
}

export function BudgetSquaresLegend() {
  const colors = useChartColors();
  const item = (color: string, mark: string, text: string) => (
    <span className="flex items-center gap-1">
      <span
        aria-hidden
        className="print-keep inline-block w-3.5 h-3.5 rounded text-[9px] leading-[14px] text-center text-white"
        style={{ background: color }}
      >
        {mark}
      </span>
      {text}
    </span>
  );
  return (
    <div className="flex flex-wrap gap-3 text-xs text-foreground-muted mb-3">
      {item(colors.good, "✓", "Kept")}
      {item(colors.bad, "✕", "Over")}
      {item(colors.idle, "", "Not over yet, or no budget then")}
    </div>
  );
}

// ── 5. What you own over time ────────────────────────────────────────────

export function NetWorthLine({
  series,
  currency,
}: {
  series: { date: string; net_worth: number }[];
  currency: string;
}) {
  const colors = useChartColors();
  if (series.length < 2) return null;
  const data = series.map((p, i) => ({
    ...p,
    tick:
      i === 0
        ? format(parseISO(p.date), "d MMM yy")
        : format(parseISO(p.date), "MMM"),
  }));
  return (
    <ResponsiveContainer width="100%" height={200}>
      <LineChart data={data} margin={{ top: 8, right: 16, bottom: 0, left: 0 }}>
        <CartesianGrid vertical={false} stroke={colors.grid} />
        <XAxis dataKey="tick" {...axisProps(colors)} />
        <YAxis
          {...axisProps(colors)}
          axisLine={false}
          width={64}
          domain={["auto", "auto"]}
          tickFormatter={(v) => shortMoney(v, currency)}
        />
        <Tooltip
          cursor={{ stroke: colors.muted, strokeDasharray: "3 3" }}
          content={({ active, payload }) => {
            if (!active || !payload?.length) return null;
            const p = payload[0].payload as { date: string; net_worth: number };
            return (
              <TooltipBox
                title={format(parseISO(p.date), "d MMMM yyyy")}
                rows={[
                  {
                    label: "What you own",
                    value: formatCurrency(p.net_worth, currency),
                  },
                ]}
              />
            );
          }}
        />
        <Line
          dataKey="net_worth"
          name="What you own"
          stroke={colors.in}
          strokeWidth={2}
          dot={{ r: 3, fill: colors.in, strokeWidth: 0 }}
          activeDot={{ r: 5 }}
          isAnimationActive={false}
        />
      </LineChart>
    </ResponsiveContainer>
  );
}
