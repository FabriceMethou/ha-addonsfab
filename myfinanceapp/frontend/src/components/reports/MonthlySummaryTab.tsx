import React from "react";
import CategorySunburst from "../CategorySunburst";
import PeriodFilter from "../PeriodFilter";
import { Card, Spinner, Table, TableHeader, TableBody, TableHead, TableRow, TableCell, Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "../shadcn";
import { Landmark, Wallet, ArrowUpCircle, ArrowDownCircle, Users, ChevronDown, ChevronRight } from "lucide-react";
import { percentOf } from "../../lib/money";
import WhereMoneyWent from "./WhereMoneyWent";
import { KPICard, MONTH_NAMES } from "./shared";

/** Moved out of the page unchanged; every prop is the page's own. */
export default function MonthlySummaryTab(props: any) {
  const { expandedSummaryCategories, formatCurrency, monthlySummaryData, monthlySummarySlices, navigateToTransactions, owners, selectedOwner, setExpandedSummaryCategories, setSelectedOwner, setSummaryYear, summaryLoading, summaryPeriod, summaryYear } = props;
  return (
    <>
      <div className="space-y-6 mt-4">
        {/* Controls */}
        <div className="flex flex-wrap gap-2">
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
                icon={
                  <ArrowUpCircle size={24} className="text-emerald-500" />
                }
                iconColor="bg-emerald-500"
                colorClass="text-foreground"
              />
              <KPICard
                title="Expenses"
                value={formatCurrency(monthlySummaryData.expenses)}
                icon={
                  <ArrowDownCircle size={24} className="text-rose-500" />
                }
                iconColor="bg-rose-500"
                colorClass="text-foreground"
              />
              <KPICard
                title="Net Savings"
                value={formatCurrency(monthlySummaryData.net)}
                icon={
                  <Wallet
                    size={24}
                    className={
                      monthlySummaryData.net >= 0
                        ? "text-emerald-500"
                        : "text-rose-500"
                    }
                  />
                }
                iconColor={
                  monthlySummaryData.net >= 0
                    ? "bg-emerald-500"
                    : "bg-rose-500"
                }
                colorClass="text-foreground"
              />
              <KPICard
                title="Transactions"
                value={monthlySummaryData.transaction_count}
                icon={<Landmark size={24} className="text-blue-500" />}
                iconColor="bg-blue-500"
                colorClass="text-foreground"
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
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
                  <div className="flex items-baseline justify-between mb-4">
                    <h3 className="text-lg font-semibold text-foreground">
                      Top Spending Categories
                    </h3>
                    <span className="text-xs text-foreground-muted">
                      Click a row for subcategories
                    </span>
                  </div>
                  <Card className="overflow-hidden border border-border rounded-lg">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Category</TableHead>
                          <TableHead className="text-right">
                            Amount
                          </TableHead>
                          <TableHead className="text-right">
                            % of Total
                          </TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {monthlySummaryData.spending_by_category
                          .slice(0, 10)
                          .map((cat: any) => {
                            const isExpanded =
                              expandedSummaryCategories.has(cat.category);
                            const hasSubcategories =
                              cat.subcategories?.length > 0;
                            return (
                              <React.Fragment key={cat.category}>
                                <TableRow
                                  className={
                                    hasSubcategories
                                      ? "cursor-pointer hover:bg-muted/50"
                                      : ""
                                  }
                                  onClick={() => {
                                    if (!hasSubcategories) return;
                                    setExpandedSummaryCategories((prev) => {
                                      const next = new Set(prev);
                                      if (next.has(cat.category)) {
                                        next.delete(cat.category);
                                      } else {
                                        next.add(cat.category);
                                      }
                                      return next;
                                    });
                                  }}
                                >
                                  <TableCell className="flex items-center gap-2">
                                    {hasSubcategories &&
                                      (isExpanded ? (
                                        <ChevronDown className="w-4 h-4" />
                                      ) : (
                                        <ChevronRight className="w-4 h-4" />
                                      ))}
                                    <span>{cat.category}</span>
                                  </TableCell>
                                  <TableCell className="text-right">
                                    {formatCurrency(cat.amount)}
                                  </TableCell>
                                  <TableCell className="text-right">
                                    {percentOf(
                                      cat.amount,
                                      monthlySummaryData.expenses,
                                    )}
                                    %
                                  </TableCell>
                                </TableRow>
                                {isExpanded &&
                                  cat.subcategories.map((sub: any) => (
                                    <TableRow
                                      key={`${cat.category}-${sub.category}`}
                                      className="bg-muted/30"
                                    >
                                      <TableCell className="pl-10 text-foreground-muted">
                                        {sub.category}
                                      </TableCell>
                                      <TableCell className="text-right text-foreground-muted">
                                        {formatCurrency(sub.amount)}
                                      </TableCell>
                                      <TableCell className="text-right text-foreground-muted">
                                        {percentOf(
                                          sub.amount,
                                          monthlySummaryData.expenses,
                                        )}
                                        %
                                      </TableCell>
                                    </TableRow>
                                  ))}
                              </React.Fragment>
                            );
                          })}
                      </TableBody>
                    </Table>
                  </Card>
                </Card>

                <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
                  <div className="flex items-baseline justify-between mb-4">
                    <h3 className="text-lg font-semibold text-foreground">
                      Category Distribution
                    </h3>
                    <span className="text-xs text-foreground-muted">
                      Hover a category for its subcategory split
                    </span>
                  </div>
                  <CategorySunburst
                    slices={monthlySummarySlices}
                    formatValue={formatCurrency}
                    emptyMessage="No spending data for this period"
                    onSelect={({ category }) =>
                      navigateToTransactions({
                        start_date: monthlySummaryData.start_date,
                        end_date: monthlySummaryData.end_date,
                        category_name: category,
                      })
                    }
                  />
                </Card>
              </div>
            )}
          </>
        ) : (
          <div className="p-4 rounded-lg bg-primary/10 border border-primary/20">
            <p className="text-foreground-muted">
              No data available for the selected month
            </p>
          </div>
        )}
      </div>
    </>
  );
}
