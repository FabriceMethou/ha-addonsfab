import { useChartColors } from "../../lib/chartColors";
import CategoryBreakdown from "../CategoryBreakdown";
import KPICard from "../KPICard";
import { Card, Input, Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "../shadcn";
import { Cell, BarChart, Bar, AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from "recharts";
import { Users } from "lucide-react";
import { format, parseISO } from "date-fns";
import { absMoney, sumMoney, percentOf } from "../../lib/money";
import { ChartTooltip } from "./shared";
import { axisProps, shortMoney } from "./ReviewCharts";

/** Reports › Overview. Every prop is the page's own. */
export default function OverviewTab(props: any) {
  const { calculatePercentageChange, cashFlowData, dateRange, displayCurrency, endDate, endDateInput, formatCurrency, handleDateRangeChange, hasErrors, incomeExpensesBarData, incomeExpensesData, incomeExpensesError, isCompleteDate, navigateToTransactions, netWorthData, netWorthError, netWorthPeriodChange, overviewFlow, owners, periodIsPast, previousIncomeExpensesData, selectedOwner, setEndDateInput, setSelectedOwner, setStartDateInput, spendingError, spendingSlices, startDate, startDateInput, transactionsData } = props;
  const colors = useChartColors();
  const tick = (value: number) => shortMoney(value, displayCurrency);
  const since = isCompleteDate(startDate) ? `Since ${format(parseISO(startDate), "d MMM yyyy")}` : undefined;
  const barColor = (name: string) =>
    name === "Income" ? colors.in : name === "Expenses" ? colors.out : colors.compared;
  const moneyClass = (value: number) =>
    value > 0 ? "text-success" : value < 0 ? "text-error" : "text-foreground-muted";
  return (
    <>
      <div className="space-y-6 mt-4">
        {/* Filters: Owner and Date Range */}
        <div className="flex flex-wrap gap-2 justify-end">
          {/* Owner Filter */}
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

        {/* Error Messages */}
        {hasErrors && (
          <div className="space-y-2">
            {netWorthError && (
              <div className="p-4 rounded-lg bg-error/10 border border-error/20">
                <p className="text-error">Could not load net worth</p>
              </div>
            )}
            {incomeExpensesError && (
              <div className="p-4 rounded-lg bg-error/10 border border-error/20">
                <p className="text-error">Could not load income and expenses</p>
              </div>
            )}
            {spendingError && (
              <div className="p-4 rounded-lg bg-error/10 border border-error/20">
                <p className="text-error">Could not load spending</p>
              </div>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <KPICard
            title="Net worth"
            value={formatCurrency(
              (periodIsPast
                ? netWorthPeriodChange?.end_net_worth
                : netWorthData?.net_worth) || 0,
            )}
            change={netWorthPeriodChange?.change_percent ?? undefined}
            changeLabel={since}
          />
          <KPICard
            title="Total assets"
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
            changeLabel={since}
          />
          <KPICard
            title="Income"
            value={formatCurrency(incomeExpensesData?.income || 0)}
            valueClassName="text-success"
            change={
              previousIncomeExpensesData
                ? calculatePercentageChange(
                    incomeExpensesData?.income || 0,
                    previousIncomeExpensesData?.income || 0,
                  )
                : undefined
            }
            changeLabel="Against the period before"
          />
          <KPICard
            title="Expenses"
            value={formatCurrency(incomeExpensesData?.expenses || 0)}
            valueClassName="text-error"
            change={
              previousIncomeExpensesData
                ? calculatePercentageChange(
                    incomeExpensesData?.expenses || 0,
                    previousIncomeExpensesData?.expenses || 0,
                  )
                : undefined
            }
            changeLabel="Against the period before"
          />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
            <div className="flex items-baseline justify-between mb-4">
              <h3 className="text-lg font-semibold text-foreground">
                Income and expenses
              </h3>
              <span className="text-xs text-foreground-muted">
                Click a bar to see the lines
              </span>
            </div>
            <ResponsiveContainer width="100%" height={300}>
              <BarChart data={incomeExpensesBarData}>
                <CartesianGrid vertical={false} stroke={colors.grid} />
                <XAxis dataKey="name" {...axisProps(colors)} />
                <YAxis {...axisProps(colors)} tickFormatter={tick} width={56} />
                <Tooltip cursor={false} content={<ChartTooltip format={formatCurrency} />} />
                <Bar
                  dataKey="amount"
                  name="Amount"
                  radius={[4, 4, 0, 0]}
                  maxBarSize={64}
                  style={{ cursor: "pointer" }}
                  onClick={() =>
                    navigateToTransactions({
                      start_date: startDate,
                      end_date: endDate,
                    })
                  }
                >
                  {incomeExpensesBarData.map((entry: any) => (
                    <Cell key={entry.name} fill={barColor(entry.name)} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </Card>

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
              slices={spendingSlices}
              formatValue={formatCurrency}
              emptyMessage="Nothing spent in this period"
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

        <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
          <h3 className="text-lg font-semibold text-foreground">
            Cash flow over time
          </h3>
          <p className="text-xs text-foreground-muted mb-4">
            Money in and out each day. What was paid back on loans or put
            into investments also left your accounts: it is shown apart,
            as it is not spending.
          </p>
          {cashFlowData.length > 0 ? (
            <ResponsiveContainer width="100%" height={300}>
              <AreaChart data={cashFlowData}>
                <CartesianGrid vertical={false} stroke={colors.grid} />
                <XAxis dataKey="date" {...axisProps(colors)} />
                <YAxis {...axisProps(colors)} tickFormatter={tick} width={56} />
                <Tooltip content={<ChartTooltip format={formatCurrency} />} />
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
                {cashFlowData.some((d: any) => d.repaid > 0) && (
                  <Area
                    type="monotone"
                    dataKey="repaid"
                    stroke={colors.compared}
                    strokeWidth={2}
                    fill="none"
                    name="Paid back on loans"
                  />
                )}
                {cashFlowData.some((d: any) => d.invested > 0) && (
                  <Area
                    type="monotone"
                    dataKey="invested"
                    stroke={colors.compared}
                    strokeDasharray="4 3"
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
                No lines in this period
              </p>
            </div>
          )}
        </Card>

        <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
          <h3 className="text-lg font-semibold text-foreground mb-4">
            In figures
          </h3>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-6">
            {[
              { label: "Lines", value: String(transactionsData?.length || 0) },
              { label: "Net invested", value: formatCurrency(overviewFlow?.net_invested ?? 0) },
              {
                label: "Investment income",
                value: formatCurrency((overviewFlow?.dividends ?? 0) + (overviewFlow?.realised_gains ?? 0)),
              },
              {
                label: "Average line",
                value: transactionsData?.length
                  ? formatCurrency(
                      sumMoney(transactionsData, (t: any) => absMoney(t.amount)) / transactionsData.length,
                    )
                  : formatCurrency(0),
              },
              {
                label: "Share of income saved",
                value: incomeExpensesData?.income > 0
                  ? `${percentOf(incomeExpensesData.net, incomeExpensesData.income)}%`
                  : "0%",
                className: moneyClass(incomeExpensesData?.net || 0),
              },
              {
                label: "Net change",
                value: formatCurrency(incomeExpensesData?.net || 0),
                className: moneyClass(incomeExpensesData?.net || 0),
              },
            ].map((item) => (
              <div key={item.label}>
                <p className="text-sm text-foreground-muted mb-1">{item.label}</p>
                <p className={`text-xl font-semibold tabular-nums ${item.className ?? "text-foreground"}`}>
                  {item.value}
                </p>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </>
  );
}
