import { useChartColors } from "../../lib/chartColors";
import { axisProps, shortMoney } from "./ReviewCharts";
import PeriodFilter from "../PeriodFilter";
import { Card, Spinner, Table, TableHeader, TableBody, TableHead, TableRow, TableCell, Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "../shadcn";
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from "recharts";
import { Users } from "lucide-react";
import { NET_WORTH_PRESETS, ChartTooltip } from "./shared";
import { useQuery } from "@tanstack/react-query";
import { reportsAPI } from "../../services/api";
import { usePeriodFilter } from "../../hooks/usePeriodFilter";
import { ownerParam, periodParams, type ReportTabProps } from "./shared";

/** Reports › Net worth history. */
export default function NetWorthTab({
  owners,
  selectedOwner,
  setSelectedOwner,
  displayCurrency,
  formatCurrency,
}: ReportTabProps) {
  const netWorthPeriod = usePeriodFilter("12", 12);
  const { data: extendedNetWorthData, isLoading: extendedNetWorthLoading } = useQuery({
    queryKey: [
      "net-worth-trend-extended",
      netWorthPeriod.preset,
      netWorthPeriod.startDate,
      netWorthPeriod.endDate,
      selectedOwner,
    ],
    queryFn: async () =>
      (
        await reportsAPI.getNetWorthTrend({
          ...periodParams(netWorthPeriod),
          owner_id: ownerParam(selectedOwner),
        })
      ).data,
  });
  const colors = useChartColors();
  // Months before the first account are all zero: start where the money does.
  const all: any[] = extendedNetWorthData?.trend ?? [];
  const first = all.findIndex((row) => row.assets !== 0 || row.debts !== 0);
  // The API ends with today's value after the month-end ones: name it so the
  // current month does not show twice.
  const trend = (first === -1 ? [] : all.slice(first)).map((row, i, rows) =>
    i > 0 && row.month === rows[i - 1].month ? { ...row, month: "Today" } : row,
  );
  return (
    <>
      <div className="space-y-6 mt-4">
        {/* Controls */}
        <div className="flex gap-2">
          <Select value={selectedOwner} onValueChange={setSelectedOwner}>
            <SelectTrigger className="w-full sm:w-[150px]">
              <Users className="w-4 h-4 mr-2" />
              <SelectValue placeholder="All owners" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="">All owners</SelectItem>
              {owners?.map((owner: any) => (
                <SelectItem key={owner.id} value={String(owner.id)}>
                  {owner.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <PeriodFilter
            period={netWorthPeriod}
            options={NET_WORTH_PRESETS}
          />
        </div>

        {extendedNetWorthLoading ? (
          <div className="flex justify-center items-center min-h-[40vh]">
            <Spinner size="lg" />
          </div>
        ) : extendedNetWorthData ? (
          <>
            {/* Net Worth Trend Chart */}
            <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
              <h3 className="text-lg font-semibold text-foreground mb-4">
                Net worth over time
              </h3>
              <ResponsiveContainer width="100%" height={400}>
                <LineChart data={trend}>
                  <CartesianGrid vertical={false} stroke={colors.grid} />
                  <XAxis
                    dataKey="month"
                    {...axisProps(colors)}
                  />
                  <YAxis
                    {...axisProps(colors)}
                    tickFormatter={(value) => shortMoney(value, displayCurrency)}
                    width={56}
                  />
                  <Tooltip
                    content={<ChartTooltip format={formatCurrency} />}
                  />
                  <Legend wrapperStyle={{ paddingTop: 8, fontSize: 12, color: colors.muted }} />
                  <Line
                    type="monotone"
                    dataKey="cash"
                    stroke={colors.compared}
                    strokeWidth={2}
                    name="Cash"
                  />
                  <Line
                    type="monotone"
                    dataKey="investments"
                    stroke={colors.compared}
                    strokeDasharray="4 3"
                    strokeWidth={2}
                    name="Investments"
                  />
                  <Line
                    type="monotone"
                    dataKey="debts"
                    stroke={colors.bad}
                    strokeWidth={2}
                    name="Debts"
                  />
                  <Line
                    type="monotone"
                    dataKey="net_worth"
                    stroke={colors.in}
                    strokeWidth={3}
                    name="Net worth"
                  />
                </LineChart>
              </ResponsiveContainer>
            </Card>

            {/* Net Worth History Table */}
            <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
              <h3 className="text-lg font-semibold text-foreground mb-4">
                Month by month
              </h3>
              <div className="max-h-[400px] overflow-auto">
                <Card className="overflow-hidden border border-border rounded-lg">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Month</TableHead>
                        <TableHead className="text-right">Assets</TableHead>
                        <TableHead className="text-right">Debts</TableHead>
                        <TableHead className="text-right">Net worth</TableHead>
                        <TableHead className="text-right">Change</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {trend.map(
                        (row: any, idx: number) => {
                          const prevRow = idx > 0 ? trend[idx - 1] : null;
                          const change = prevRow
                            ? row.net_worth - prevRow.net_worth
                            : 0;
                          return (
                            <TableRow key={row.date}>
                              <TableCell>{row.month}</TableCell>
                              <TableCell className="text-right tabular-nums">
                                {formatCurrency(row.assets)}
                              </TableCell>
                              <TableCell className="text-right tabular-nums">
                                {formatCurrency(row.debts)}
                              </TableCell>
                              <TableCell className="text-right font-semibold tabular-nums">
                                {formatCurrency(row.net_worth)}
                              </TableCell>
                              <TableCell
                                className={`text-right tabular-nums ${change > 0 ? "text-success" : change < 0 ? "text-error" : "text-foreground-muted"}`}
                              >
                                {idx > 0
                                  ? (change > 0 ? "+" : "") +
                                    formatCurrency(change)
                                  : ""}
                              </TableCell>
                            </TableRow>
                          );
                        },
                      )}
                    </TableBody>
                  </Table>
                </Card>
              </div>
            </Card>
          </>
        ) : (
          <div className="p-4 rounded-lg bg-primary/10 border border-primary/20">
            <p className="text-foreground-muted">
              No net worth history yet
            </p>
          </div>
        )}
      </div>
    </>
  );
}
