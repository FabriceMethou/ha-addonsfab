// Budgets Page
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useToast } from "../contexts/ToastContext";
import {
  Plus,
  Pencil,
  Trash2,
  Target,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import {
  Button,
  Card,
  Badge,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  BudgetsSkeleton,
} from "../components/shadcn";
import { budgetsAPI } from "../services/api";
import { format } from "date-fns";
import { formatCurrency as formatCurrencyUtil, formatDate } from "../lib/utils";
import { sumMoney, sumMoneyArray, absMoney, subtractMoney } from "../lib/money";
import { useIsMobile } from "../hooks/useBreakpoint";
import { useLastLineEntered } from "../hooks/useLastLineEntered";
import PageHeader from "../components/PageHeader";
import KPICard from "../components/KPICard";
import ConfirmDialog from "../components/ConfirmDialog";
import BudgetDialog from "../components/budgets/BudgetDialog";
import { OCCASIONS } from "../lib/occasions";

export default function BudgetsPage() {
  const toast = useToast();
  const isMobile = useIsMobile();
  const lastLineEntered = useLastLineEntered();
  // The add/edit window: undefined while closed, null to add a budget.
  const [dialogBudget, setDialogBudget] = useState<any>(undefined);
  const [deleteConfirm, setDeleteConfirm] = useState<any>(null);
  const [expandedBudget, setExpandedBudget] = useState<number | null>(null);
  const [currentYear] = useState(new Date().getFullYear());
  const [currentMonth] = useState(new Date().getMonth() + 1);
  const navigate = useNavigate();
  // The lines a budget counts: its category and person, over its period (the
  // month, or 1 January to the month's end for a yearly one).
  const showLines = (item: any) => {
    const monthEnd = format(new Date(currentYear, currentMonth, 0), "yyyy-MM-dd");
    navigate("/transactions", {
      state: {
        presetFilters: {
          category_name: item.type_name,
          owner_id: item.owner_id || undefined,
          start_date: item.period === "yearly"
            ? `${currentYear}-01-01`
            : format(new Date(currentYear, currentMonth - 1, 1), "yyyy-MM-dd"),
          end_date: monthEnd,
          from_budget: true,
        },
      },
    });
  };

  const queryClient = useQueryClient();

  // Fetch budgets
  const { data: budgetsData, isLoading: budgetsLoading } = useQuery({
    queryKey: ["budgets"],
    queryFn: async () => {
      const response = await budgetsAPI.getAll(false);
      return response.data.budgets;
    },
  });

  // Fetch budget vs actual for current month
  const { data: vsActualResponse } = useQuery({
    queryKey: ["budget-vs-actual", currentYear, currentMonth],
    queryFn: async () => {
      const response = await budgetsAPI.getVsActual(currentYear, currentMonth);
      return response.data;
    },
  });

  // Extract categories and display currency from response
  const vsActualData = vsActualResponse?.categories || [];
  const displayCurrency = vsActualResponse?.display_currency || "EUR";

  // Delete budget mutation
  const deleteMutation = useMutation({
    mutationFn: (id: number) => budgetsAPI.delete(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["budgets"] });
      queryClient.invalidateQueries({ queryKey: ["budget-vs-actual"] });
      setDeleteConfirm(null);
      toast.success("Budget deleted successfully!");
    },
    onError: (error: any) => {
      console.error("Failed to delete budget:", error);
      const errorMessage =
        error.response?.data?.detail || error.message || "Unknown error";
      toast.error(`Failed to delete budget: ${errorMessage}`);
    },
  });

  const formatCurrency = (amount: number, currency?: string) => {
    return formatCurrencyUtil(amount, currency || displayCurrency);
  };

  // The real share used (194% when over): the bar caps itself at full.
  const calculateProgress = (spent: number, budget: number) =>
    budget === 0 ? 0 : (spent / budget) * 100;

  if (budgetsLoading) {
    return <BudgetsSkeleton />;
  }

  // Calculate KPI metrics using precise decimal arithmetic
  const monthlyActiveBudgets = (budgetsData || []).filter(
    (b: any) => b.period === "monthly" && b.is_active,
  );
  const totalMonthlyBudget = sumMoney(
    monthlyActiveBudgets,
    (b: any) => b.amount,
  );
  const budgetsOnTrack =
    vsActualData?.filter((item: any) => item.actual <= item.budget).length || 0;
  const totalTrackedBudgets = vsActualData?.length || 0;
  // What is left in this month's budgets, as on the dashboard (yearly ones aside).
  const monthlyRows = (vsActualData || []).filter((item: any) => item.period !== "yearly");
  const leftThisMonth = subtractMoney(
    sumMoney(monthlyRows, (item: any) => item.budget),
    sumMoney(monthlyRows, (item: any) => Math.max(0, item.actual || 0)),
  );
  const monthName = format(new Date(currentYear, currentMonth - 1), "MMMM");
  const openAddBudget = () => setDialogBudget(null);
  const handleEdit = (budget: any) => setDialogBudget(budget);

  return (
    <div className="space-y-6">
      {/* Header: the answer first (DESIGN.md) */}
      <PageHeader
        title="Budgets"
        description={
          monthlyRows.length === 0
            ? "Monthly spending limits by category"
            : leftThisMonth < 0
              ? `${formatCurrency(absMoney(leftThisMonth))} over your budgets this ${monthName}`
              : `${formatCurrency(leftThisMonth)} left in your budgets this ${monthName}`
        }
        actions={
          <Button onClick={openAddBudget}>
            <Plus className="h-4 w-4 mr-2" />
            Add budget
          </Button>
        }
      />

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-4">
        <KPICard title="Budgeted per month" value={formatCurrency(totalMonthlyBudget)} />
        <KPICard
          title="Left this month"
          subtitle={lastLineEntered}
          value={
            leftThisMonth < 0
              ? `${formatCurrency(absMoney(leftThisMonth))} over`
              : formatCurrency(leftThisMonth)
          }
          valueClassName={leftThisMonth < 0 ? "text-error" : leftThisMonth > 0 ? "text-success" : "text-foreground-muted"}
        />
        <div className="col-span-2 sm:col-span-1">
          <KPICard
            title="On track"
            className="h-full"
            value={totalTrackedBudgets ? `${budgetsOnTrack} of ${totalTrackedBudgets}` : "-"}
          />
        </div>
      </div>

      {/* Current Month Budget vs Actual */}
      {vsActualData && vsActualData.length > 0 && (
        <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
          <div className="flex justify-between items-center mb-4">
            <h2 className="text-lg font-semibold text-foreground">
              {format(new Date(currentYear, currentMonth - 1), "MMMM yyyy")}: spent against budget
            </h2>
            <span className="text-xs text-foreground-muted">
              In {displayCurrency}
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {vsActualData.map((item: any) => {
              const progress = calculateProgress(item.actual, item.budget);
              const remaining = item.budget - item.actual;

              return (
                <div
                  key={item.budget_id}
                  className="glass p-4 border border-border cursor-pointer hover:bg-surface-hover transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  role="link"
                  tabIndex={0}
                  aria-label={`${item.type_name}: show the lines counted in this budget`}
                  onClick={() => showLines(item)}
                  onKeyDown={(e: React.KeyboardEvent) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      showLines(item);
                    }
                  }}
                >
                  <div className="flex justify-between items-center mb-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <h3 className="font-medium text-foreground truncate">
                        {item.type_name}
                      </h3>
                      {item.period === "yearly" && (
                        <Badge variant="secondary" size="sm" className="shrink-0">
                          {item.period_key} so far
                        </Badge>
                      )}
                      {item.owner_name && (
                        <span className="shrink-0 text-sm text-foreground-muted">
                          {item.owner_name}
                        </span>
                      )}
                    </div>
                    <span className={`shrink-0 text-sm tabular-nums ${remaining >= 0 ? "text-foreground-muted" : "text-error"}`}>
                      {remaining >= 0
                        ? `${formatCurrency(remaining)} left`
                        : `${formatCurrency(absMoney(remaining))} over`}
                    </span>
                  </div>
                  <p className="text-sm text-foreground-muted tabular-nums mb-2">
                    {formatCurrency(item.actual)} of {formatCurrency(item.budget)}
                  </p>
                  <div
                    className="h-1.5 rounded-full bg-surface-hover overflow-hidden"
                    role="img"
                    aria-label={`${progress.toFixed(1)}% used`}
                  >
                    <div
                      className={`h-full rounded-full ${remaining < 0 ? "bg-error" : "bg-foreground-subtle/50"}`}
                      style={{ width: `${Math.min(100, progress)}%` }}
                    />
                  </div>
                  <p className="text-xs text-foreground-muted mt-1 tabular-nums">
                    {progress.toFixed(1)}% used
                    {item.period === "yearly" && " of the year's budget"}
                    {item.alert_levels?.length > 0 &&
                      ` · extra alerts at ${item.alert_levels.map((l: number) => `${l}%`).join(", ")}`}
                  </p>
                  {Object.keys(item.by_occasion || {}).length > 0 && (
                    <p className="text-xs text-foreground-muted mt-1 tabular-nums">
                      {[
                        `Usual ${formatCurrency(subtractMoney(item.actual, sumMoneyArray(Object.values(item.by_occasion) as number[])))}`,
                        ...OCCASIONS.filter((o) => item.by_occasion[o.value]).map(
                          (o) => `${o.label} ${formatCurrency(item.by_occasion[o.value])}`,
                        ),
                      ].join(" · ")}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {/* All Budgets Table */}
      <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
        <h2 className="text-lg font-semibold text-foreground mb-4">
          All budgets
        </h2>
        {budgetsData && budgetsData.length > 0 ? (
          isMobile ? (
            <div className="space-y-3">
              {budgetsData.map((budget: any) => {
                const isExpanded = expandedBudget === budget.id;
                return (
                  <Card
                    key={budget.id}
                    className={`rounded-xl overflow-hidden border border-border bg-card/50 backdrop-blur-sm transition-[color,background-color,border-color,box-shadow] ${
                      isExpanded ? "ring-2 ring-primary/50" : ""
                    }`}
                  >
                    <div
                      className="p-4 cursor-pointer hover:bg-surface-hover transition-colors"
                      onClick={() =>
                        setExpandedBudget(isExpanded ? null : budget.id)
                      }
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex-1 min-w-0">
                          <div className="font-medium text-foreground truncate">
                            {budget.type_name || "Unknown category"}
                          </div>
                          <div className="mt-1 text-sm text-foreground-muted">
                            {budget.period === "monthly" ? "Monthly" : "Yearly"}
                            {!budget.is_active && " · Inactive"}
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <div className="text-right">
                            <div className="font-semibold tabular-nums text-foreground">
                              {formatCurrency(budget.amount, budget.currency)}
                            </div>
                          </div>
                          {isExpanded ? (
                            <ChevronUp className="h-5 w-5 text-foreground-muted flex-shrink-0" />
                          ) : (
                            <ChevronDown className="h-5 w-5 text-foreground-muted flex-shrink-0" />
                          )}
                        </div>
                      </div>
                    </div>
                    {isExpanded && (
                      <div className="border-t border-border px-4 py-3">
                        <div className="grid grid-cols-2 gap-3 mb-3">
                          <div>
                            <div className="text-xs text-foreground-muted mb-1">
                              Start date
                            </div>
                            <div className="text-sm text-foreground">
                              {budget.start_date
                                ? formatDate(budget.start_date)
                                : "-"}
                            </div>
                          </div>
                          <div>
                            <div className="text-xs text-foreground-muted mb-1">
                              End date
                            </div>
                            <div className="text-sm text-foreground">
                              {budget.end_date
                                ? formatDate(budget.end_date)
                                : "Ongoing"}
                            </div>
                          </div>
                          <div>
                            <div className="text-xs text-foreground-muted mb-1">
                              Status
                            </div>
                            <div className="text-sm">
                              {budget.is_active ? "Active" : "Inactive"}
                            </div>
                          </div>
                        </div>
                        <div className="flex gap-1 pt-2 border-t border-border">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleEdit(budget)}
                            className="flex-1"
                          >
                            <Pencil className="h-4 w-4 mr-2" />
                            Edit
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setDeleteConfirm(budget)}
                            className="flex-1 text-error hover:text-error"
                          >
                            <Trash2 className="h-4 w-4 mr-2" />
                            Delete
                          </Button>
                        </div>
                      </div>
                    )}
                  </Card>
                );
              })}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Category</TableHead>
                    <TableHead>Owner</TableHead>
                    <TableHead>Amount</TableHead>
                    <TableHead>Currency</TableHead>
                    <TableHead>Period</TableHead>
                    <TableHead>Start date</TableHead>
                    <TableHead>End date</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {budgetsData.map((budget: any) => (
                    <TableRow key={budget.id}>
                      <TableCell className="font-medium">
                        {budget.type_name || "Unknown category"}
                      </TableCell>
                      <TableCell>
                        {budget.owner_name ? (
                          <span className="text-sm">{budget.owner_name}</span>
                        ) : (
                          <span className="text-foreground-muted text-sm">All</span>
                        )}
                      </TableCell>
                      <TableCell className="tabular-nums">
                        {formatCurrency(budget.amount, budget.currency)}
                      </TableCell>
                      <TableCell className="text-foreground-muted">
                        {budget.currency || "EUR"}
                      </TableCell>
                      <TableCell className="text-foreground-muted">
                        {budget.period === "monthly" ? "Monthly" : "Yearly"}
                      </TableCell>
                      <TableCell>
                        {budget.start_date
                          ? formatDate(budget.start_date)
                          : "-"}
                      </TableCell>
                      <TableCell>
                        {budget.end_date
                          ? formatDate(budget.end_date)
                          : "Ongoing"}
                      </TableCell>
                      <TableCell className="text-foreground-muted">
                        {budget.is_active ? "" : "Inactive"}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-1">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleEdit(budget)}
                            aria-label="Edit budget"
                          >
                            <Pencil className="h-4 w-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setDeleteConfirm(budget)}
                            className="text-foreground-muted hover:text-error"
                            aria-label="Delete budget"
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )
        ) : (
          <div className="flex flex-col items-center justify-center min-h-[200px]">
            <Target className="h-16 w-16 text-foreground-muted mb-4" />
            <p className="text-foreground-muted mb-4">
              No budget yet. A budget sets how much a category may cost each month.
            </p>
            <Button onClick={openAddBudget}>
              <Plus className="h-4 w-4 mr-2" />
              Add budget
            </Button>
          </div>
        )}
      </Card>

      <BudgetDialog budget={dialogBudget} onClose={() => setDialogBudget(undefined)} />

      <ConfirmDialog
        open={!!deleteConfirm}
        onClose={() => setDeleteConfirm(null)}
        title="Delete this budget?"
        description={deleteConfirm &&
          `The ${deleteConfirm.type_name} budget of ${formatCurrency(deleteConfirm.amount, deleteConfirm.currency)} (${deleteConfirm.period}) is deleted. Your transactions do not change.`}
        onConfirm={() => deleteMutation.mutate(deleteConfirm.id)}
        pending={deleteMutation.isPending}
        size="sm"
      />
    </div>
  );
}
