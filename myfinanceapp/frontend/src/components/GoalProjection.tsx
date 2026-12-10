// "In 20 years" on the Savings goals page (2.45.0): what the goals that keep
// going (monthly investments, goals with no amount to reach) could be worth,
// from savings_goals.projection on the server. Two lines, the same colour pair
// as Reports › Review (validated there): what it could be worth, and what you
// put in, dashed. A table by goal under it gives the same figures as text.
import { useQuery } from "@tanstack/react-query";
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Card } from "./shadcn";
import { envelopesAPI } from "../services/api";
import { formatCurrency } from "../lib/utils";
import {
  axisProps,
  shortMoney,
  TooltipBox,
} from "./reports/ReviewCharts";
import { useChartColors } from "../lib/chartColors";

type Point = { year: number; value: number; put_in: number };
type Projection = {
  years: number;
  currency: string;
  goals: {
    id: number;
    name: string;
    kind: "save" | "invest";
    currency: string;
    start: number;
    monthly: number;
    expected_return: number;
    points: Point[];
  }[];
  total: Point[];
  left_out: string[];
};

const YEARS = 20;
const MILESTONES = [5, 10, 20];

export function GoalProjection() {
  const colors = useChartColors();
  const { data } = useQuery({
    queryKey: ["envelopes", "projection", YEARS],
    queryFn: async () =>
      (await envelopesAPI.getProjection(YEARS)).data as Projection,
  });
  if (!data || data.goals.length === 0) return null;

  const money = (v: number) => formatCurrency(v, data.currency);
  const end = data.total[data.total.length - 1];
  const growth = end.value - end.put_in;

  return (
    <Card className="p-5">
      <h2 className="text-base font-semibold text-foreground">
        In {YEARS} years
      </h2>
      <p className="text-sm text-foreground-muted">
        If you keep going as planned, your monthly investments and the goals
        with no amount to reach could be worth{" "}
        <span className="text-foreground font-semibold tabular-nums">
          {money(end.value)}
        </span>
        : {money(end.put_in)} from what they hold today and what you put in
        {Math.abs(growth) >= 0.5 && (
          <>
            , and{" "}
            <span
              className={`font-semibold tabular-nums ${growth > 0 ? "text-success" : "text-error"}`}
            >
              {money(growth)}
            </span>{" "}
            from growth
          </>
        )}
        .
      </p>

      <div
        className="h-64 mt-4"
        role="img"
        aria-label={`What it could be worth each year, up to ${money(end.value)} in ${YEARS} years`}
      >
        <ResponsiveContainer width="100%" height="100%">
          <LineChart
            data={data.total}
            margin={{ top: 8, right: 16, bottom: 0, left: 8 }}
          >
            <CartesianGrid stroke={colors.grid} vertical={false} />
            <XAxis
              dataKey="year"
              {...axisProps(colors)}
              tickFormatter={(y) => (y === 0 ? "Today" : `${y} y`)}
              interval={4}
            />
            <YAxis
              {...axisProps(colors)}
              axisLine={false}
              width={64}
              tickFormatter={(v) => shortMoney(v, data.currency)}
            />
            <Tooltip
              cursor={{ stroke: colors.muted, strokeWidth: 1 }}
              content={({ active, payload }) =>
                active && payload?.length ? (
                  <TooltipBox
                    title={
                      payload[0].payload.year === 0
                        ? "Today"
                        : `In ${payload[0].payload.year} years`
                    }
                    rows={[
                      {
                        label: "Could be worth",
                        value: money(payload[0].payload.value),
                        color: colors.in,
                      },
                      {
                        label: "Today's amount + put in",
                        value: money(payload[0].payload.put_in),
                        color: colors.compared,
                        dashed: true,
                      },
                    ]}
                  />
                ) : null
              }
            />
            <Legend
              verticalAlign="top"
              height={28}
              wrapperStyle={{ fontSize: 12 }}
              // Text in the text colour; the line beside it says which.
              formatter={(name) => (
                <span style={{ color: colors.ink }}>{name}</span>
              )}
            />
            <Line
              name="Could be worth"
              dataKey="value"
              stroke={colors.in}
              strokeWidth={2}
              dot={false}
              activeDot={{ r: 4 }}
              isAnimationActive={false}
            />
            <Line
              name="Today's amount + put in"
              dataKey="put_in"
              stroke={colors.compared}
              strokeWidth={2}
              strokeDasharray="5 4"
              dot={false}
              activeDot={{ r: 4 }}
              isAnimationActive={false}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>

      <div className="mt-4 overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-xs text-foreground-muted">
              <th className="text-left font-normal py-1">Goal</th>
              <th className="text-right font-normal py-1">Each month</th>
              <th className="text-right font-normal py-1">Growth a year</th>
              {MILESTONES.map((y) => (
                <th key={y} className="text-right font-normal py-1">
                  In {y} years
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.goals.map((g) => (
              <tr key={g.id} className="border-t border-border">
                <td className="py-1.5 text-foreground">{g.name}</td>
                <td className="py-1.5 text-right tabular-nums text-foreground">
                  {formatCurrency(g.monthly, g.currency)}
                </td>
                <td className="py-1.5 text-right tabular-nums text-foreground-muted">
                  {g.expected_return ? `${g.expected_return} %` : "none"}
                </td>
                {MILESTONES.map((y) => (
                  <td
                    key={y}
                    className="py-1.5 text-right tabular-nums text-foreground"
                  >
                    {formatCurrency(g.points[y].value, g.currency)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="text-xs text-foreground-muted mt-3">
        An estimate, not a promise: it assumes each goal grows by the yearly
        growth you gave it (change it with the pencil on the goal), every year,
        with no bad years. Amounts are in today's money, before prices rise.
        {data.left_out.length > 0 &&
          ` Goals with an amount to reach stop there, so they are not in it (${data.left_out.join(", ")}).`}
      </p>
    </Card>
  );
}
