import { useChartColors } from "../../lib/chartColors";
import CategoryBreakdown from "../CategoryBreakdown";
import KPICard from "../KPICard";
import { Card, Input, Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "../shadcn";
import { Cell, BarChart, Bar, AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from "recharts";
import { Users } from "lucide-react";
import { format, parseISO } from "date-fns";
import { absMoney, sumMoney, percentOf } from "../../lib/money";
import { ChartTooltip, toCategorySlices, categoryOfSlice, type ReportTabProps, LoansListedNote } from "./shared";
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { subDays } from "date-fns";
import { reportsAPI, transactionsAPI } from "../../services/api";
import { addMoney, percentChange } from "../../lib/money";
import { ReportsSkeleton } from "../shadcn";
import { isCompleteDate, type DateRangeState } from "./useDateRange";
import { axisProps, shortMoney } from "./ReviewCharts";

/** Reports › Overview: the period's money in and out, net worth, spending
 * by category and cash flow. Loads its own data. */
export default function OverviewTab({
  owners,
  selectedOwner,
  setSelectedOwner,
  displayCurrency,
  formatCurrency,
  navigateToTransactions,
  range,
}: ReportTabProps & { range: DateRangeState }) {
  const { dateRange, startDate, endDate, startDateInput, endDateInput, setStartDateInput, setEndDateInput, handleDateRangeChange } = range;
  // Helper to get owner_id for API calls
  const ownerIdParam = selectedOwner ? Number(selectedOwner) : undefined;

  const { data: overviewFlow } = useQuery({
    queryKey: ["where-money-went", startDate, endDate, selectedOwner],
    queryFn: async () =>
      (
        await reportsAPI.getWhereMoneyWent({
          start_date: startDate,
          end_date: endDate,
          owner_id: ownerIdParam,
        })
      ).data,
  });

  // Fetch data
  const {
    data: netWorthData,
    isLoading: netWorthLoading,
    error: netWorthError,
  } = useQuery({
    queryKey: ["net-worth", selectedOwner],
    queryFn: async () => {
      const response = await reportsAPI.getNetWorth(
        ownerIdParam ? { owner_id: ownerIdParam } : undefined,
      );
      return response.data;
    },
  });

  const {
    data: incomeExpensesData,
    isLoading: incomeExpensesLoading,
    error: incomeExpensesError,
  } = useQuery({
    queryKey: ["income-expenses", startDate, endDate, selectedOwner],
    queryFn: async () => {
      const params: any = { start_date: startDate, end_date: endDate };
      if (ownerIdParam) params.owner_id = ownerIdParam;
      const response = await reportsAPI.getIncomeVsExpenses(params);
      return response.data;
    },
  });

  const {
    data: spendingData,
    isLoading: spendingLoading,
    error: spendingError,
  } = useQuery({
    queryKey: ["spending-by-category", startDate, endDate, selectedOwner],
    queryFn: async () => {
      const params: any = { start_date: startDate, end_date: endDate };
      if (ownerIdParam) params.owner_id = ownerIdParam;
      const response = await reportsAPI.getSpendingByCategory(params);
      return response.data;
    },
  });

  const { data: transactionsData } = useQuery({
    queryKey: ["transactions-for-chart", startDate, endDate],
    queryFn: async () => {
      const response = await transactionsAPI.getAll({
        start_date: startDate,
        end_date: endDate,
        limit: 1000,
      });
      return response.data.transactions;
    },
  });

  // Fetch previous period data for comparisons (for percentage changes)
  const { data: previousIncomeExpensesData } = useQuery({
    queryKey: ["income-expenses-previous", startDate, endDate],
    queryFn: async () => {
      // Calculate previous period based on current period length
      const currentStart = new Date(startDate);
      const currentEnd = new Date(endDate);
      const periodLength = Math.ceil(
        (currentEnd.getTime() - currentStart.getTime()) / (1000 * 60 * 60 * 24),
      );

      const prevEnd = new Date(currentStart);
      prevEnd.setDate(prevEnd.getDate() - 1);
      const prevStart = new Date(prevEnd);
      prevStart.setDate(prevStart.getDate() - periodLength + 1);

      const response = await reportsAPI.getIncomeVsExpenses({
        start_date: format(prevStart, "yyyy-MM-dd"),
        end_date: format(prevEnd, "yyyy-MM-dd"),
      });
      return response.data;
    },
  });

  // Net worth change over the selected period: from the end of the day before
  // it starts to its end, or today when the period runs into the future.
  const todayStr = format(new Date(), "yyyy-MM-dd");
  const netWorthPeriodEnd = endDate < todayStr ? endDate : todayStr;
  const netWorthPeriodStart = isCompleteDate(startDate)
    ? format(subDays(parseISO(startDate), 1), "yyyy-MM-dd")
    : "";
  const { data: netWorthPeriodChange } = useQuery({
    queryKey: [
      "net-worth-change",
      netWorthPeriodStart,
      netWorthPeriodEnd,
      selectedOwner,
    ],
    queryFn: async () => {
      const response = await reportsAPI.getNetWorthChange({
        start_date: netWorthPeriodStart,
        end_date: netWorthPeriodEnd,
        owner_id: ownerIdParam,
      });
      return response.data;
    },
    enabled:
      netWorthPeriodStart !== "" && netWorthPeriodStart <= netWorthPeriodEnd,
  });
  // A period that is over shows where net worth ended, not today's figure.
  const periodIsPast = endDate < todayStr;

  // Helper function to safely calculate percentage change using precise decimal arithmetic
  const calculatePercentageChange = (
    current: number,
    previous: number,
  ): number | undefined => {
    // Nothing to compare with: no figure rather than a made-up +100%.
    if (previous === 0) return undefined;
    return percentChange(current, previous);
  };

  // Prepare data for income vs expenses chart (showing just income and expenses)
  const incomeExpensesBarData = useMemo(
    () =>
      incomeExpensesData
        ? [
            { name: "Income", amount: incomeExpensesData.income },
            { name: "Expenses", amount: incomeExpensesData.expenses },
            { name: "Net", amount: incomeExpensesData.net },
          ]
        : [],
    [incomeExpensesData],
  );

  // Prepare data for the spending by category sunburst (category -> subcategory)
  const spendingSlices = useMemo(
    () => toCategorySlices(spendingData?.categories, "total"),
    [spendingData],
  );

  // Prepare data for cash flow line chart using precise decimal arithmetic
  // Use ISO date as key for proper sorting, then format for display
  const cashFlowData = useMemo(
    () =>
      transactionsData
        ? Object.values(
            transactionsData.reduce(
              (acc: Record<string, any>, transaction: any) => {
                if (!transaction.transaction_date) return acc;
                // Money paid back on a loan, or put into investments, left the
                // accounts without being spent (2.43.0): shown on its own.
                const repaid =
                  transaction.origin === "loan_payment" &&
                  transaction.category === "transfer" &&
                  transaction.amount < 0;
                const invested =
                  transaction.origin === "trade" &&
                  transaction.category === "transfer" &&
                  transaction.amount < 0;
                // Other transfers move money between your accounts: left out.
                if (transaction.category === "transfer" && !repaid && !invested)
                  return acc;
                try {
                  const transactionDate = new Date(
                    transaction.transaction_date,
                  );
                  if (isNaN(transactionDate.getTime())) return acc;
                  // Use ISO date substring as key to avoid merging dates across years
                  const dateKey = transaction.transaction_date.substring(0, 10);
                  const displayDate = format(transactionDate, "d MMM");

                  if (!acc[dateKey]) {
                    acc[dateKey] = {
                      date: displayDate,
                      dateKey,
                      income: 0,
                      expenses: 0,
                      repaid: 0,
                      invested: 0,
                    };
                  }
                  if (repaid || invested) {
                    const key = repaid ? "repaid" : "invested";
                    acc[dateKey][key] = addMoney(
                      acc[dateKey][key],
                      absMoney(transaction.amount),
                    );
                  } else if (transaction.amount > 0) {
                    acc[dateKey].income = addMoney(
                      acc[dateKey].income,
                      transaction.amount,
                    );
                  } else {
                    acc[dateKey].expenses = addMoney(
                      acc[dateKey].expenses,
                      absMoney(transaction.amount),
                    );
                  }
                } catch (error) {
                  console.warn(
                    "Invalid transaction date:",
                    transaction.transaction_date,
                  );
                }
                return acc;
              },
              {},
            ),
          ).sort((a: any, b: any) => a.dateKey.localeCompare(b.dateKey))
        : [],
    [transactionsData],
  );


  const colors = useChartColors();

  if (netWorthLoading || incomeExpensesLoading || spendingLoading) {
    return <ReportsSkeleton />;
  }

  const hasErrors = netWorthError || incomeExpensesError || spendingError;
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
            <LoansListedNote amount={spendingData?.loans_listed} money={formatCurrency} />
            <CategoryBreakdown
              slices={spendingSlices}
              formatValue={formatCurrency}
              emptyMessage="Nothing spent in this period"
              onSelect={({ category }) =>
                navigateToTransactions({
                  start_date: startDate,
                  end_date: endDate,
                  category_name: categoryOfSlice(category),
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
