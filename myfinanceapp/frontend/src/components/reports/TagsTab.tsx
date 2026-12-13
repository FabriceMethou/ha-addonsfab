import { useChartColors } from "../../lib/chartColors";
import { ChartTooltip, toCategorySlices, type ReportTabProps, LoansListedNote } from "./shared";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { reportsAPI, transactionsAPI } from "../../services/api";
import type { DateRangeState } from "./useDateRange";
import { axisProps, shortMoney } from "./ReviewCharts";
import { formatDate } from "../../lib/utils";
import CategoryBreakdown from "../CategoryBreakdown";
import { Card, Badge, Spinner, Input, Table, TableHeader, TableBody, TableHead, TableRow, TableCell, Select, SelectTrigger, SelectValue, SelectContent, SelectItem, Autocomplete } from "../shadcn";
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from "recharts";
import { absMoney } from "../../lib/money";
import KPICard from "../KPICard";

/** Reports › Tag reports: what was spent under one tag over the period. */
export default function TagsTab({
  displayCurrency,
  formatCurrency,
  range,
}: Pick<ReportTabProps, "displayCurrency" | "formatCurrency"> & { range: DateRangeState }) {
  const { dateRange, startDate, endDate, startDateInput, endDateInput, setStartDateInput, setEndDateInput, handleDateRangeChange } = range;
  const [selectedTag, setSelectedTag] = useState<string>("");
  // Fetch all available tags
  const { data: allTags } = useQuery({
    queryKey: ["all-tags"],
    queryFn: async () => {
      const response = await transactionsAPI.getAllTags();
      return response.data.tags || [];
    },
  });

  // Fetch tag report data
  const { data: tagReportData, isLoading: tagReportLoading } = useQuery({
    queryKey: ["tag-report", selectedTag, startDate, endDate],
    queryFn: async () => {
      if (!selectedTag) return null;
      const response = await reportsAPI.getTagReport(selectedTag, {
        start_date: startDate,
        end_date: endDate,
      });
      return response.data;
    },
    enabled: !!selectedTag,
  });

  // Memoize tag report sunburst data
  const tagCategorySlices = useMemo(
    () => toCategorySlices(tagReportData?.spending_by_category, "amount"),
    [tagReportData],
  );

  const colors = useChartColors();
  return (
    <>
      <div className="space-y-6 mt-4">
        {/* Tag Selection and Date Range */}
        <div className="flex flex-wrap gap-2">
          <Autocomplete
            options={allTags || []}
            value={selectedTag}
            onChange={(value) => setSelectedTag(value)}
            placeholder="Choose a tag"
            className="w-full sm:w-[250px]"
          />

          <Select value={dateRange} onValueChange={handleDateRangeChange}>
            <SelectTrigger className="w-full sm:w-[180px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="current_month">Current month</SelectItem>
              <SelectItem value="last_month">Last month</SelectItem>
              <SelectItem value="last_3_months">Last 3 months</SelectItem>
              <SelectItem value="last_6_months">Last 6 months</SelectItem>
              <SelectItem value="year_to_date">Year to date</SelectItem>
              <SelectItem value="custom">Custom range</SelectItem>
            </SelectContent>
          </Select>

          {dateRange === "custom" && (
            <>
              <Input
                type="date"
                value={startDateInput}
                onChange={(e) => setStartDateInput(e.target.value)}
                className="w-full sm:w-[150px]"
              />
              <Input
                type="date"
                value={endDateInput}
                onChange={(e) => setEndDateInput(e.target.value)}
                className="w-full sm:w-[150px]"
              />
            </>
          )}
        </div>

        {/* Tag Report Content */}
        {!selectedTag ? (
          <p className="text-foreground-muted">
            Choose a tag to see what its lines add up to.
          </p>
        ) : tagReportLoading ? (
          <div className="flex justify-center items-center min-h-[40vh]">
            <Spinner size="lg" />
          </div>
        ) : tagReportData ? (
          <>
            {/* Summary Metrics */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <KPICard
                title="Lines"
                value={String(tagReportData.transaction_count)}
                valueClassName="text-foreground"
              />
              <KPICard
                title="Income"
                value={formatCurrency(tagReportData.total_income)}
                valueClassName="text-success"
              />
              <KPICard
                title="Expenses"
                value={formatCurrency(tagReportData.total_expenses)}
                valueClassName="text-error"
              />
              <KPICard
                title="Net"
                value={formatCurrency(tagReportData.net)}
                valueClassName={tagReportData.net > 0 ? "text-success" : tagReportData.net < 0 ? "text-error" : "text-foreground-muted"}
              />
            </div>

            {/* Charts Row */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Spending by category */}
              <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
                <div className="flex items-baseline justify-between mb-4">
                  <h3 className="text-lg font-semibold text-foreground">
                    Spending by Category
                  </h3>
                  <span className="text-xs text-foreground-muted">
                    Its subcategories open with the arrow
                  </span>
                </div>
                <LoansListedNote amount={tagReportData?.loans_listed} money={formatCurrency} />
                <CategoryBreakdown
                  slices={tagCategorySlices}
                  formatValue={formatCurrency}
                />
              </Card>

              {/* By account */}
              <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
                <h3 className="text-lg font-semibold text-foreground mb-4">
                  Distribution by Account
                </h3>
                <CategoryBreakdown
                  slices={(tagReportData.distribution_by_account || []).map((acc: any) => ({
                    name: acc.account,
                    value: absMoney(acc.amount),
                  }))}
                  formatValue={formatCurrency}
                  emptyMessage="No lines on any account"
                />
              </Card>
            </div>

            {/* Monthly Trend */}
            {tagReportData.monthly_trend?.length > 0 && (
              <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
                <h3 className="text-lg font-semibold text-foreground mb-4">
                  Month by month
                </h3>
                <ResponsiveContainer width="100%" height={300}>
                  <AreaChart data={tagReportData.monthly_trend}>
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
                    <Area
                      type="monotone"
                      dataKey="income"
                      stroke={colors.in}
                      strokeWidth={2}
                      fill={colors.in}
                      fillOpacity={0.08}
                      name="Income"
                    />
                    <Area
                      type="monotone"
                      dataKey="expenses"
                      stroke={colors.out}
                      strokeWidth={2}
                      fill={colors.out}
                      fillOpacity={0.08}
                      name="Expenses"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </Card>
            )}

            {/* Transactions Table */}
            {tagReportData.transactions?.length > 0 && (
              <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
                <h3 className="text-lg font-semibold text-foreground mb-4">
                  Lines ({tagReportData.transactions.length})
                </h3>
                <div>
                  <Card className="overflow-hidden border border-border rounded-lg">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Date</TableHead>
                          <TableHead>Recipient</TableHead>
                          <TableHead>Description</TableHead>
                          <TableHead>Category</TableHead>
                          <TableHead>Account</TableHead>
                          <TableHead className="text-right">
                            Amount
                          </TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {tagReportData.transactions.map(
                          (transaction: any) => (
                            <TableRow key={transaction.id}>
                              <TableCell>
                                {formatDate(transaction.transaction_date)}
                              </TableCell>
                              <TableCell>
                                {transaction.destinataire || "-"}
                              </TableCell>
                              <TableCell>
                                {transaction.description}
                              </TableCell>
                              <TableCell>
                                {/* The category name; `category` is only its
                                    classification (expense, income, transfer). */}
                                <Badge variant="outline" size="sm">
                                  {transaction.subtype_name
                                    ? `${transaction.type_name} › ${transaction.subtype_name}`
                                    : transaction.type_name}
                                </Badge>
                              </TableCell>
                              <TableCell>
                                {transaction.account_name}
                              </TableCell>
                              <TableCell
                                className="text-right tabular-nums"
                              >
                                {formatCurrency(transaction.amount)}
                              </TableCell>
                            </TableRow>
                          ),
                        )}
                      </TableBody>
                    </Table>
                  </Card>
                </div>
              </Card>
            )}
          </>
        ) : (
          <div className="p-4 rounded-lg bg-primary/10 border border-primary/20">
            <p className="text-foreground-muted">
              No lines with this tag in this period
            </p>
          </div>
        )}
      </div>
    </>
  );
}
