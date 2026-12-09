import { Controller } from "react-hook-form";
import { Button, Input, Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, FormField } from "../shadcn";

/** Moved out of the page unchanged; every prop is the page's own. */
export default function AccountDialog(props: any) {
  const { accountControl, accountDialog, accountErrors, accountFormValues, accountRegister, accountTypesData, accountsData, banksData, createAccountMutation, currenciesData, currencyFixed, editingItem, handleAccountSubmit, handleBalanceBlur, isAccountValid, onAccountSubmit, ownersData, setAccountDialog, updateAccountMutation } = props;
  return (
    <>
      {/* Account Dialog */}
      <Dialog open={accountDialog} onOpenChange={setAccountDialog}>
        <DialogContent size="lg">
          <DialogHeader>
            <DialogTitle>
              {editingItem ? "Edit account" : "Add account"}
            </DialogTitle>
            <DialogDescription>
              {editingItem
                ? "Update the account details below."
                : "Enter the details for your new account."}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleAccountSubmit(onAccountSubmit)}>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 py-4">
              <FormField label="Account name" className="sm:col-span-2">
                <Input
                  {...accountRegister("name")}
                  placeholder="e.g., Main Checking"
                />
              </FormField>
              <FormField
                label="Bank"
                error={accountErrors.bank_id?.message}
                required
                className="sm:col-span-2"
              >
                <Controller
                  name="bank_id"
                  control={accountControl}
                  render={({ field }) => (
                    <Select value={field.value} onValueChange={field.onChange}>
                      <SelectTrigger>
                        <SelectValue placeholder="Select bank" />
                      </SelectTrigger>
                      <SelectContent>
                        {banksData?.map((bank: any) => (
                          <SelectItem key={bank.id} value={bank.id.toString()}>
                            {bank.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
              </FormField>
              <FormField
                label="Owner"
                error={accountErrors.owner_id?.message}
                required
                className="sm:col-span-2"
              >
                <Controller
                  name="owner_id"
                  control={accountControl}
                  render={({ field }) => (
                    <Select value={field.value} onValueChange={field.onChange}>
                      <SelectTrigger>
                        <SelectValue placeholder="Select owner" />
                      </SelectTrigger>
                      <SelectContent>
                        {ownersData?.map((owner: any) => (
                          <SelectItem
                            key={owner.id}
                            value={owner.id.toString()}
                          >
                            {owner.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
              </FormField>
              <FormField
                label="Account type"
                error={accountErrors.account_type?.message}
                required
              >
                <Controller
                  name="account_type"
                  control={accountControl}
                  render={({ field }) => (
                    <Select value={field.value} onValueChange={field.onChange}>
                      <SelectTrigger>
                        <SelectValue placeholder="Select type" />
                      </SelectTrigger>
                      <SelectContent>
                        {accountTypesData?.map((type: string) => (
                          <SelectItem key={type} value={type}>
                            {type.charAt(0).toUpperCase() + type.slice(1)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
              </FormField>
              <FormField
                label="Currency"
                error={accountErrors.currency?.message}
                required
                helperText={
                  currencyFixed
                    ? "Fixed: the account already has transactions in it"
                    : undefined
                }
              >
                <Controller
                  name="currency"
                  control={accountControl}
                  render={({ field }) => (
                    <Select
                      value={field.value}
                      onValueChange={field.onChange}
                      disabled={currencyFixed}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder="Select currency" />
                      </SelectTrigger>
                      <SelectContent>
                        {currenciesData?.map((currency: any) => (
                          <SelectItem key={currency.code} value={currency.code}>
                            {currency.code} - {currency.name} ({currency.symbol}
                            )
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
              </FormField>
              <FormField
                label="Current balance"
                error={accountErrors.balance?.message}
                required
                helperText={
                  editingItem
                    ? "Comes from the opening balance and the transactions"
                    : accountFormValues.account_type !== "investment"
                      ? "Limited to 2 decimal places"
                      : undefined
                }
              >
                <Input
                  type="number"
                  step={
                    accountFormValues.account_type === "investment"
                      ? "any"
                      : "0.01"
                  }
                  // Read-only rather than disabled: the form still needs its value.
                  readOnly={!!editingItem}
                  className={
                    editingItem ? "opacity-60 cursor-not-allowed" : undefined
                  }
                  {...accountRegister("balance")}
                  onBlur={() => handleBalanceBlur("balance")}
                />
              </FormField>
              <FormField
                label="Opening balance"
                error={accountErrors.opening_balance?.message}
                helperText={
                  editingItem
                    ? "Changing it, or the opening date, recalculates the balance"
                    : undefined
                }
              >
                <Input
                  type="number"
                  step={
                    accountFormValues.account_type === "investment"
                      ? "any"
                      : "0.01"
                  }
                  {...accountRegister("opening_balance")}
                  onBlur={() => handleBalanceBlur("opening_balance")}
                  placeholder="Initial balance"
                />
              </FormField>
              <FormField label="Opening date">
                <Input type="date" {...accountRegister("opening_date")} />
              </FormField>
              <FormField label="Linked Account (for investments)">
                <Controller
                  name="linked_account_id"
                  control={accountControl}
                  render={({ field }) => (
                    <Select
                      value={field.value || ""}
                      onValueChange={field.onChange}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder="None" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="">None</SelectItem>
                        {accountsData
                          ?.filter(
                            (a: any) =>
                              a.account_type !== "investment" &&
                              a.id !== editingItem?.id,
                          )
                          .map((account: any) => (
                            <SelectItem
                              key={account.id}
                              value={account.id.toString()}
                            >
                              {account.name ||
                                `${account.bank_name} - ${account.account_type}`}{" "}
                              ({account.currency})
                            </SelectItem>
                          ))}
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
                onClick={() => setAccountDialog(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                loading={
                  createAccountMutation.isPending ||
                  updateAccountMutation.isPending
                }
                disabled={!isAccountValid}
              >
                {editingItem ? "Update" : "Create"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
