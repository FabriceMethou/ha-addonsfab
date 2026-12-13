import CategoryBreakdown from "../CategoryBreakdown";
import PeriodFilter from "../PeriodFilter";
import { Card, Spinner, Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "../shadcn";
import { Users } from "lucide-react";
import WhereMoneyWent from "./WhereMoneyWent";
import KPICard from "../KPICard";
import { MONTH_NAMES, LoansListedNote } from "./shared";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { reportsAPI } from "../../services/api";
import { usePeriodFilter } from "../../hooks/usePeriodFilter";
import { ownerParam, toCategorySlices, categoryOfSlice, type ReportTabProps } from "./shared";

/** Reports › Monthly summary. */
export default function MonthlySummaryTab({
  owners,
  selectedOwner,
  setSelectedOwner,
  formatCurrency,
  navigateToTransactions,
}: ReportTabProps) {
  const [summaryYear, setSummaryYear] = useState(new Date().getFullYear().toString());
  const summaryPeriod = usePeriodFilter((new Date().getMonth() + 1).toString(), 1);
  // A single month, or a custom range.
  const { data: monthlySummaryData, isLoading: summaryLoading } = useQuery({
    queryKey: [
      "monthly-summary",
      summaryYear,
      summaryPeriod.preset,
      summaryPeriod.startDate,
      summaryPeriod.endDate,
      selectedOwner,
    ],
    queryFn: async () =>
      (
        await reportsAPI.getMonthlySummary({
          ...(summaryPeriod.isCustom
            ? { start_date: summaryPeriod.startDate, end_date: summaryPeriod.endDate }
            : { year: Number(summaryYear), month: Number(summaryPeriod.preset) }),
          owner_id: ownerParam(selectedOwner),
        })
      ).data,
  });
  // Every category with its subcategories.
  const monthlySummarySlices = useMemo(
    () => toCategorySlices(monthlySummaryData?.spending_by_category, "amount"),
    [monthlySummaryData],
  );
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

          {/* The year only applies when a specific month is selected */}
          {!summaryPeriod.isCustom && (
            <Select value={summaryYear} onValueChange={setSummaryYear}>
              <SelectTrigger className="w-full sm:w-[120px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {[...Array(5)].map((_, i) => {
                  const year = new Date().getFullYear() - i;
                  return (
                    <SelectItem key={year} value={year.toString()}>
                      {year}
                    </SelectItem>
                  );
                })}
              </SelectContent>
            </Select>
          )}

          <PeriodFilter period={summaryPeriod} options={MONTH_NAMES} />
        </div>

        {summaryLoading ? (
          <div className="flex justify-center items-center min-h-[40vh]">
            <Spinner size="lg" />
          </div>
        ) : monthlySummaryData ? (
          <>
            {/* Summary Metrics */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <KPICard
                title="Income"
                value={formatCurrency(monthlySummaryData.income)}
                valueClassName="text-success"
              />
              <KPICard
                title="Expenses"
                value={formatCurrency(monthlySummaryData.expenses)}
                valueClassName="text-error"
              />
              <KPICard
                title="Net savings"
                value={formatCurrency(monthlySummaryData.net)}
                valueClassName={monthlySummaryData.net > 0 ? "text-success" : monthlySummaryData.net < 0 ? "text-error" : "text-foreground-muted"}
              />
              <KPICard
                title="Lines"
                value={String(monthlySummaryData.transaction_count)}
                valueClassName="text-foreground"
              />
            </div>

            {/* Spending by Category */}
            {monthlySummaryData.where_money_went && (
              <WhereMoneyWent
                data={monthlySummaryData.where_money_went}
                formatCurrency={formatCurrency}
              />
            )}

            {monthlySummaryData.spending_by_category?.length > 0 && (
              <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
                <div className="flex items-baseline justify-between mb-4">
                  <h3 className="text-lg font-semibold text-foreground">
                    Spending by category
                  </h3>
                  <span className="text-xs text-foreground-muted">
                    Click a name to see its lines
                  </span>
                </div>
                <LoansListedNote amount={monthlySummaryData?.loans_listed} money={formatCurrency} />
                <CategoryBreakdown
                  slices={monthlySummarySlices}
                  formatValue={formatCurrency}
                  onSelect={({ category }) =>
                    navigateToTransactions({
                      start_date: monthlySummaryData.start_date,
                      end_date: monthlySummaryData.end_date,
                      category_name: categoryOfSlice(category),
                    })
                  }
                />
              </Card>
            )}
          </>
        ) : (
          <div className="p-4 rounded-lg bg-primary/10 border border-primary/20">
            <p className="text-foreground-muted">
              Nothing recorded in this month
            </p>
          </div>
        )}
      </div>
    </>
  );
}
