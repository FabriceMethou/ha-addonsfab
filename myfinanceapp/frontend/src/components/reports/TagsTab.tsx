import CategorySunburst from "../CategorySunburst";
import { Card, Badge, Spinner, Input, Table, TableHeader, TableBody, TableHead, TableRow, TableCell, Select, SelectTrigger, SelectValue, SelectContent, SelectItem, Autocomplete } from "../shadcn";
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from "recharts";
import { Tag, Wallet, ArrowUpCircle, ArrowDownCircle } from "lucide-react";
import { format } from "date-fns";
import { absMoney } from "../../lib/money";
import { ResponsivePie } from "@nivo/pie";
import { KPICard } from "./shared";

/** Moved out of the page unchanged; every prop is the page's own. */
export default function TagsTab(props: any) {
  const { allTags, dateRange, endDateInput, formatCurrency, handleDateRangeChange, isMobile, selectedTag, setEndDateInput, setSelectedTag, setStartDateInput, startDateInput, tagCategorySlices, tagReportData, tagReportLoading } = props;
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
              <SelectItem value="current_month">Current Month</SelectItem>
              <SelectItem value="last_month">Last Month</SelectItem>
              <SelectItem value="last_3_months">Last 3 Months</SelectItem>
              <SelectItem value="last_6_months">Last 6 Months</SelectItem>
              <SelectItem value="year_to_date">Year to Date</SelectItem>
              <SelectItem value="custom">Custom Range</SelectItem>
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
          <div className="text-center py-16">
            <Tag className="w-20 h-20 text-foreground-muted mx-auto mb-4" />
            <h3 className="text-lg font-semibold text-foreground-muted mb-2">
              Select a Tag to View Report
            </h3>
            <p className="text-sm text-foreground-muted">
              Choose a tag from the dropdown above to see detailed analytics
            </p>
          </div>
        ) : tagReportLoading ? (
          <div className="flex justify-center items-center min-h-[40vh]">
            <Spinner size="lg" />
          </div>
        ) : tagReportData ? (
          <>
            {/* Summary Metrics */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <KPICard
                title="Total Transactions"
                value={tagReportData.transaction_count}
                icon={<Tag size={24} className="text-blue-500" />}
                iconColor="bg-blue-500"
                colorClass="text-foreground"
              />
              <KPICard
                title="Total Income"
                value={formatCurrency(tagReportData.total_income)}
                icon={
                  <ArrowUpCircle size={24} className="text-emerald-500" />
                }
                iconColor="bg-emerald-500"
                colorClass="text-foreground"
              />
              <KPICard
                title="Total Expenses"
                value={formatCurrency(tagReportData.total_expenses)}
                icon={
                  <ArrowDownCircle size={24} className="text-rose-500" />
                }
                iconColor="bg-rose-500"
                colorClass="text-foreground"
              />
              <KPICard
                title="Net Amount"
                value={formatCurrency(tagReportData.net)}
                icon={
                  <Wallet
                    size={24}
                    className={
                      tagReportData.net >= 0
                        ? "text-emerald-500"
                        : "text-rose-500"
                    }
                  />
                }
                iconColor={
                  tagReportData.net >= 0 ? "bg-emerald-500" : "bg-rose-500"
                }
                colorClass="text-foreground"
              />
            </div>

            {/* Charts Row */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Spending by Category */}
              <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
                <div className="flex items-baseline justify-between mb-4">
                  <h3 className="text-lg font-semibold text-foreground">
                    Spending by Category
                  </h3>
                  <span className="text-xs text-foreground-muted">
                    Hover a category for its subcategory split
                  </span>
                </div>
                <CategorySunburst
                  slices={tagCategorySlices}
                  formatValue={formatCurrency}
                />
              </Card>

              {/* Distribution by Account */}
              <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
                <h3 className="text-lg font-semibold text-foreground mb-4">
                  Distribution by Account
                </h3>
                {tagReportData.distribution_by_account?.length > 0 ? (
                  <div className="h-[300px]">
                    <ResponsivePie
                      data={tagReportData.distribution_by_account.map(
                        (acc: any) => ({
                          id: acc.account,
                          label: acc.account,
                          value: absMoney(acc.amount),
                        }),
                      )}
                      margin={{
                        top: 20,
                        right: isMobile ? 20 : 80,
                        bottom: 20,
                        left: isMobile ? 20 : 80,
                      }}
                      innerRadius={0.5}
                      padAngle={0.7}
                      cornerRadius={3}
                      activeOuterRadiusOffset={8}
                      colors={[
                        "#3b82f6",
                        "#10b981",
                        "#f59e0b",
                        "#8b5cf6",
                        "#ec4899",
                        "#06b6d4",
                        "#84cc16",
                        "#ef4444",
                      ]}
                      borderWidth={1}
                      borderColor={{
                        from: "color",
                        modifiers: [["darker", 0.2]],
                      }}
                      arcLinkLabelsSkipAngle={10}
                      arcLinkLabelsTextColor="#888888"
                      arcLinkLabelsThickness={2}
                      arcLinkLabelsColor={{ from: "color" }}
                      arcLabelsSkipAngle={10}
                      arcLabelsTextColor={{
                        from: "color",
                        modifiers: [["darker", 2]],
                      }}
                      valueFormat={(value) => formatCurrency(value)}
                      theme={{
                        tooltip: {
                          container: {
                            background: "#0a0a0a",
                            border: "1px solid #2a2a2a",
                            borderRadius: "8px",
                            fontSize: "12px",
                          },
                        },
                      }}
                    />
                  </div>
                ) : (
                  <div className="flex justify-center items-center h-[300px]">
                    <p className="text-foreground-muted">No account data</p>
                  </div>
                )}
              </Card>
            </div>

            {/* Monthly Trend */}
            {tagReportData.monthly_trend?.length > 0 && (
              <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
                <h3 className="text-lg font-semibold text-foreground mb-4">
                  Monthly Trend
                </h3>
                <ResponsiveContainer width="100%" height={300}>
                  <AreaChart data={tagReportData.monthly_trend}>
                    <defs>
                      <linearGradient
                        id="tagIncomeGradient"
                        x1="0"
                        y1="0"
                        x2="0"
                        y2="1"
                      >
                        <stop
                          offset="5%"
                          stopColor="#10b981"
                          stopOpacity={0.4}
                        />
                        <stop
                          offset="95%"
                          stopColor="#10b981"
                          stopOpacity={0}
                        />
                      </linearGradient>
                      <linearGradient
                        id="tagExpensesGradient"
                        x1="0"
                        y1="0"
                        x2="0"
                        y2="1"
                      >
                        <stop
                          offset="5%"
                          stopColor="#ef4444"
                          stopOpacity={0.4}
                        />
                        <stop
                          offset="95%"
                          stopColor="#ef4444"
                          stopOpacity={0}
                        />
                      </linearGradient>
                    </defs>
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke="#2a2a2a"
                      opacity={0.2}
                      horizontal={true}
                      vertical={false}
                    />
                    <XAxis
                      dataKey="month"
                      stroke="#888888"
                      fontSize={12}
                      tickLine={false}
                      axisLine={false}
                    />
                    <YAxis
                      stroke="#888888"
                      fontSize={12}
                      tickLine={false}
                      axisLine={false}
                      tickFormatter={(value) =>
                        `${(value / 1000).toFixed(0)}k`
                      }
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "#0a0a0a",
                        border: "1px solid #2a2a2a",
                        borderRadius: "8px",
                        fontSize: "12px",
                      }}
                      labelStyle={{ color: "#888888" }}
                      itemStyle={{ color: "#e5e5e5" }}
                      formatter={(value: any) => formatCurrency(value)}
                    />
                    <Legend
                      iconType="circle"
                      wrapperStyle={{ paddingTop: "10px" }}
                    />
                    <Area
                      type="monotone"
                      dataKey="income"
                      stroke="#10b981"
                      strokeWidth={2}
                      fill="url(#tagIncomeGradient)"
                      name="Income"
                    />
                    <Area
                      type="monotone"
                      dataKey="expenses"
                      stroke="#ef4444"
                      strokeWidth={2}
                      fill="url(#tagExpensesGradient)"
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
                  Transactions ({tagReportData.transactions.length})
                </h3>
                <div className="max-h-[400px] overflow-auto">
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
                                {format(
                                  new Date(transaction.transaction_date),
                                  "MMM dd, yyyy",
                                )}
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
                                className={`text-right font-bold ${transaction.amount >= 0 ? "text-success" : "text-error"}`}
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
              No data available for the selected tag and date range
            </p>
          </div>
        )}
      </div>
    </>
  );
}
