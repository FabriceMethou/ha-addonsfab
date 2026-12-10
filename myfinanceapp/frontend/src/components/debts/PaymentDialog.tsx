import { Controller } from "react-hook-form";
import { Button, Input, Dialog, DialogContent, DialogHeader, DialogFooter, DialogTitle, DialogDescription, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, FormField } from "../shadcn";
import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { debtsAPI } from "../../services/api";
import { useToast } from "../../contexts/ToastContext";
import { paymentSchema, type PaymentFormData } from "../../lib/validations";

/** The window that records a payment on a debt. `selectedDebt`: null while closed. */
export default function PaymentDialog({ selectedDebt, onClose }: { selectedDebt: any | null; onClose: () => void }) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const defaultPaymentValues: PaymentFormData = {
    amount: "",
    payment_date: format(new Date(), "yyyy-MM-dd"),
    payment_type: "monthly",
    notes: "",
  };
  const {
    control: paymentControl,
    register: paymentRegister,
    handleSubmit: handlePaymentSubmit,
    formState: { errors: paymentErrors, isValid: isPaymentValid },
    reset: resetPaymentForm,
    watch: watchPayment,
  } = useForm<PaymentFormData>({
    resolver: zodResolver(paymentSchema),
    mode: "onChange",
    defaultValues: defaultPaymentValues,
  });

  const watchPaymentType = watchPayment("payment_type");
  useEffect(() => {
    if (selectedDebt) resetPaymentForm(defaultPaymentValues);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedDebt]);

  // Add payment mutation
  const addPaymentMutation = useMutation({
    mutationFn: (data: any) => debtsAPI.addPayment(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["debts"] });
      queryClient.invalidateQueries({ queryKey: ["debts-summary"] });
      queryClient.invalidateQueries({
        queryKey: ["debt-payments", selectedDebt?.id],
      });
      onClose();
      toast.success("Payment added successfully!");
    },
    onError: (error: any) => {
      console.error("Failed to add payment:", error);
      const errorMessage =
        error.response?.data?.detail || error.message || "Unknown error";
      toast.error(`Failed to add payment: ${errorMessage}`);
    },
  });

  const onSubmitPayment = (formData: PaymentFormData) => {
    if (selectedDebt) {
      const data = {
        debt_id: selectedDebt.id,
        amount: parseFloat(formData.amount),
        payment_date: formData.payment_date,
        payment_type: formData.payment_type,
        notes: formData.notes,
      };
      addPaymentMutation.mutate(data);
    }
  };

  return (
    <>
      <Dialog open={!!selectedDebt} onOpenChange={(open) => !open && onClose()}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>Add a payment to {selectedDebt?.creditor}</DialogTitle>
            <DialogDescription>
              Record a payment toward this debt to update the balance.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handlePaymentSubmit(onSubmitPayment)}>
            <div className="space-y-4 py-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <FormField
                  label="Amount"
                  error={paymentErrors.amount?.message}
                  required
                >
                  <Input
                    {...paymentRegister("amount")}
                    type="number"
                    step="0.01"
                  />
                </FormField>
                <FormField
                  label="Date"
                  error={paymentErrors.payment_date?.message}
                  required
                >
                  <Input {...paymentRegister("payment_date")} type="date" />
                </FormField>
              </div>

              <FormField
                label="Type"
                error={paymentErrors.payment_type?.message}
              >
                <Controller
                  name="payment_type"
                  control={paymentControl}
                  render={({ field }) => (
                    <Select value={field.value} onValueChange={field.onChange}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="monthly">Monthly payment</SelectItem>
                        <SelectItem value="extra">Extra payment</SelectItem>
                      </SelectContent>
                    </Select>
                  )}
                />
                <p className="text-xs text-foreground-muted mt-1">
                  {watchPaymentType === "monthly"
                    ? "Regular monthly payment (includes interest + principal)"
                    : "Extra payment (goes entirely to principal, reduces interest)"}
                </p>
              </FormField>

              <FormField
                label="Notes (optional)"
                error={paymentErrors.notes?.message}
              >
                <Input {...paymentRegister("notes")} />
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
                loading={addPaymentMutation.isPending}
                disabled={!isPaymentValid}
              >
                Add payment
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
