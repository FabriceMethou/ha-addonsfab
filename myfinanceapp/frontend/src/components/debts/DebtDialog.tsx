import { AccountOptions } from "../AccountOptions";
import { Controller } from "react-hook-form";
import { Button, Input, Dialog, DialogContent, DialogHeader, DialogFooter, DialogTitle, DialogDescription, Textarea, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, FormField } from "../shadcn";
import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { debtsAPI } from "../../services/api";
import { useToast } from "../../contexts/ToastContext";
import { useAccounts, useCurrencies } from "../../hooks/useLists";
import { debtSchema, type DebtFormData } from "../../lib/validations";

/** The window that adds or edits a debt. `editingDebt`: undefined while
 * closed, null to add one, else the one to edit. */
export default function DebtDialog({ editingDebt, onClose }: { editingDebt: any | null | undefined; onClose: () => void }) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const { data: accountsData } = useAccounts();
  const { data: currenciesData } = useCurrencies();
  const defaultDebtValues: DebtFormData = {
    creditor: "",
    original_amount: "",
    current_balance: "",
    interest_rate: "",
    interest_type: "simple",
    minimum_payment: "",
    payment_day: "1",
    due_date: format(new Date(), "yyyy-MM-dd"),
    status: "active",
    notes: "",
    account_id: "",
    currency: "EUR",
  };
  const {
    control: debtControl,
    register: debtRegister,
    handleSubmit: handleDebtSubmit,
    formState: { errors: debtErrors, isValid: isDebtValid },
    reset: resetDebtForm,
    setError: setDebtError,
  } = useForm<DebtFormData>({
    resolver: zodResolver(debtSchema),
    mode: "onChange",
    defaultValues: defaultDebtValues,
  });
  // Each opening starts from the debt being edited, or an empty form.
  useEffect(() => {
    if (editingDebt === undefined) return;
    const debt = editingDebt;
    resetDebtForm(
      debt
        ? {
          creditor: debt.creditor,
          original_amount: debt.original_amount.toString(),
          current_balance: debt.current_balance.toString(),
          interest_rate: debt.interest_rate?.toString() || "0",
          interest_type: debt.interest_type || "simple",
          minimum_payment: debt.minimum_payment?.toString() || "0",
          payment_day: debt.payment_day?.toString() || "1",
          due_date: debt.due_date || format(new Date(), "yyyy-MM-dd"),
          status: debt.status,
          notes: debt.notes || "",
          account_id: debt.account_id?.toString() || "",
          currency: debt.currency || "EUR",
        }
        : defaultDebtValues,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editingDebt]);

  // Create debt mutation
  const createMutation = useMutation({
    mutationFn: (data: any) => debtsAPI.create(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["debts"] });
      queryClient.invalidateQueries({ queryKey: ["debts-summary"] });
      onClose();
      toast.success("Debt created successfully!");
    },
    onError: (error: any) => {
      console.error("Failed to create debt:", error);
      const errorMessage =
        error.response?.data?.detail || error.message || "Unknown error";
      toast.error(`Failed to create debt: ${errorMessage}`);
    },
  });
  // Update debt mutation
  const updateMutation = useMutation({
    mutationFn: ({ id, data }: any) => debtsAPI.update(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["debts"] });
      queryClient.invalidateQueries({ queryKey: ["debts-summary"] });
      onClose();
      toast.success("Debt updated successfully!");
    },
    onError: (error: any) => {
      console.error("Failed to update debt:", error);
      const errorMessage =
        error.response?.data?.detail || error.message || "Unknown error";
      toast.error(`Failed to update debt: ${errorMessage}`);
    },
  });

  const onSubmitDebt = (formData: DebtFormData) => {
    // The server needs it to record the payments.
    if (!editingDebt && !formData.account_id) {
      setDebtError("account_id", { message: "Choose the account the payments leave from" });
      return;
    }
    const data: any = {};

    // Always include creditor
    if (formData.creditor) {
      data.creditor = formData.creditor;
    }

    // Only include original_amount when creating a new debt
    if (!editingDebt && formData.original_amount) {
      data.original_amount = parseFloat(formData.original_amount);
    }

    // Include current_balance if provided
    if (formData.current_balance) {
      const balance = parseFloat(formData.current_balance);
      if (!isNaN(balance)) {
        data.current_balance = balance;
      }
    }

    // Include interest_rate if provided
    if (formData.interest_rate) {
      const rate = parseFloat(formData.interest_rate);
      if (!isNaN(rate)) {
        data.interest_rate = rate;
      }
    }


    // Include minimum_payment if provided
    if (formData.minimum_payment) {
      const payment = parseFloat(formData.minimum_payment);
      if (!isNaN(payment)) {
        data.minimum_payment = payment;
      }
    }

    // Include payment_day if provided
    if (formData.payment_day) {
      const day = parseInt(formData.payment_day);
      if (!isNaN(day)) {
        data.payment_day = day;
      }
    }

    // Include due_date if provided
    if (formData.due_date) {
      data.due_date = formData.due_date;
    }

    // Include status
    if (formData.status) {
      data.status = formData.status;
    }

    // Include notes (can be empty string)
    data.notes = formData.notes || "";

    // Include linked_account_id if provided
    if (formData.account_id) {
      const accountId = parseInt(formData.account_id);
      if (!isNaN(accountId)) {
        data.linked_account_id = accountId;
      }
    }

    // Include currency
    if (formData.currency) {
      data.currency = formData.currency;
    }

    if (editingDebt) {
      updateMutation.mutate({ id: editingDebt.id, data });
    } else {
      createMutation.mutate(data);
    }
  };

  return (
    <>
      <Dialog open={editingDebt !== undefined} onOpenChange={(open) => !open && onClose()}>
        <DialogContent size="lg">
          <DialogHeader>
            <DialogTitle>{editingDebt ? "Edit debt" : "Add a debt"}</DialogTitle>
            <DialogDescription>
              {editingDebt
                ? "Update debt details below."
                : "Enter the details for your new debt."}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleDebtSubmit(onSubmitDebt)}>
            <div className="space-y-4 py-4">
              <FormField
                label="Name"
                error={debtErrors.creditor?.message}
                required
              >
                <Input
                  {...debtRegister("creditor")}
                  placeholder="Car loan, mortgage, credit card"
                />
              </FormField>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <FormField
                  label="Amount borrowed"
                  error={debtErrors.original_amount?.message}
                  required={!editingDebt}
                >
                  <Input
                    {...debtRegister("original_amount")}
                    type="number"
                    step="0.01"
                    disabled={!!editingDebt}
                  />
                  {editingDebt && (
                    <p className="text-xs text-foreground-muted mt-1">
                      Original amount cannot be modified
                    </p>
                  )}
                </FormField>
                <FormField
                  label="Still owed (optional)"
                  error={debtErrors.current_balance?.message}
                >
                  <Input
                    {...debtRegister("current_balance")}
                    type="number"
                    step="0.01"
                  />
                  <p className="text-xs text-foreground-muted mt-1">
                    Leave empty to default to original amount.
                  </p>
                </FormField>
              </div>

              <FormField
                label="Currency"
                error={debtErrors.currency?.message}
                required
              >
                <Controller
                  name="currency"
                  control={debtControl}
                  render={({ field }) => (
                    <Select value={field.value} onValueChange={field.onChange}>
                      <SelectTrigger>
                        <SelectValue placeholder="Choose the currency" />
                      </SelectTrigger>
                      <SelectContent>
                        {currenciesData?.map((currency: any) => (
                          <SelectItem key={currency.code} value={currency.code}>
                            {currency.code} - {currency.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
              </FormField>

              <FormField
                label="Paid from"
                error={debtErrors.account_id?.message}
                required={!editingDebt}
              >
                <Controller
                  name="account_id"
                  control={debtControl}
                  render={({ field }) => (
                    <Select value={field.value} onValueChange={field.onChange}>
                      <SelectTrigger>
                        <SelectValue placeholder="Choose the account" />
                      </SelectTrigger>
                      <SelectContent>
                        {editingDebt && <SelectItem value="">None</SelectItem>}
                        <AccountOptions accounts={accountsData} />
                      </SelectContent>
                    </Select>
                  )}
                />
                <p className="text-xs text-foreground-muted mt-1">
                  The account the payments leave from.
                </p>
              </FormField>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <FormField
                  label="Interest rate (%)"
                  error={debtErrors.interest_rate?.message}
                >
                  <Input
                    {...debtRegister("interest_rate")}
                    type="number"
                    step="0.01"
                  />
                </FormField>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <FormField
                  label="Monthly Payment"
                  error={debtErrors.minimum_payment?.message}
                >
                  <Input
                    {...debtRegister("minimum_payment")}
                    type="number"
                    step="0.01"
                  />
                </FormField>
                <FormField
                  label="Day of the month it is due"
                  error={debtErrors.payment_day?.message}
                >
                  <Input
                    {...debtRegister("payment_day")}
                    type="number"
                    min={1}
                    max={28}
                  />
                  <p className="text-xs text-foreground-muted mt-1">
                    Day of month (1-28)
                  </p>
                </FormField>
              </div>

              <FormField
                label="Start date"
                error={debtErrors.due_date?.message}
                required
              >
                <Input {...debtRegister("due_date")} type="date" />
                <p className="text-xs text-foreground-muted mt-1">
                  Date when debt starts or first payment is due
                </p>
              </FormField>

              <FormField
                label="Notes (optional)"
                error={debtErrors.notes?.message}
              >
                <Textarea {...debtRegister("notes")} rows={2} />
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
                loading={createMutation.isPending || updateMutation.isPending}
                disabled={!isDebtValid}
              >
                {editingDebt ? "Save" : "Add debt"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
