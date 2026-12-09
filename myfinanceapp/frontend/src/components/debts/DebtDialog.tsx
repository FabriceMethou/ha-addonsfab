import { AccountOptions } from "../AccountOptions";
import { Controller } from "react-hook-form";
import { Button, Input, Dialog, DialogContent, DialogHeader, DialogFooter, DialogTitle, DialogDescription, Textarea, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, FormField } from "../shadcn";

/** Moved out of the page unchanged; every prop is the page's own. */
export default function DebtDialog(props: any) {
  const { accountsData, createMutation, currenciesData, debtControl, debtDialog, debtErrors, debtRegister, editingDebt, handleDebtSubmit, isDebtValid, onSubmitDebt, setDebtDialog, updateMutation } = props;
  return (
    <>
      <Dialog open={debtDialog} onOpenChange={setDebtDialog}>
        <DialogContent size="lg">
          <DialogHeader>
            <DialogTitle>{editingDebt ? "Edit Debt" : "Add Debt"}</DialogTitle>
            <DialogDescription>
              {editingDebt
                ? "Update debt details below."
                : "Enter the details for your new debt."}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleDebtSubmit(onSubmitDebt)}>
            <div className="space-y-4 py-4">
              <FormField
                label="Debt Name"
                error={debtErrors.creditor?.message}
                required
              >
                <Input
                  {...debtRegister("creditor")}
                  placeholder="e.g., Credit Card, Car Loan, Mortgage"
                />
              </FormField>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <FormField
                  label="Original Amount"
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
                  label="Current Balance (Optional)"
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
                        <SelectValue placeholder="Select currency" />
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
                label="Link to Account (Optional)"
                error={debtErrors.account_id?.message}
              >
                <Controller
                  name="account_id"
                  control={debtControl}
                  render={({ field }) => (
                    <Select value={field.value} onValueChange={field.onChange}>
                      <SelectTrigger>
                        <SelectValue placeholder="Select an account" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="">None</SelectItem>
                        <AccountOptions accounts={accountsData} />
                      </SelectContent>
                    </Select>
                  )}
                />
                <p className="text-xs text-foreground-muted mt-1">
                  Link this debt to an account for tracking purposes.
                </p>
              </FormField>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <FormField
                  label="Interest Rate (%)"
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
                  label="Payment Due Day of Month"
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
                label="Start Date"
                error={debtErrors.due_date?.message}
                required
              >
                <Input {...debtRegister("due_date")} type="date" />
                <p className="text-xs text-foreground-muted mt-1">
                  Date when debt starts or first payment is due
                </p>
              </FormField>

              <FormField
                label="Notes (Optional)"
                error={debtErrors.notes?.message}
              >
                <Textarea {...debtRegister("notes")} rows={2} />
              </FormField>
            </div>

            <DialogFooter>
              <Button
                variant="outline"
                type="button"
                onClick={() => setDebtDialog(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                loading={createMutation.isPending || updateMutation.isPending}
                disabled={!isDebtValid}
              >
                {editingDebt ? "Update" : "Add"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
