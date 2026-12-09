// Budgets Page
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useToast } from "../contexts/ToastContext";
import { budgetSchema, parseAlertLevels, type BudgetFormData } from "../lib/validations";
import {
  Plus,
  Pencil,
  Trash2,
  Target,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import {
  Button,
  Card,
  Input,
  Badge,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogFooter,
  DialogTitle,
  DialogDescription,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  FormField,
  BudgetsSkeleton,
} from "../components/shadcn";
import { budgetsAPI, categoriesAPI, currenciesAPI, accountsAPI } from "../services/api";
import { format } from "date-fns";
import { formatCurrency as formatCurrencyUtil, formatDate } from "../lib/utils";
import { sumMoney, absMoney, subtractMoney } from "../lib/money";
import { useIsMobile } from "../hooks/useBreakpoint";
import PageHeader from "../components/PageHeader";
import KPICard from "../components/KPICard";

export default function BudgetsPage() {
  const toast = useToast();
  const isMobile = useIsMobile();
  const [openDialog, setOpenDialog] = useState(false);
  const [editingBudget, setEditingBudget] = useState<any>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<any>(null);
  const [expandedBudget, setExpandedBudget] = useState<number | null>(null);
  const [currentYear] = useState(new Date().getFullYear());
  const [currentMonth] = useState(new Date().getMonth() + 1);

  // Budget form with validation
  const {
    control,
    register,
    handleSubmit: handleFormSubmit,
    formState: { errors, isValid },
    reset: resetForm,
    trigger,
  } = useForm<BudgetFormData>({
    resolver: zodResolver(budgetSchema),
    mode: "onChange",
    defaultValues: {
      type_id: "",
      owner_id: "",
      amount: "",
      currency: "EUR",
      period: "monthly",
      start_date: format(new Date(), "yyyy-MM-dd"),
      end_date: "",
      is_active: true,
      alert_levels: "",
    },
  });

  const queryClient = useQueryClient();

  // Fetch budgets
  const { data: budgetsData, isLoading: budgetsLoading } = useQuery({
    queryKey: ["budgets"],
    queryFn: async () => {
      const response = await budgetsAPI.getAll(false);
      return response.data.budgets;
    },
  });

  // Fetch categories for dropdown
  const { data: categoriesData } = useQuery({
    queryKey: ["categories-hierarchy"],
    queryFn: async () => {
      const response = await categoriesAPI.getHierarchy();
      return response.data.categories;
    },
    staleTime: 30 * 60 * 1000,
  });

  // Fetch currencies for dropdown
  const { data: currenciesData } = useQuery({
    queryKey: ["currencies"],
    queryFn: async () => {
      const response = await currenciesAPI.getAll();
      return response.data.currencies;
    },
    staleTime: 30 * 60 * 1000,
  });

  // Fetch owners for dropdown
  const { data: ownersData } = useQuery({
    queryKey: ["owners"],
    queryFn: async () => {
      const response = await accountsAPI.getOwners();
      return response.data.owners;
    },
    staleTime: 30 * 60 * 1000,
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

  // Create budget mutation
  const createMutation = useMutation({
    mutationFn: (data: any) => budgetsAPI.create(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["budgets"] });
      queryClient.invalidateQueries({ queryKey: ["budget-vs-actual"] });
      setOpenDialog(false);
      resetForm();
      toast.success("Budget created successfully!");
    },
    onError: (error: any) => {
      console.error("Failed to create budget:", error);
      const errorMessage =
        error.response?.data?.detail || error.message || "Unknown error";
      toast.error(`Failed to create budget: ${errorMessage}`);
    },
  });

  // Update budget mutation
  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: number; data: any }) =>
      budgetsAPI.update(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["budgets"] });
      queryClient.invalidateQueries({ queryKey: ["budget-vs-actual"] });
      setOpenDialog(false);
      setEditingBudget(null);
      resetForm();
      toast.success("Budget updated successfully!");
    },
    onError: (error: any) => {
      console.error("Failed to update budget:", error);
      const errorMessage =
        error.response?.data?.detail || error.message || "Unknown error";
      toast.error(`Failed to update budget: ${errorMessage}`);
    },
  });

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

  const handleEdit = (budget: any) => {
    setEditingBudget(budget);
    resetForm({
      type_id: budget.type_id.toString(),
      owner_id: budget.owner_id ? budget.owner_id.toString() : "",
      amount: budget.amount.toString(),
      currency: budget.currency || "EUR",
      period: budget.period || "monthly",
      start_date: budget.start_date || format(new Date(), "yyyy-MM-dd"),
      end_date: budget.end_date || "",
      is_active: budget.is_active !== false,
      alert_levels: (budget.alert_levels || []).join(", "),
    });
    setOpenDialog(true);
    // Trigger validation after reset to enable the Update button
    setTimeout(() => trigger(), 0);
  };

  const onSubmit = (formData: BudgetFormData) => {
    const data = {
      type_id: parseInt(formData.type_id),
      owner_id: formData.owner_id ? parseInt(formData.owner_id) : null,
      amount: parseFloat(formData.amount),
      currency: formData.currency,
      period: formData.period,
      start_date: formData.start_date,
      end_date: formData.end_date || null,
      is_active: formData.is_active,
      alert_levels: parseAlertLevels(formData.alert_levels ?? "") ?? [],
    };

    if (editingBudget) {
      updateMutation.mutate({ id: editingBudget.id, data });
    } else {
      createMutation.mutate(data);
    }
  };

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
  const openAddBudget = () => {
    setEditingBudget(null);
    resetForm();
    setOpenDialog(true);
  };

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
                <Card key={item.budget_id} className="p-4 border border-border">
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
                </Card>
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

      {/* Add/Edit Budget Dialog */}
      <Dialog
        open={openDialog}
        onOpenChange={(open) => {
          setOpenDialog(open);
          if (!open) {
            setEditingBudget(null);
            resetForm();
          }
        }}
      >
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>
              {editingBudget ? "Edit budget" : "Add budget"}
            </DialogTitle>
            <DialogDescription>
              {editingBudget
                ? "Update your budget details."
                : "Create a new budget to track your spending."}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleFormSubmit(onSubmit)}>
            <div className="space-y-4 py-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <FormField
                  label="Category"
                  error={errors.type_id?.message}
                  required
                >
                  <Controller
                    name="type_id"
                    control={control}
                    render={({ field }) => (
                      <Select value={field.value} onValueChange={field.onChange}>
                        <SelectTrigger>
                          <SelectValue placeholder="Select category" />
                        </SelectTrigger>
                        <SelectContent>
                          {categoriesData
                            ?.filter((cat: any) => cat.category === "expense")
                            ?.map((category: any) => (
                              <SelectItem
                                key={category.id}
                                value={category.id.toString()}
                              >
                                {category.name}
                              </SelectItem>
                            ))}
                        </SelectContent>
                      </Select>
                    )}
                  />
                </FormField>
                <FormField label="Owner (optional)">
                  <Controller
                    name="owner_id"
                    control={control}
                    render={({ field }) => (
                      <Select value={field.value ?? ""} onValueChange={field.onChange}>
                        <SelectTrigger>
                          <SelectValue placeholder="All owners" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="">All owners</SelectItem>
                          {ownersData?.map((owner: any) => (
                            <SelectItem key={owner.id} value={owner.id.toString()}>
                              {owner.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  />
                </FormField>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <FormField
                  label="Budget amount"
                  error={errors.amount?.message}
                  required
                >
                  <Input
                    type="number"
                    step="0.01"
                    min="0"
                    {...register("amount")}
                  />
                </FormField>
                <FormField
                  label="Currency"
                  error={errors.currency?.message}
                  required
                >
                  <Controller
                    name="currency"
                    control={control}
                    render={({ field }) => (
                      <Select
                        value={field.value}
                        onValueChange={field.onChange}
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {currenciesData?.map((currency: any) => (
                            <SelectItem
                              key={currency.code}
                              value={currency.code}
                            >
                              {currency.code} ({currency.symbol})
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  />
                </FormField>
                <FormField
                  label="Period"
                  error={errors.period?.message}
                  required
                >
                  <Controller
                    name="period"
                    control={control}
                    render={({ field }) => (
                      <Select
                        value={field.value}
                        onValueChange={field.onChange}
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="monthly">Monthly</SelectItem>
                          <SelectItem value="yearly">Yearly</SelectItem>
                        </SelectContent>
                      </Select>
                    )}
                  />
                </FormField>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <FormField
                  label="Start date"
                  error={errors.start_date?.message}
                  required
                >
                  <Input type="date" {...register("start_date")} />
                </FormField>
                <FormField
                  label="End date"
                  helperText="Leave empty for ongoing budget"
                >
                  <Input type="date" {...register("end_date")} />
                </FormField>
              </div>

              <FormField
                label="Extra alerts (%)"
                error={errors.alert_levels?.message}
                helperText="Alerts under the bell come at 90% and when the budget goes over. Add your own levels here, e.g. 50, 75. Each one alerts once per month (or per year for a yearly budget)."
              >
                <Input placeholder="e.g. 50, 75" {...register("alert_levels")} />
              </FormField>

              <FormField label="Status">
                <Controller
                  name="is_active"
                  control={control}
                  render={({ field }) => (
                    <Select
                      value={field.value ? "true" : "false"}
                      onValueChange={(value) =>
                        field.onChange(value === "true")
                      }
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="true">Active</SelectItem>
                        <SelectItem value="false">Inactive</SelectItem>
                      </SelectContent>
                    </Select>
                  )}
                />
              </FormField>
            </div>

            <DialogFooter>
              <Button
                variant="outline"
                type="button"
                onClick={() => {
                  setOpenDialog(false);
                  setEditingBudget(null);
                  resetForm();
                }}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={
                  !isValid ||
                  createMutation.isPending ||
                  updateMutation.isPending
                }
              >
                {editingBudget
                  ? updateMutation.isPending
                    ? "Updating..."
                    : "Update budget"
                  : createMutation.isPending
                    ? "Adding..."
                    : "Add budget"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <Dialog
        open={!!deleteConfirm}
        onOpenChange={() => setDeleteConfirm(null)}
      >
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>Confirm delete</DialogTitle>
            <DialogDescription className="sr-only">
              Confirm deletion of this budget.
            </DialogDescription>
          </DialogHeader>

          <div className="py-4 space-y-4">
            <div className="flex items-start gap-3 p-4 rounded-lg bg-warning/10 text-warning">
              <AlertTriangle className="h-5 w-5 flex-shrink-0 mt-0.5" />
              <p className="text-sm">
                Are you sure you want to delete this budget?
              </p>
            </div>
            {deleteConfirm && (
              <div className="p-4 rounded-lg bg-surface space-y-1">
                <p className="text-sm">
                  <strong>Category:</strong> {deleteConfirm.type_name}
                </p>
                <p className="text-sm">
                  <strong>Amount:</strong>{" "}
                  {formatCurrency(deleteConfirm.amount, deleteConfirm.currency)}
                </p>
                <p className="text-sm">
                  <strong>Currency:</strong> {deleteConfirm.currency || "EUR"}
                </p>
                <p className="text-sm">
                  <strong>Period:</strong> {deleteConfirm.period}
                </p>
              </div>
            )}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteConfirm(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => deleteMutation.mutate(deleteConfirm.id)}
              disabled={deleteMutation.isPending}
            >
              {deleteMutation.isPending ? "Deleting..." : "Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
