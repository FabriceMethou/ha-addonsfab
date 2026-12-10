import { useChartColors, useSeriesColors } from "../../lib/chartColors";
import { axisProps, shortMoney } from "./ReviewCharts";
import PeriodFilter from "../PeriodFilter";
import { Card, Spinner, Table, TableHeader, TableBody, TableHead, TableRow, TableCell, Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "../shadcn";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from "recharts";
import { Users } from "lucide-react";
import KPICard from "../KPICard";
import { MONTH_PRESETS, ChartTooltip } from "./shared";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { categoriesAPI, reportsAPI } from "../../services/api";
import { usePeriodFilter } from "../../hooks/usePeriodFilter";
import { sliceMoney } from "../../lib/money";
import { ownerParam, periodParams, type ReportTabProps } from "./shared";

/** Reports › By category. */
export default function ByCategoryTab({
  owners,
  selectedOwner,
  setSelectedOwner,
  displayCurrency,
  formatCurrency,
  navigateToTransactions,
}: ReportTabProps) {
  const [categoryReportType, setCategoryReportType] = useState("");
  const categoryPeriod = usePeriodFilter("6", 6);
  const { data: categoryOptions } = useQuery({
    queryKey: ["categories-hierarchy"],
    queryFn: async () => (await categoriesAPI.getHierarchy()).data.categories || [],
    staleTime: 30 * 60 * 1000,
  });
  const { data: categoryReportData, isLoading: categoryReportLoading } = useQuery({
    queryKey: [
      "category-breakdown",
      categoryReportType,
      categoryPeriod.preset,
      categoryPeriod.startDate,
      categoryPeriod.endDate,
      selectedOwner,
    ],
    queryFn: async () =>
      (
        await reportsAPI.getCategoryBreakdown({
          type_id: Number(categoryReportType),
          ...periodParams(categoryPeriod),
          owner_id: ownerParam(selectedOwner),
        })
      ).data,
    enabled: !!categoryReportType,
  });
  // Subcategories charted as stacked monthly series (top 8 by total)
  const categoryReportSeries = useMemo(
    () => (categoryReportData?.subcategories || []).slice(0, 8).map((sub: any) => sub.name),
    [categoryReportData],
  );
  // Recharts rows: { month, <sub>: amount, ... }
  const categoryReportTrend = useMemo(
    () =>
      (categoryReportData?.monthly_trend || []).map((entry: any) => ({
        month: entry.month,
        ...Object.fromEntries(
          categoryReportSeries.map((name: string) => [name, sliceMoney(entry.subcategories?.[name] ?? 0)]),
        ),
      })),
    [categoryReportData, categoryReportSeries],
  );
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

          <Select
            value={categoryReportType || undefined}
            onValueChange={setCategoryReportType}
          >
            <SelectTrigger className="w-full sm:w-[250px]" aria-label="Category">
              <SelectValue placeholder="Choose a category" />
            </SelectTrigger>
            <SelectContent>
              {categoryOptions?.map((category: any) => (
                <SelectItem key={category.id} value={String(category.id)}>
                  {category.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <PeriodFilter period={categoryPeriod} options={MONTH_PRESETS} />
        </div>

        {!categoryReportType ? (
          <p className="text-foreground-muted">
            Choose a category to see where its money went, subcategory by subcategory.
          </p>
        ) : categoryReportLoading ? (
          <div className="flex justify-center items-center min-h-[40vh]">
            <Spinner size="lg" />
          </div>
        ) : categoryReportData ? (
          <>
            {/* KPIs */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <KPICard
                title={`${categoryReportData.category.name} in total${categoryReportData.with_loans ? " (with loans paid back)" : ""}`}
                value={formatCurrency(categoryReportData.summary.total)}
                valueClassName="text-foreground"
              />
              <KPICard
                title="A month on average"
                value={formatCurrency(
                  categoryReportData.summary.monthly_average,
                )}
                valueClassName="text-foreground"
              />
              <KPICard
                title="Lines"
                value={String(categoryReportData.summary.transaction_count)}
                valueClassName="text-foreground"
              />
              <KPICard
                title="Subcategories"
                value={String(categoryReportData.summary.subcategory_count)}
                valueClassName="text-foreground"
              />
            </div>

              {/* Subcategory table: a row opens its lines */}
              <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
                <div className="flex items-baseline justify-between mb-4">
                  <h3 className="text-lg font-semibold text-foreground">
                    Subcategories
                  </h3>
                  <span className="text-xs text-foreground-muted">
                    Click a row to see its lines
                  </span>
                </div>
                <div className="max-h-[400px] overflow-y-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Subcategory</TableHead>
                        <TableHead className="text-right">Amount</TableHead>
                        <TableHead className="text-right">Lines</TableHead>
                        <TableHead className="text-right">Share</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {categoryReportData.subcategories.map((sub: any) => (
                        <TableRow
                          key={sub.name}
                          className="cursor-pointer hover:bg-surface-hover"
                          onClick={() =>
                            navigateToTransactions({
                              start_date: categoryReportData.start_date,
                              end_date: categoryReportData.end_date,
                              category_name: categoryReportData.category.name,
                              subcategory_name: sub.name,
                            })
                          }
                        >
                          <TableCell>{sub.name}</TableCell>
                          <TableCell className="text-right tabular-nums">
                            {formatCurrency(sub.amount)}
                          </TableCell>
                          <TableCell className="text-right tabular-nums text-foreground-muted">
                            {sub.transaction_count}
                          </TableCell>
                          <TableCell className="text-right tabular-nums text-foreground-muted">
                            {sub.percentage}%
                          </TableCell>
                        </TableRow>
                      ))}
                      {categoryReportData.subcategories.length === 0 && (
                        <TableRow>
                          <TableCell
                            colSpan={4}
                            className="text-center text-foreground-muted"
                          >
                            No transactions in this period
                          </TableCell>
                        </TableRow>
                      )}
                    </TableBody>
                  </Table>
                </div>
              </Card>

            {/* Monthly trend, stacked by subcategory */}
            <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
              <h3 className="text-lg font-semibold text-foreground mb-4">
                Month by month, by subcategory
              </h3>
              <ResponsiveContainer width="100%" height={350}>
                <BarChart data={categoryReportTrend}>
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
                    cursor={false}
                    content={<ChartTooltip format={formatCurrency} />}
                  />
                  <Legend wrapperStyle={{ paddingTop: 8, fontSize: 12, color: colors.muted }} />
                  {categoryReportSeries.map((name: string, idx: number) => (
                    <Bar
                      key={name}
                      dataKey={name}
                      stackId="subcategories"
                      fill={
                        series[idx % series.length]
                      }
                    />
                  ))}
                </BarChart>
              </ResponsiveContainer>
            </Card>
          </>
        ) : null}
      </div>
    </>
  );
}
