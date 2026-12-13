import { useChartColors, useSeriesColors } from "../../lib/chartColors";
import { axisProps } from "./ReviewCharts";
import CategoryBreakdown from "../CategoryBreakdown";
import PeriodFilter from "../PeriodFilter";
import { Card, Badge, Spinner, Table, TableHeader, TableBody, TableHead, TableRow, TableCell, Select, SelectTrigger, SelectValue, SelectContent, SelectItem, Autocomplete } from "../shadcn";
import { Cell, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from "recharts";
import { Users } from "lucide-react";
import { MONTH_PRESETS, CHANGE_LABELS, Sparkline, ChartTooltip } from "./shared";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { reportsAPI } from "../../services/api";
import { usePeriodFilter } from "../../hooks/usePeriodFilter";
import { sliceMoney, sumMoney } from "../../lib/money";
import type { CategorySlice } from "../CategoryBreakdown";
import { ownerParam, periodParams, trendMonthLabel, type ReportTabProps } from "./shared";

/** Reports › Spending trends. */
export default function TrendsTab({
  owners,
  selectedOwner,
  setSelectedOwner,
  formatCurrency,
  navigateToTransactions,
}: ReportTabProps) {
  const [trendCategory, setTrendCategory] = useState("");
  const trendPeriod = usePeriodFilter("6", 6);
  const { data: spendingTrendsData, isLoading: trendsLoading } = useQuery({
    queryKey: [
      "spending-trends",
      trendPeriod.preset,
      trendPeriod.startDate,
      trendPeriod.endDate,
      trendCategory,
      selectedOwner,
    ],
    queryFn: async () =>
      (
        await reportsAPI.getSpendingTrends({
          ...periodParams(trendPeriod),
          category: trendCategory || undefined,
          owner_id: ownerParam(selectedOwner),
        })
      ).data,
  });
  // Loan payments count under "Debt" here (2.43.0), as the Debt budget does: say so.
  const debtLabel = (name: string) =>
    name === "Debt" && spendingTrendsData?.debt_with_loans ? "Debt (with loans paid back)" : name;
  // Category -> subcategory, totalled across every month in the range.
  const trendSlices = useMemo((): CategorySlice[] => {
    if (!spendingTrendsData?.all_categories?.length) return [];
    const total = (amountOf: (month: any) => number) =>
      sliceMoney(sumMoney(spendingTrendsData.trends, amountOf));
    return spendingTrendsData.all_categories
      .map((cat: string) => ({
        name: debtLabel(cat),
        value: total((month) => month.categories?.[cat] || 0),
        subcategories: (spendingTrendsData.all_subcategories?.[cat] || []).map((sub: string) => ({
          name: sub,
          value: total((month) => month.subcategories?.[cat]?.[sub] || 0),
        })),
      }))
      .filter((slice: CategorySlice) => slice.value > 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spendingTrendsData]);
  // One chart row per month, its top categories stacked.
  const trendChartRows = useMemo(
    () =>
      (spendingTrendsData?.trends || []).map((month: any) => ({
        label: trendMonthLabel(month),
        complete: month.complete,
        ...month.series,
      })),
    [spendingTrendsData],
  );
  const trendInProgress = (spendingTrendsData?.trends || []).find(
    (month: any) => !month.complete && month.date === format(new Date(), "yyyy-MM"),
  );
  // The month totals count loans paid back; Review's "Money out" does not.
  const loanNote = (name?: string) => {
    const paid = spendingTrendsData?.trends.find((month: any) => month.month === name)?.loan_repaid;
    return paid > 0.005 ? (
      <p className="text-xs text-foreground-muted">Includes {formatCurrency(paid)} paid back on loans</p>
    ) : null;
  };
  const series = useSeriesColors();
  const colors = useChartColors();
  return (
    <>
      <div className="space-y-6 mt-4">
        {/* Controls */}
        <div className="flex flex-wrap gap-2">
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

          <PeriodFilter period={trendPeriod} options={MONTH_PRESETS} />

          <Autocomplete
            options={spendingTrendsData?.all_categories || []}
            value={trendCategory}
            onChange={(value) => setTrendCategory(value)}
            placeholder="Filter by category"
            className="w-full sm:w-[250px]"
          />
        </div>

        {trendsLoading ? (
          <div className="flex justify-center items-center min-h-[40vh]">
            <Spinner size="lg" />
          </div>
        ) : spendingTrendsData ? (
          <>
            {/* Usual month, last complete month, month in progress */}
            {spendingTrendsData.analysis ? (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <Card className="p-5 rounded-xl border border-border bg-card/50">
                  <p className="text-sm text-foreground-muted">Usual month</p>
                  <p className="text-2xl font-semibold tabular-nums text-foreground mt-1">
                    {formatCurrency(spendingTrendsData.analysis.summary.usual)}
                  </p>
                  <p className="text-xs text-foreground-muted mt-1">
                    Median of{" "}
                    {spendingTrendsData.analysis.summary.usual_months === 1
                      ? spendingTrendsData.analysis.summary.usual_from
                      : `${spendingTrendsData.analysis.summary.usual_from} – ${spendingTrendsData.analysis.summary.usual_to}`}
                  </p>
                </Card>
                <Card className="p-5 rounded-xl border border-border bg-card/50">
                  <p className="text-sm text-foreground-muted">
                    {spendingTrendsData.analysis.summary.last_month}
                  </p>
                  <p className="text-2xl font-semibold tabular-nums text-foreground mt-1">
                    {formatCurrency(spendingTrendsData.analysis.summary.last)}
                  </p>
                  {loanNote(spendingTrendsData.analysis.summary.last_month)}
                  <p
                    className={`text-xs mt-1 ${
                      spendingTrendsData.analysis.summary.difference > 0
                        ? "text-error"
                        : "text-success"
                    }`}
                  >
                    {spendingTrendsData.analysis.summary.difference > 0
                      ? "+"
                      : spendingTrendsData.analysis.summary.difference < 0
                        ? "−"
                        : ""}
                    {formatCurrency(
                      Math.abs(spendingTrendsData.analysis.summary.difference),
                    )}
                    {spendingTrendsData.analysis.summary.difference_percent != null &&
                      ` (${spendingTrendsData.analysis.summary.difference_percent > 0 ? "+" : ""}${spendingTrendsData.analysis.summary.difference_percent}%)`}{" "}
                    <span className="text-foreground-muted">vs usual month</span>
                  </p>
                </Card>
                <Card className="p-5 rounded-xl border border-border bg-card/50">
                  <p className="text-sm text-foreground-muted">
                    {trendInProgress
                      ? `${trendInProgress.month} so far`
                      : "Month in progress"}
                  </p>
                  <p className="text-2xl font-semibold tabular-nums text-foreground mt-1">
                    {trendInProgress
                      ? formatCurrency(trendInProgress.total_expenses + trendInProgress.loan_repaid)
                      : "—"}
                  </p>
                  {loanNote(trendInProgress?.month)}
                  <p className="text-xs text-foreground-muted mt-1">
                    Not finished, so not compared
                  </p>
                </Card>
              </div>
            ) : (
              <div className="p-4 rounded-lg bg-primary/10 border border-primary/20 text-sm text-foreground-muted">
                Comparing needs at least two complete months: choose a
                longer period.
              </div>
            )}

            {/* Spending per month, top categories stacked */}
            <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
              <div className="flex flex-wrap items-baseline justify-between gap-2 mb-4">
                <h3 className="text-lg font-semibold text-foreground">
                  Spending per month
                </h3>
                <span className="text-xs text-foreground-muted">
                  {trendCategory
                    ? `${trendCategory}, by subcategory`
                    : "Biggest categories of the period"}
                  ; a lighter bar is a month not finished
                </span>
              </div>
              <ResponsiveContainer width="100%" height={360}>
                <BarChart data={trendChartRows}>
                  <CartesianGrid vertical={false} stroke={colors.grid} />
                  <XAxis
                    dataKey="label"
                    {...axisProps(colors)}
                  />
                  <YAxis
                    {...axisProps(colors)}
                    tickFormatter={(value) =>
                      Math.abs(value) >= 1000
                        ? `${(value / 1000).toFixed(1)}k`
                        : `${Math.round(value)}`
                    }
                  />
                  <Tooltip
                    cursor={false}
                    content={<ChartTooltip format={formatCurrency} />}
                  />
                  <Legend wrapperStyle={{ paddingTop: 8, fontSize: 12, color: colors.muted }} />
                  {(spendingTrendsData.series || []).map(
                    (name: string, idx: number) => (
                      <Bar
                        key={name}
                        dataKey={name}
                        name={debtLabel(name)}
                        stackId="spending"
                        fill={
                          name.startsWith("Other ")
                            ? colors.compared
                            : series[idx % series.length]
                        }
                      >
                        {trendChartRows.map((row: any, i: number) => (
                          <Cell
                            key={i}
                            fillOpacity={row.complete ? 1 : 0.35}
                          />
                        ))}
                      </Bar>
                    ),
                  )}
                </BarChart>
              </ResponsiveContainer>
            </Card>

            {/* What changed: last complete month against the usual month */}
            {spendingTrendsData.analysis &&
              spendingTrendsData.analysis.changes.length > 0 && (
                <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
                  <h3 className="text-lg font-semibold text-foreground">
                    What changed
                  </h3>
                  <p className="text-xs text-foreground-muted mt-1 mb-4">
                    {spendingTrendsData.analysis.summary.last_month} against
                    the usual month, biggest differences first. Click a row
                    for its transactions.
                  </p>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>
                          {trendCategory ? "Subcategory" : "Category"}
                        </TableHead>
                        <TableHead className="text-right">Usual</TableHead>
                        <TableHead className="text-right">
                          {spendingTrendsData.analysis.summary.last_month}
                        </TableHead>
                        <TableHead className="text-right">Change</TableHead>
                        <TableHead className="hidden md:table-cell">
                          Months
                        </TableHead>
                        <TableHead />
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {spendingTrendsData.analysis.changes.map((change: any) => {
                        const label =
                          CHANGE_LABELS[change.label] || CHANGE_LABELS.usual;
                        return (
                          <TableRow
                            key={change.name}
                            className="cursor-pointer hover:bg-surface-hover"
                            onClick={() =>
                              navigateToTransactions({
                                start_date: spendingTrendsData.start_date,
                                end_date: spendingTrendsData.end_date,
                                category_name: trendCategory || change.name,
                                subcategory_name: trendCategory
                                  ? change.name
                                  : undefined,
                              })
                            }
                          >
                            <TableCell className="font-medium text-foreground">
                              {debtLabel(change.name)}
                            </TableCell>
                            <TableCell className="text-right text-foreground-muted">
                              {formatCurrency(change.usual)}
                            </TableCell>
                            <TableCell className="text-right text-foreground">
                              {formatCurrency(change.last)}
                            </TableCell>
                            <TableCell
                              className={`text-right font-medium ${
                                Math.abs(change.difference) < 0.005
                                  ? "text-foreground-muted"
                                  : change.difference > 0
                                    ? "text-error"
                                    : "text-success"
                              }`}
                            >
                              {change.difference > 0 ? "+" : change.difference < 0 ? "−" : ""}
                              {formatCurrency(Math.abs(change.difference))}
                              {change.difference_percent != null && (
                                <span className="text-xs font-normal ml-1">
                                  ({change.difference_percent > 0 ? "+" : ""}
                                  {change.difference_percent}%)
                                </span>
                              )}
                            </TableCell>
                            <TableCell className="hidden md:table-cell">
                              <Sparkline values={change.monthly} />
                            </TableCell>
                            <TableCell>
                              <Badge variant={label.variant} size="sm">
                                {label.text}
                              </Badge>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                  <p className="text-xs text-foreground-muted mt-4 leading-relaxed">
                    <span className="text-foreground">Usual</span>: the
                    median of the complete months before, so one holiday or
                    yearly bill does not shift it.{" "}
                    <span className="text-foreground">Above / Below usual</span>:
                    more than 20% and {formatCurrency(10)} away from it.{" "}
                    <span className="text-foreground">Rising / Falling</span>:
                    the last 3 months all above / below the 3 before.{" "}
                    <span className="text-foreground">Occasional</span>:
                    spent in half of the months or fewer, so a difference is
                    not a trend. <span className="text-foreground">New</span>:
                    nothing spent in the months before.
                  </p>
                </Card>
              )}

            {/* Spending Breakdown Sunburst */}
            {trendSlices.length > 0 && (
              <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
                <div className="flex items-baseline justify-between mb-4">
                  <h3 className="text-lg font-semibold text-foreground">
                    Spending by category
                  </h3>
                  <span className="text-xs text-foreground-muted">
                    Click a name to see its lines
                  </span>
                </div>
                <CategoryBreakdown
                  slices={trendSlices}
                  formatValue={formatCurrency}
                  onSelect={({ category }) =>
                    // The API echoes back the range it actually covered,
                    // which is correct for both presets and custom ranges.
                    navigateToTransactions({
                      start_date: spendingTrendsData.start_date,
                      end_date: spendingTrendsData.end_date,
                      // The ring shows "Debt (with loans paid back)".
                      category_name:
                        category === debtLabel("Debt") ? "Debt" : category,
                    })
                  }
                />
              </Card>
            )}

          </>
        ) : (
          <div className="p-4 rounded-lg bg-primary/10 border border-primary/20">
            <p className="text-foreground-muted">
              No spending trends data available
            </p>
          </div>
        )}
      </div>
    </>
  );
}
