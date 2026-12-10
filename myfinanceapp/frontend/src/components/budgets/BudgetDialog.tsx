// The window that adds or edits a budget: its form, the lists it offers and
// its save.
import { useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { format } from "date-fns";
import { useToast } from "../../contexts/ToastContext";
import { budgetSchema, parseAlertLevels, type BudgetFormData } from "../../lib/validations";
import { budgetsAPI, categoriesAPI } from "../../services/api";
import { useCurrencies, useOwners } from "../../hooks/useLists";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  FormField,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../shadcn";

const emptyBudget = (): BudgetFormData => ({
  type_id: "",
  owner_id: "",
  amount: "",
  currency: "EUR",
  period: "monthly",
  start_date: format(new Date(), "yyyy-MM-dd"),
  end_date: "",
  is_active: true,
  alert_levels: "",
});

/** `budget`: undefined while closed, null to add one, else the one to edit. */
export default function BudgetDialog({
  budget,
  onClose,
}: {
  budget: any | null | undefined;
  onClose: () => void;
}) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const {
    control,
    register,
    handleSubmit: handleFormSubmit,
    formState: { errors, isValid },
    reset,
    trigger,
  } = useForm<BudgetFormData>({
    resolver: zodResolver(budgetSchema),
    mode: "onChange",
    defaultValues: emptyBudget(),
  });

  // Each opening starts from the budget being edited, or an empty form.
  useEffect(() => {
    if (budget === undefined) return;
    reset(
      budget
        ? {
            type_id: budget.type_id.toString(),
            owner_id: budget.owner_id ? budget.owner_id.toString() : "",
            amount: budget.amount.toString(),
            currency: budget.currency || "EUR",
            period: budget.period || "monthly",
            start_date: budget.start_date || format(new Date(), "yyyy-MM-dd"),
            end_date: budget.end_date || "",
            is_active: budget.is_active !== false,
            alert_levels: (budget.alert_levels || []).join(", "),
          }
        : emptyBudget(),
    );
    // Validate the loaded values, so Update is enabled at once.
    if (budget) setTimeout(() => trigger(), 0);
  }, [budget, reset, trigger]);

  const { data: categoriesData } = useQuery({
    queryKey: ["categories-hierarchy"],
    queryFn: async () => (await categoriesAPI.getHierarchy()).data.categories,
    staleTime: 30 * 60 * 1000,
  });
  const { data: currenciesData } = useCurrencies();
  const { data: ownersData } = useOwners();

  const saved = (what: string) => () => {
    queryClient.invalidateQueries({ queryKey: ["budgets"] });
    queryClient.invalidateQueries({ queryKey: ["budget-vs-actual"] });
    toast.success(what);
    onClose();
  };
  const failed = (error: any) =>
    toast.error(`Could not save the budget: ${error.response?.data?.detail || error.message}`);
  const createMutation = useMutation({
    mutationFn: (data: any) => budgetsAPI.create(data),
    onSuccess: saved("Budget added"),
    onError: failed,
  });
  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: number; data: any }) => budgetsAPI.update(id, data),
    onSuccess: saved("Budget updated"),
    onError: failed,
  });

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
    if (budget) updateMutation.mutate({ id: budget.id, data });
    else createMutation.mutate(data);
  };

  return (
    <Dialog
      open={budget !== undefined}
      onOpenChange={(isOpen) => !isOpen && onClose()}
    >
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>
            {budget ? "Edit budget" : "Add budget"}
          </DialogTitle>
          <DialogDescription>
            {budget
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
              onClick={onClose}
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
              {budget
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
  );
}
