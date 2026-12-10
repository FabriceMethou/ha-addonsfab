import { useChartColors } from "../../lib/chartColors";
import React from "react";
import PeriodFilter from "../PeriodFilter";
import { Card, Badge, Spinner, Input, Table, TableHeader, TableBody, TableHead, TableRow, TableCell, Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "../shadcn";
import { Search, ChevronDown, ChevronRight } from "lucide-react";
import { ResponsiveSankey } from "@nivo/sankey";
import WhereMoneyWent from "./WhereMoneyWent";
import KPICard from "../KPICard";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { reportsAPI } from "../../services/api";
import { usePeriodFilter } from "../../hooks/usePeriodFilter";
import { useIsMobile } from "../../hooks/useBreakpoint";
import { MONTH_NAMES, type ReportTabProps } from "./shared";


/** Reports › Money flow. */
export default function MoneyFlowTab({ formatCurrency }: Pick<ReportTabProps, "formatCurrency">) {
  const isMobile = useIsMobile();
  const thisYear = new Date().getFullYear();
  const [yearByYearSelected, setYearByYearSelected] = useState(thisYear.toString());
  const [yearByYearSearch, setYearByYearSearch] = useState("");
  const [expandedIncomeCategories, setExpandedIncomeCategories] = useState<Set<string>>(new Set());
  const [expandedExpenseCategories, setExpandedExpenseCategories] = useState<Set<string>>(new Set());
  const moneyFlowPeriod = usePeriodFilter("", 12); // "" = the whole year
  const { data: yearByYearData, isLoading: yearByYearLoading } = useQuery({
    queryKey: [
      "year-by-year",
      yearByYearSelected,
      moneyFlowPeriod.preset,
      moneyFlowPeriod.startDate,
      moneyFlowPeriod.endDate,
    ],
    queryFn: async () =>
      (
        await reportsAPI.getYearByYear(
          moneyFlowPeriod.isCustom
            ? { start_date: moneyFlowPeriod.startDate, end_date: moneyFlowPeriod.endDate }
            : {
                year: Number(yearByYearSelected),
                month: moneyFlowPeriod.preset ? Number(moneyFlowPeriod.preset) : undefined,
              },
        )
      ).data,
  });
  // Every year since the first transaction, newest first.
  const firstYear = yearByYearData?.year_of_first_transaction ?? thisYear - 4;
  const yearByYearOptions = Array.from({ length: thisYear - firstYear + 1 }, (_, i) =>
    (thisYear - i).toString(),
  );
  const monthOptions = [{ value: "", label: "All year" }, ...MONTH_NAMES];
  // The search box keeps names (or subcategory names) that contain its text.
  const search = yearByYearSearch.toLowerCase();
  const matching = (items: any[] | undefined) =>
    (items || []).filter(
      (item: any) =>
        item.name.toLowerCase().includes(search) ||
        item.subcategories?.some((sub: any) => sub.name.toLowerCase().includes(search)),
    );
  const filteredIncomeCategories = matching(yearByYearData?.categories?.income);
  const filteredExpenseCategories = matching(yearByYearData?.categories?.expenses);
  const filteredIncomeEntities = matching(yearByYearData?.entities?.income);
  const filteredExpenseEntities = matching(yearByYearData?.entities?.expenses);
  const filteredIncomeTags = matching(yearByYearData?.tags?.income);
  const filteredExpenseTags = matching(yearByYearData?.tags?.expenses);
  const colors = useChartColors();
  // Money in, money out, and what stays or moves on: the Review colours.
  const flowColor = (type?: string) =>
    type === "income" ? colors.in : type === "expense" ? colors.out : colors.compared;
  return (
    <>
      <div className="space-y-6 mt-4">
        {/* Year and Month Selector */}
        <div className="flex flex-wrap gap-2 items-center">
          {/* The year only applies when not using an explicit range */}
          {!moneyFlowPeriod.isCustom && (
            <Select value={yearByYearSelected} onValueChange={setYearByYearSelected}>
              <SelectTrigger className="w-full sm:w-[120px]" aria-label="Year">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {yearByYearOptions.map((year: string) => (
                  <SelectItem key={year} value={year}>{year}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          <PeriodFilter
            period={moneyFlowPeriod}
            options={monthOptions}
            placeholder="All year"
          />
          <span className="text-foreground-muted text-sm">
            {moneyFlowPeriod.isCustom
              ? `${yearByYearData?.start_date ?? ""} → ${yearByYearData?.end_date ?? ""}`
              : moneyFlowPeriod.preset
                ? `${monthOptions.find((m) => m.value === moneyFlowPeriod.preset)?.label} ${yearByYearSelected}`
                : `Full year ${yearByYearSelected}`}
          </span>
        </div>

        {yearByYearLoading ? (
          <div className="flex justify-center items-center min-h-[40vh]">
            <Spinner size="lg" />
          </div>
        ) : yearByYearData ? (
          <>
            {/* Summary KPI Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <KPICard
                title="Income"
                value={formatCurrency(yearByYearData.summary.total_income)}
                valueClassName="text-success"
              />
              <KPICard
                title="Expenses"
                value={formatCurrency(
                  yearByYearData.summary.total_expenses,
                )}
                valueClassName="text-error"
              />
              <KPICard
                title="Net savings"
                value={formatCurrency(yearByYearData.summary.net)}
                valueClassName={
                  yearByYearData.summary.net > 0
                    ? "text-success"
                    : yearByYearData.summary.net < 0
                      ? "text-error"
                      : "text-foreground-muted"
                }
              />
            </div>

            {/* What the savings became */}
            {yearByYearData.where_money_went && (
              <WhereMoneyWent
                data={yearByYearData.where_money_went}
                formatCurrency={formatCurrency}
              />
            )}

            {/* Sankey Diagram - Money Flow */}
            {yearByYearData.sankey &&
              yearByYearData.sankey.links.length > 0 && (
                <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
                  <h3 className="text-lg font-semibold text-foreground mb-4">
                    Where the money flowed
                  </h3>
                  <div className="h-[400px]">
                    <ResponsiveSankey
                      data={{
                        nodes: yearByYearData.sankey.nodes.map(
                          (node: any) => ({
                            id: node.id,
                            nodeColor: flowColor(node.type),
                          }),
                        ),
                        links: yearByYearData.sankey.links,
                      }}
                      margin={{
                        top: 20,
                        right: isMobile ? 20 : 160,
                        bottom: 20,
                        left: isMobile ? 20 : 160,
                      }}
                      align="justify"
                      colors={(node: any) => {
                        const nodeData = yearByYearData.sankey.nodes.find(
                          (n: any) => n.id === node.id,
                        );
                        return flowColor(nodeData?.type);
                      }}
                      nodeOpacity={1}
                      nodeHoverOpacity={1}
                      nodeThickness={18}
                      nodeSpacing={24}
                      nodeBorderWidth={0}
                      nodeBorderRadius={3}
                      linkOpacity={0.25}
                      linkHoverOpacity={0.45}
                      linkContract={3}
                      enableLinkGradient={false}
                      labelPosition="outside"
                      labelOrientation="horizontal"
                      labelPadding={16}
                      labelTextColor={colors.muted}
                      label={(node: any) => {
                        const nodeData = yearByYearData.sankey.nodes.find(
                          (n: any) => n.id === node.id,
                        );
                        return nodeData?.label || node.id;
                      }}
                      theme={{
                        text: { fill: colors.muted, fontSize: 12 },
                        tooltip: {
                          container: {
                            background: colors.tooltip,
                            color: colors.ink,
                            borderRadius: "8px",
                            fontSize: "12px",
                          },
                        },
                      }}
                      valueFormat={(value) => formatCurrency(value)}
                    />
                  </div>
                </Card>
              )}

            {/* Search input for tables */}
            <div className="flex items-center gap-2">
              <Search className="w-4 h-4 text-foreground-muted" />
              <Input
                placeholder="Search categories, shops or tags"
                value={yearByYearSearch}
                onChange={(e) => setYearByYearSearch(e.target.value)}
                className="max-w-sm"
              />
            </div>

            {/* 6 Tables in 2-column grid */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Income by category with Subcategories */}
              <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
                <h3 className="text-lg font-semibold text-foreground mb-4">
                  Income by category
                </h3>
                <div className="max-h-[400px] overflow-y-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Category</TableHead>
                        <TableHead className="text-right">Amount</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filteredIncomeCategories.map((item: any) => {
                        const isExpanded = expandedIncomeCategories.has(
                          item.name,
                        );
                        const hasSubcategories =
                          item.subcategories &&
                          item.subcategories.length > 0;
                        return (
                          <React.Fragment key={item.id || item.name}>
                            <TableRow
                              className={
                                hasSubcategories
                                  ? "cursor-pointer hover:bg-muted/50"
                                  : ""
                              }
                              onClick={() => {
                                if (hasSubcategories) {
                                  setExpandedIncomeCategories((prev) => {
                                    const next = new Set(prev);
                                    if (next.has(item.name)) {
                                      next.delete(item.name);
                                    } else {
                                      next.add(item.name);
                                    }
                                    return next;
                                  });
                                }
                              }}
                            >
                              <TableCell className="flex items-center gap-2">
                                {hasSubcategories &&
                                  (isExpanded ? (
                                    <ChevronDown className="w-4 h-4" />
                                  ) : (
                                    <ChevronRight className="w-4 h-4" />
                                  ))}
                                <span className="font-medium">
                                  {item.name}
                                </span>
                              </TableCell>
                              <TableCell className="text-right tabular-nums font-medium">
                                {formatCurrency(item.amount)}
                              </TableCell>
                            </TableRow>
                            {isExpanded &&
                              item.subcategories?.map((sub: any) => (
                                <TableRow
                                  key={`${item.name}-${sub.name}`}
                                  className="bg-muted/30"
                                >
                                  <TableCell className="pl-10 text-foreground-muted">
                                    {sub.name}
                                  </TableCell>
                                  <TableCell className="text-right tabular-nums text-foreground-muted">
                                    {formatCurrency(sub.amount)}
                                  </TableCell>
                                </TableRow>
                              ))}
                          </React.Fragment>
                        );
                      })}
                      {filteredIncomeCategories.length === 0 && (
                        <TableRow>
                          <TableCell
                            colSpan={2}
                            className="text-center text-foreground-muted"
                          >
                            No income data
                          </TableCell>
                        </TableRow>
                      )}
                    </TableBody>
                  </Table>
                </div>
              </Card>

              {/* Expenses by category with Subcategories */}
              <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
                <h3 className="text-lg font-semibold text-foreground mb-4">
                  Expenses by category
                </h3>
                <div className="max-h-[400px] overflow-y-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Category</TableHead>
                        <TableHead className="text-right">Amount</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filteredExpenseCategories.map((item: any) => {
                        const isExpanded = expandedExpenseCategories.has(
                          item.name,
                        );
                        const hasSubcategories =
                          item.subcategories &&
                          item.subcategories.length > 0;
                        return (
                          <React.Fragment key={item.id || item.name}>
                            <TableRow
                              className={
                                hasSubcategories
                                  ? "cursor-pointer hover:bg-muted/50"
                                  : ""
                              }
                              onClick={() => {
                                if (hasSubcategories) {
                                  setExpandedExpenseCategories((prev) => {
                                    const next = new Set(prev);
                                    if (next.has(item.name)) {
                                      next.delete(item.name);
                                    } else {
                                      next.add(item.name);
                                    }
                                    return next;
                                  });
                                }
                              }}
                            >
                              <TableCell className="flex items-center gap-2">
                                {hasSubcategories &&
                                  (isExpanded ? (
                                    <ChevronDown className="w-4 h-4" />
                                  ) : (
                                    <ChevronRight className="w-4 h-4" />
                                  ))}
                                <span className="font-medium">
                                  {item.name}
                                </span>
                              </TableCell>
                              <TableCell className="text-right tabular-nums font-medium">
                                {formatCurrency(item.amount)}
                              </TableCell>
                            </TableRow>
                            {isExpanded &&
                              item.subcategories?.map((sub: any) => (
                                <TableRow
                                  key={`${item.name}-${sub.name}`}
                                  className="bg-muted/30"
                                >
                                  <TableCell className="pl-10 text-foreground-muted">
                                    {sub.name}
                                  </TableCell>
                                  <TableCell className="text-right tabular-nums text-foreground-muted">
                                    {formatCurrency(sub.amount)}
                                  </TableCell>
                                </TableRow>
                              ))}
                          </React.Fragment>
                        );
                      })}
                      {filteredExpenseCategories.length === 0 && (
                        <TableRow>
                          <TableCell
                            colSpan={2}
                            className="text-center text-foreground-muted"
                          >
                            No expense data
                          </TableCell>
                        </TableRow>
                      )}
                    </TableBody>
                  </Table>
                </div>
              </Card>

              {/* Income by payer */}
              <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
                <h3 className="text-lg font-semibold text-foreground mb-4">
                  Income by payer
                </h3>
                <div className="max-h-[300px] overflow-y-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Payer</TableHead>
                        <TableHead className="text-right">Amount</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filteredIncomeEntities.map(
                        (item: any, index: number) => (
                          <TableRow key={item.name + index}>
                            <TableCell>{item.name}</TableCell>
                            <TableCell className="text-right tabular-nums">
                              {formatCurrency(item.amount)}
                            </TableCell>
                          </TableRow>
                        ),
                      )}
                      {filteredIncomeEntities.length === 0 && (
                        <TableRow>
                          <TableCell
                            colSpan={2}
                            className="text-center text-foreground-muted"
                          >
                            No income vendors
                          </TableCell>
                        </TableRow>
                      )}
                    </TableBody>
                  </Table>
                </div>
              </Card>

              {/* Expenses by shop or payee */}
              <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
                <h3 className="text-lg font-semibold text-foreground mb-4">
                  Expenses by shop or payee
                </h3>
                <div className="max-h-[300px] overflow-y-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Shop or payee</TableHead>
                        <TableHead className="text-right">Amount</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filteredExpenseEntities.map(
                        (item: any, index: number) => (
                          <TableRow key={item.name + index}>
                            <TableCell>{item.name}</TableCell>
                            <TableCell className="text-right tabular-nums">
                              {formatCurrency(item.amount)}
                            </TableCell>
                          </TableRow>
                        ),
                      )}
                      {filteredExpenseEntities.length === 0 && (
                        <TableRow>
                          <TableCell
                            colSpan={2}
                            className="text-center text-foreground-muted"
                          >
                            No expense vendors
                          </TableCell>
                        </TableRow>
                      )}
                    </TableBody>
                  </Table>
                </div>
              </Card>

              {/* Income by tag */}
              <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
                <h3 className="text-lg font-semibold text-foreground mb-4">
                  Income by tag
                </h3>
                <div className="max-h-[300px] overflow-y-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Tag</TableHead>
                        <TableHead className="text-right">Amount</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filteredIncomeTags.map(
                        (item: any, index: number) => (
                          <TableRow key={item.name + index}>
                            <TableCell>
                              <Badge variant="secondary">{item.name}</Badge>
                            </TableCell>
                            <TableCell className="text-right tabular-nums">
                              {formatCurrency(item.amount)}
                            </TableCell>
                          </TableRow>
                        ),
                      )}
                      {filteredIncomeTags.length === 0 && (
                        <TableRow>
                          <TableCell
                            colSpan={2}
                            className="text-center text-foreground-muted"
                          >
                            No income tags
                          </TableCell>
                        </TableRow>
                      )}
                    </TableBody>
                  </Table>
                </div>
              </Card>

              {/* Expenses by tag */}
              <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
                <h3 className="text-lg font-semibold text-foreground mb-4">
                  Expenses by tag
                </h3>
                <div className="max-h-[300px] overflow-y-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Tag</TableHead>
                        <TableHead className="text-right">Amount</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filteredExpenseTags.map(
                        (item: any, index: number) => (
                          <TableRow key={item.name + index}>
                            <TableCell>
                              <Badge variant="secondary">{item.name}</Badge>
                            </TableCell>
                            <TableCell className="text-right tabular-nums">
                              {formatCurrency(item.amount)}
                            </TableCell>
                          </TableRow>
                        ),
                      )}
                      {filteredExpenseTags.length === 0 && (
                        <TableRow>
                          <TableCell
                            colSpan={2}
                            className="text-center text-foreground-muted"
                          >
                            No expense tags
                          </TableCell>
                        </TableRow>
                      )}
                    </TableBody>
                  </Table>
                </div>
              </Card>
            </div>
          </>
        ) : (
          <div className="p-4 rounded-lg bg-primary/10 border border-primary/20">
            <p className="text-foreground-muted">
              No data available for {yearByYearSelected}
            </p>
          </div>
        )}
      </div>
    </>
  );
}
