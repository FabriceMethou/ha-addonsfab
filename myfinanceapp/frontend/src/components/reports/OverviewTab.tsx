import CategorySunburst from "../CategorySunburst";
import { Card, Input, Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "../shadcn";
import { Cell, BarChart, Bar, AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from "recharts";
import { Wallet, ArrowUpCircle, ArrowDownCircle, Users } from "lucide-react";
import { format, parseISO } from "date-fns";
import { absMoney, sumMoney, percentOf } from "../../lib/money";
import { KPICard } from "./shared";

/** Moved out of the page unchanged; every prop is the page's own. */
export default function OverviewTab(props: any) {
  const { calculatePercentageChange, cashFlowData, dateRange, endDate, endDateInput, formatCurrency, handleDateRangeChange, hasErrors, incomeExpensesBarData, incomeExpensesData, incomeExpensesError, isCompleteDate, navigateToTransactions, netWorthData, netWorthError, netWorthPeriodChange, overviewFlow, owners, periodIsPast, previousIncomeExpensesData, selectedOwner, setEndDateInput, setSelectedOwner, setStartDateInput, spendingError, spendingSlices, startDate, startDateInput, transactionsData } = props;
  return (
    <>
      <div className="space-y-6 mt-4">
        {/* Filters: Owner and Date Range */}
        <div className="flex flex-wrap gap-2 justify-end">
          {/* Owner Filter */}
          <Select value={selectedOwner} onValueChange={setSelectedOwner}>
            <SelectTrigger className="w-full sm:w-[150px]">
              <Users className="w-4 h-4 mr-2" />
              <SelectValue placeholder="All Owners" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="">All Owners</SelectItem>
              {owners?.map((owner: any) => (
                <SelectItem key={owner.id} value={String(owner.id)}>
                  {owner.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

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

        {/* Error Messages */}
        {hasErrors && (
          <div className="space-y-2">
            {netWorthError && (
              <div className="p-4 rounded-lg bg-error/10 border border-error/20">
                <p className="text-error">Failed to load net worth data</p>
              </div>
            )}
            {incomeExpensesError && (
              <div className="p-4 rounded-lg bg-error/10 border border-error/20">
                <p className="text-error">
                  Failed to load income/expenses data
                </p>
              </div>
            )}
            {spendingError && (
              <div className="p-4 rounded-lg bg-error/10 border border-error/20">
                <p className="text-error">Failed to load spending data</p>
              </div>
            )}
          </div>
        )}

        {/* Top Metrics */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <KPICard
            title="Net Worth"
            value={formatCurrency(
              (periodIsPast
                ? netWorthPeriodChange?.end_net_worth
                : netWorthData?.net_worth) || 0,
            )}
            change={netWorthPeriodChange?.change_percent ?? undefined}
            changeLabel={
              isCompleteDate(startDate)
                ? `since ${format(parseISO(startDate), "d MMM yyyy")}`
                : undefined
            }
            icon={<Wallet size={24} className="text-blue-500" />}
            iconColor="bg-blue-500"
            colorClass="text-foreground"
          />
          <KPICard
            title="Total Assets"
            value={formatCurrency(
              (periodIsPast
                ? netWorthPeriodChange?.end_assets
                : netWorthData?.total_assets) || 0,
            )}
            change={
              netWorthPeriodChange
                ? calculatePercentageChange(
                    netWorthPeriodChange.end_assets,
                    netWorthPeriodChange.start_assets,
                  )
                : undefined
            }
            changeLabel={
              isCompleteDate(startDate)
                ? `since ${format(parseISO(startDate), "d MMM yyyy")}`
                : undefined
            }
            icon={<ArrowUpCircle size={24} className="text-emerald-500" />}
            iconColor="bg-emerald-500"
            colorClass="text-foreground"
          />
          <KPICard
            title="Income"
            value={formatCurrency(incomeExpensesData?.income || 0)}
            change={
              previousIncomeExpensesData
                ? calculatePercentageChange(
                    incomeExpensesData?.income || 0,
                    previousIncomeExpensesData?.income || 0,
                  )
                : undefined
            }
            changeLabel="vs previous period"
            icon={<ArrowUpCircle size={24} className="text-emerald-500" />}
            iconColor="bg-emerald-500"
            colorClass="text-foreground"
          />
          <KPICard
            title="Expenses"
            value={formatCurrency(incomeExpensesData?.expenses || 0)}
            change={
              previousIncomeExpensesData
                ? calculatePercentageChange(
                    incomeExpensesData?.expenses || 0,
                    previousIncomeExpensesData?.expenses || 0,
                  )
                : undefined
            }
            changeLabel="vs previous period"
            icon={<ArrowDownCircle size={24} className="text-rose-500" />}
            iconColor="bg-rose-500"
            colorClass="text-foreground"
          />
        </div>

        {/* Charts Row 1 */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Income vs Expenses Chart */}
          <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
            <div className="flex items-baseline justify-between mb-4">
              <h3 className="text-lg font-semibold text-foreground">
                Income vs Expenses
              </h3>
              <span className="text-xs text-foreground-muted">
                Click a bar to view transactions
              </span>
            </div>
            <ResponsiveContainer width="100%" height={300}>
              <BarChart data={incomeExpensesBarData}>
                <defs>
                  <linearGradient
                    id="incomeBarGradient"
                    x1="0"
                    y1="0"
                    x2="0"
                    y2="1"
                  >
                    <stop
                      offset="5%"
                      stopColor="#10b981"
                      stopOpacity={0.8}
                    />
                    <stop
                      offset="95%"
                      stopColor="#10b981"
                      stopOpacity={0.3}
                    />
                  </linearGradient>
                  <linearGradient
                    id="expensesBarGradient"
                    x1="0"
                    y1="0"
                    x2="0"
                    y2="1"
                  >
                    <stop
                      offset="5%"
                      stopColor="#ef4444"
                      stopOpacity={0.8}
                    />
                    <stop
                      offset="95%"
                      stopColor="#ef4444"
                      stopOpacity={0.3}
                    />
                  </linearGradient>
                  <linearGradient
                    id="netBarGradient"
                    x1="0"
                    y1="0"
                    x2="0"
                    y2="1"
                  >
                    <stop
                      offset="5%"
                      stopColor="#3b82f6"
                      stopOpacity={0.8}
                    />
                    <stop
                      offset="95%"
                      stopColor="#3b82f6"
                      stopOpacity={0.3}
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
                  dataKey="name"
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
                  tickFormatter={(value) => `${(value / 1000).toFixed(0)}k`}
                />
                <Tooltip
                  cursor={false}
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
                <Bar
                  dataKey="amount"
                  radius={[8, 8, 0, 0]}
                  style={{ cursor: "pointer" }}
                  onClick={() =>
                    navigateToTransactions({
                      start_date: startDate,
                      end_date: endDate,
                    })
                  }
                >
                  {incomeExpensesBarData.map((entry, index) => (
                    <Cell
                      key={`cell-${index}`}
                      fill={
                        entry.name === "Income"
                          ? "url(#incomeBarGradient)"
                          : entry.name === "Expenses"
                            ? "url(#expensesBarGradient)"
                            : "url(#netBarGradient)"
                      }
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </Card>

          {/* Spending by Category Pie Chart */}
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
              slices={spendingSlices}
              formatValue={formatCurrency}
              emptyMessage="No spending data for this period"
              onSelect={({ category }) =>
                navigateToTransactions({
                  start_date: startDate,
                  end_date: endDate,
                  category_name: category,
                })
              }
            />
          </Card>
        </div>

        {/* Cash Flow Chart */}
        <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
          <h3 className="text-lg font-semibold text-foreground">
            Cash Flow Over Time
          </h3>
          <p className="text-xs text-foreground-muted mb-4">
            Money in and out each day. What was paid back on loans or put
            into investments also left your accounts: it is shown apart,
            as it is not spending.
          </p>
          {cashFlowData.length > 0 ? (
            <ResponsiveContainer width="100%" height={300}>
              <AreaChart data={cashFlowData}>
                <defs>
                  <linearGradient
                    id="incomeGradient"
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
                    id="expensesGradient"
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
                  dataKey="date"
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
                  tickFormatter={(value) => `${(value / 1000).toFixed(0)}k`}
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
                  fill="url(#incomeGradient)"
                  name="Income"
                />
                <Area
                  type="monotone"
                  dataKey="expenses"
                  stroke="#ef4444"
                  strokeWidth={2}
                  fill="url(#expensesGradient)"
                  name="Expenses"
                />
                {cashFlowData.some((d: any) => d.repaid > 0) && (
                  <Area
                    type="monotone"
                    dataKey="repaid"
                    stroke="#6366f1"
                    strokeWidth={2}
                    fill="none"
                    name="Paid back on loans"
                  />
                )}
                {cashFlowData.some((d: any) => d.invested > 0) && (
                  <Area
                    type="monotone"
                    dataKey="invested"
                    stroke="#f59e0b"
                    strokeWidth={2}
                    fill="none"
                    name="Invested"
                  />
                )}
              </AreaChart>
            </ResponsiveContainer>
          ) : (
            <div className="flex justify-center items-center h-[300px]">
              <p className="text-foreground-muted">
                No transaction data for this period
              </p>
            </div>
          )}
        </Card>

        {/* Summary Statistics */}
        <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
          <h3 className="text-lg font-semibold text-foreground mb-4">
            Summary Statistics
          </h3>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-6">
            <div>
              <p className="text-sm text-foreground-muted mb-1">
                Total Transactions
              </p>
              <p className="text-xl font-bold text-foreground">
                {transactionsData?.length || 0}
              </p>
            </div>
            <div>
              <p className="text-sm text-foreground-muted mb-1">
                Net Invested
              </p>
              <p className="text-xl font-bold text-foreground">
                {formatCurrency(overviewFlow?.net_invested ?? 0)}
              </p>
            </div>
            <div>
              <p className="text-sm text-foreground-muted mb-1">
                Investment Income
              </p>
              <p className="text-xl font-bold text-foreground">
                {formatCurrency(
                  (overviewFlow?.dividends ?? 0) +
                    (overviewFlow?.realised_gains ?? 0),
                )}
              </p>
            </div>
            <div>
              <p className="text-sm text-foreground-muted mb-1">
                Average Transaction
              </p>
              <p className="text-xl font-bold text-foreground">
                {transactionsData?.length
                  ? formatCurrency(
                      sumMoney(transactionsData, (t: any) =>
                        absMoney(t.amount),
                      ) / transactionsData.length,
                    )
                  : formatCurrency(0)}
              </p>
            </div>
            <div>
              <p className="text-sm text-foreground-muted mb-1">
                Savings Rate
              </p>
              <p
                className={`text-xl font-bold ${incomeExpensesData?.net >= 0 ? "text-success" : "text-error"}`}
              >
                {incomeExpensesData?.income > 0
                  ? `${percentOf(incomeExpensesData.net, incomeExpensesData.income)}%`
                  : "0%"}
              </p>
            </div>
            <div>
              <p className="text-sm text-foreground-muted mb-1">
                Net Change
              </p>
              <p
                className={`text-xl font-bold ${incomeExpensesData?.net >= 0 ? "text-success" : "text-error"}`}
              >
                {formatCurrency(incomeExpensesData?.net || 0)}
              </p>
            </div>
          </div>
        </Card>
      </div>
    </>
  );
}
