import { Controller } from "react-hook-form";
import { Button, Input, Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, FormField } from "../shadcn";
import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { accountsAPI, currenciesAPI } from "../../services/api";
import { useToast } from "../../contexts/ToastContext";
import { useAccounts, useBanks, useCurrencies, useOwners } from "../../hooks/useLists";
import { accountSchema, endingList, type AccountFormData } from "../../lib/validations";
import { formatBalanceInput } from "./shared";

/** The window that adds or edits an account. `editingItem`: undefined while
 * closed, null to add one, else the one to edit. */
export default function AccountDialog({ editingItem, onClose }: { editingItem: any | null | undefined; onClose: () => void }) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const { data: accountsData } = useAccounts();
  const { data: ownersData } = useOwners();
  const { data: currenciesData } = useCurrencies();
  const { data: banksData } = useBanks();

  const { data: accountTypesData } = useQuery({
    queryKey: ["account-types"],
    queryFn: async () => {
      const response = await currenciesAPI.getAccountTypes();
      return response.data.account_types;
    },
    staleTime: 30 * 60 * 1000,
  });
  // An account's currency is fixed once it holds transactions in it.
  const currencyFixed = !!editingItem && editingItem.transaction_count > 0;
  // Account form with validation
  const {
    control: accountControl,
    register: accountRegister,
    handleSubmit: handleAccountSubmit,
    formState: { errors: accountErrors, isValid: isAccountValid },
    reset: resetAccountForm,
    watch: watchAccount,
    setValue: setAccountValue,
    trigger: triggerAccountForm,
  } = useForm<AccountFormData>({
    resolver: zodResolver(accountSchema),
    mode: "onChange",
    defaultValues: {
      name: "",
      bank_id: "",
      owner_id: "",
      account_type: "",
      balance: "",
      currency: "EUR",
      opening_date: "",
      opening_balance: "",
      linked_account_id: "",
      number_ending: "",
      card_endings: "",
    },
  });
  // Each opening starts from the account being edited, or an empty form.
  useEffect(() => {
    if (editingItem === undefined) return;
    if (editingItem === null) {
      resetAccountForm();
      return;
    }
    const account = editingItem;
    resetAccountForm({
        name: account.name || "",
        bank_id: account.bank_id?.toString() || "",
        owner_id: account.owner_id.toString(),
        account_type: account.account_type,
        balance: account.balance.toString(),
        currency: account.currency,
        opening_date: account.opening_date || "",
        opening_balance: account.opening_balance?.toString() || "",
        linked_account_id: account.linked_account_id?.toString() || "",
        number_ending: account.number_ending || "",
        card_endings: (account.card_endings || "").split(",").join(", "),
      });
    setTimeout(() => triggerAccountForm(), 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editingItem]);

  const createAccountMutation = useMutation({
    mutationFn: (data: any) => accountsAPI.create(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["accounts"] });
      queryClient.invalidateQueries({ queryKey: ["accounts-summary"] });
      onClose();
      toast.success("Account created successfully!");
    },
    onError: (error: any) => {
      console.error("Failed to create account:", error);
      const errorMessage =
        error.response?.data?.detail || error.message || "Unknown error";
      toast.error(`Failed to create account: ${errorMessage}`);
    },
  });
  const updateAccountMutation = useMutation({
    mutationFn: ({ id, data }: any) => accountsAPI.update(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["accounts"] });
      queryClient.invalidateQueries({ queryKey: ["accounts-summary"] });
      onClose();
      toast.success("Account updated successfully!");
    },
    onError: (error: any) => {
      console.error("Failed to update account:", error);
      const errorMessage =
        error.response?.data?.detail || error.message || "Unknown error";
      toast.error(`Failed to update account: ${errorMessage}`);
    },
  });

  const onAccountSubmit = (formData: AccountFormData) => {
    const name = formData.name?.trim() || "";
    const data: any = {
      name,
      bank_id: parseInt(formData.bank_id),
      owner_id: parseInt(formData.owner_id),
      account_type: formData.account_type,
      currency: formData.currency,
      number_ending: endingList(formData.number_ending)[0] || "",
      card_endings: endingList(formData.card_endings),
    };
    // The balance is set when the account is created; after that it comes from
    // the opening balance and the transactions (the server ignores it on edit).
    if (!editingItem) data.balance = parseFloat(formData.balance);

    if (formData.opening_date) data.opening_date = formData.opening_date;
    if (formData.opening_balance)
      data.opening_balance = parseFloat(formData.opening_balance);
    if (formData.linked_account_id)
      data.linked_account_id = parseInt(formData.linked_account_id);

    if (editingItem) {
      updateAccountMutation.mutate({ id: editingItem.id, data });
    } else {
      createAccountMutation.mutate(data);
    }
  };

  // Watch account form values
  const accountFormValues = watchAccount();

  // Format balance on blur (when user leaves field)
  const handleBalanceBlur = (field: "balance" | "opening_balance") => {
    const value = accountFormValues[field];
    if (!value) return;
    const isInvestment = accountFormValues.account_type === "investment";
    const formatted = formatBalanceInput(value, isInvestment);
    setAccountValue(field, formatted);
  };

  return (
    <>
      {/* Account Dialog */}
      <Dialog open={editingItem !== undefined} onOpenChange={(open) => !open && onClose()}>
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
              <p className="sm:col-span-2 text-sm text-foreground-muted">
                Optional: the last 4 digits your bank or Google Wallet shows
                (••9786). Phone payments and bank statements with these digits
                then go to this account without guessing.
              </p>
              <FormField
                label="Account number ending"
                error={accountErrors.number_ending?.message}
                helperText="The last 4 digits of the account number"
              >
                <Input
                  {...accountRegister("number_ending")}
                  inputMode="numeric"
                  placeholder="e.g., 6789"
                />
              </FormField>
              <FormField
                label="Card endings"
                error={accountErrors.card_endings?.message}
                helperText="The last 4 digits of each card paying from this account, separated by commas"
              >
                <Input
                  {...accountRegister("card_endings")}
                  inputMode="numeric"
                  placeholder="e.g., 9786, 1234"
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
