// A transfer's other side: the account it goes to (or came from, for an
// incoming bank line), and what arrived there when its currency differs.
import { Controller, type Control, type UseFormClearErrors, type UseFormRegister } from "react-hook-form";
import type { TransactionFormData } from "../../lib/validations";
import {
  FormField,
  Input,
  Select,
  SelectContent,
  SelectTrigger,
  SelectValue,
  shownPlaceholder,
} from "../shadcn";
import { AccountOptions } from "../AccountOptions";

export default function TransferFields({
  control,
  register,
  clearErrors,
  accountError,
  amountError,
  incoming,
  accounts,
  fromAccountId,
  amount,
  sourceCurrency,
  otherCurrency,
}: {
  control: Control<TransactionFormData>;
  register: UseFormRegister<TransactionFormData>;
  clearErrors: UseFormClearErrors<TransactionFormData>;
  accountError?: string;
  amountError?: string;
  incoming: boolean;
  accounts: any[] | undefined;
  fromAccountId: string;
  amount: string;
  sourceCurrency?: string;
  /** Set when the other account's currency is not this one's. */
  otherCurrency?: string;
}) {
  return (
    <>
      <FormField
        label={incoming ? "From account" : "To account"}
        required
        error={accountError}
        helperText={
          incoming
            ? "The money arrived on this account; it came from there"
            : "The account the money goes to"
        }
        className="sm:col-span-2"
      >
        <Controller
          name="transfer_account_id"
          control={control}
          render={({ field }) => (
            <Select
              value={field.value || ""}
              onValueChange={(value) => {
                field.onChange(value);
                clearErrors("transfer_account_id");
              }}
            >
              <SelectTrigger>
                <SelectValue>
                  {shownPlaceholder(
                    field.value,
                    incoming ? "Choose the account it came from" : "Choose the account",
                  )}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <AccountOptions accounts={accounts} exclude={fromAccountId} />
              </SelectContent>
            </Select>
          )}
        />
      </FormField>

      {otherCurrency && (
        <FormField
          label={incoming ? `Amount sent, in ${otherCurrency}` : `Amount in ${otherCurrency}`}
          className="sm:col-span-2"
          required
          error={amountError}
          helperText={
            incoming
              ? `Received: ${amount} ${sourceCurrency || ""}`
              : `Source: ${amount} ${sourceCurrency || ""} → Destination: ${otherCurrency}`
          }
        >
          <Input
            type="number"
            step="0.01"
            {...register("transfer_amount")}
            placeholder={`Amount in ${otherCurrency}`}
          />
        </FormField>
      )}
    </>
  );
}
