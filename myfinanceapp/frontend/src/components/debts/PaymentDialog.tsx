import { Controller } from "react-hook-form";
import { Button, Input, Dialog, DialogContent, DialogHeader, DialogFooter, DialogTitle, DialogDescription, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, FormField } from "../shadcn";

/** Moved out of the page unchanged; every prop is the page's own. */
export default function PaymentDialog(props: any) {
  const { addPaymentMutation, handlePaymentSubmit, isPaymentValid, onSubmitPayment, paymentControl, paymentDialog, paymentErrors, paymentRegister, selectedDebt, setPaymentDialog, watchPaymentType } = props;
  return (
    <>
      <Dialog open={paymentDialog} onOpenChange={setPaymentDialog}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>Add Payment to {selectedDebt?.creditor}</DialogTitle>
            <DialogDescription>
              Record a payment toward this debt to update the balance.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handlePaymentSubmit(onSubmitPayment)}>
            <div className="space-y-4 py-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <FormField
                  label="Payment Amount"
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
                  label="Payment Date"
                  error={paymentErrors.payment_date?.message}
                  required
                >
                  <Input {...paymentRegister("payment_date")} type="date" />
                </FormField>
              </div>

              <FormField
                label="Payment Type"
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
                        <SelectItem value="monthly">Monthly Payment</SelectItem>
                        <SelectItem value="extra">Extra Payment</SelectItem>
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
                label="Notes (Optional)"
                error={paymentErrors.notes?.message}
              >
                <Input {...paymentRegister("notes")} />
              </FormField>
            </div>

            <DialogFooter>
              <Button
                variant="outline"
                type="button"
                onClick={() => setPaymentDialog(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                loading={addPaymentMutation.isPending}
                disabled={!isPaymentValid}
              >
                Add Payment
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
