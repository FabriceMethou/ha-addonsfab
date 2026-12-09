import React from "react";
import PeriodFilter from "../PeriodFilter";
import { Card, Badge, Spinner, Input, Table, TableHeader, TableBody, TableHead, TableRow, TableCell, Autocomplete } from "../shadcn";
import { Tag, Wallet, ArrowUpCircle, ArrowDownCircle, Search, Users, ChevronDown, ChevronRight } from "lucide-react";
import { ResponsiveSankey } from "@nivo/sankey";
import WhereMoneyWent from "./WhereMoneyWent";
import { KPICard } from "./shared";

/** Moved out of the page unchanged; every prop is the page's own. */
export default function MoneyFlowTab(props: any) {
  const { expandedExpenseCategories, expandedIncomeCategories, filteredExpenseCategories, filteredExpenseEntities, filteredExpenseTags, filteredIncomeCategories, filteredIncomeEntities, filteredIncomeTags, formatCurrency, isMobile, moneyFlowPeriod, monthOptions, setExpandedExpenseCategories, setExpandedIncomeCategories, setYearByYearSearch, setYearByYearSelected, yearByYearData, yearByYearLoading, yearByYearOptions, yearByYearSearch, yearByYearSelected } = props;
  return (
    <>
      <div className="space-y-6 mt-4">
        {/* Year and Month Selector */}
        <div className="flex flex-wrap gap-2 items-center">
          {/* The year only applies when not using an explicit range */}
          {!moneyFlowPeriod.isCustom && (
            <Autocomplete
              options={yearByYearOptions}
              value={yearByYearSelected}
              onChange={(value) => setYearByYearSelected(value)}
              placeholder="Select year"
              className="w-full sm:w-[150px]"
            />
          )}
          <PeriodFilter
            period={moneyFlowPeriod}
            options={monthOptions}
            placeholder="All Year"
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
                title="Total Income"
                value={formatCurrency(yearByYearData.summary.total_income)}
                icon={
                  <ArrowUpCircle size={24} className="text-emerald-500" />
                }
                iconColor="bg-emerald-500"
                colorClass="text-success"
              />
              <KPICard
                title="Total Expenses"
                value={formatCurrency(
                  yearByYearData.summary.total_expenses,
                )}
                icon={
                  <ArrowDownCircle size={24} className="text-rose-500" />
                }
                iconColor="bg-rose-500"
                colorClass="text-error"
              />
              <KPICard
                title="Net Savings"
                value={formatCurrency(yearByYearData.summary.net)}
                icon={
                  <Wallet
                    size={24}
                    className={
                      yearByYearData.summary.net >= 0
                        ? "text-emerald-500"
                        : "text-rose-500"
                    }
                  />
                }
                iconColor={
                  yearByYearData.summary.net >= 0
                    ? "bg-emerald-500"
                    : "bg-rose-500"
                }
                colorClass={
                  yearByYearData.summary.net >= 0
                    ? "text-success"
                    : "text-error"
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
                    Money Flow
                  </h3>
                  <div className="h-[400px]">
                    <ResponsiveSankey
                      data={{
                        nodes: yearByYearData.sankey.nodes.map(
                          (node: any) => ({
                            id: node.id,
                            nodeColor:
                              node.type === "income"
                                ? "#10b981"
                                : node.type === "expense"
                                  ? "#ef4444"
                                  : "#3b82f6",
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
                        if (nodeData?.type === "income") return "#10b981";
                        if (nodeData?.type === "expense") return "#ef4444";
                        return "#3b82f6";
                      }}
                      nodeOpacity={1}
                      nodeHoverOpacity={1}
                      nodeThickness={18}
                      nodeSpacing={24}
                      nodeBorderWidth={0}
                      nodeBorderRadius={3}
                      linkOpacity={0.5}
                      linkHoverOpacity={0.8}
                      linkContract={3}
                      enableLinkGradient={true}
                      labelPosition="outside"
                      labelOrientation="horizontal"
                      labelPadding={16}
                      labelTextColor="#888888"
                      label={(node: any) => {
                        const nodeData = yearByYearData.sankey.nodes.find(
                          (n: any) => n.id === node.id,
                        );
                        return nodeData?.label || node.id;
                      }}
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
                      valueFormat={(value) => formatCurrency(value)}
                    />
                  </div>
                </Card>
              )}

            {/* Search input for tables */}
            <div className="flex items-center gap-2">
              <Search className="w-4 h-4 text-foreground-muted" />
              <Input
                placeholder="Search categories, vendors, or tags..."
                value={yearByYearSearch}
                onChange={(e) => setYearByYearSearch(e.target.value)}
                className="max-w-sm"
              />
            </div>

            {/* 6 Tables in 2-column grid */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Income by Category with Subcategories */}
              <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
                <h3 className="text-lg font-semibold text-foreground mb-4 flex items-center gap-2">
                  <ArrowUpCircle className="w-5 h-5 text-emerald-500" />
                  Income by Category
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
                              <TableCell className="text-right text-success font-medium">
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
                                  <TableCell className="text-right text-success/80">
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

              {/* Expenses by Category with Subcategories */}
              <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
                <h3 className="text-lg font-semibold text-foreground mb-4 flex items-center gap-2">
                  <ArrowDownCircle className="w-5 h-5 text-rose-500" />
                  Expenses by Category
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
                              <TableCell className="text-right text-error font-medium">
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
                                  <TableCell className="text-right text-error/80">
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

              {/* Income by Vendor */}
              <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
                <h3 className="text-lg font-semibold text-foreground mb-4 flex items-center gap-2">
                  <Users className="w-5 h-5 text-emerald-500" />
                  Income by Vendor
                </h3>
                <div className="max-h-[300px] overflow-y-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Vendor</TableHead>
                        <TableHead className="text-right">Amount</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filteredIncomeEntities.map(
                        (item: any, index: number) => (
                          <TableRow key={item.name + index}>
                            <TableCell>{item.name}</TableCell>
                            <TableCell className="text-right text-success">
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

              {/* Expenses by Vendor */}
              <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
                <h3 className="text-lg font-semibold text-foreground mb-4 flex items-center gap-2">
                  <Users className="w-5 h-5 text-rose-500" />
                  Expenses by Vendor
                </h3>
                <div className="max-h-[300px] overflow-y-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Vendor</TableHead>
                        <TableHead className="text-right">Amount</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filteredExpenseEntities.map(
                        (item: any, index: number) => (
                          <TableRow key={item.name + index}>
                            <TableCell>{item.name}</TableCell>
                            <TableCell className="text-right text-error">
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

              {/* Income by Tag */}
              <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
                <h3 className="text-lg font-semibold text-foreground mb-4 flex items-center gap-2">
                  <Tag className="w-5 h-5 text-emerald-500" />
                  Income by Tag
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
                            <TableCell className="text-right text-success">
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

              {/* Expenses by Tag */}
              <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
                <h3 className="text-lg font-semibold text-foreground mb-4 flex items-center gap-2">
                  <Tag className="w-5 h-5 text-rose-500" />
                  Expenses by Tag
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
                            <TableCell className="text-right text-error">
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
