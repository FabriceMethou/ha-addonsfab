// The fields of the add window's special entries (refund, loan payment or
// money received, savings goal), and "Paid from a savings goal" on an expense.
// The window keeps their state and saves them; these only show and pick.
import type { ReactNode } from "react";
import {
  Controller,
  type Control,
  type UseFormClearErrors,
  type UseFormSetValue,
} from "react-hook-form";
import type { TransactionFormData } from "../../lib/validations";
import { formatCurrency } from "../../lib/utils";
import {
  Button,
  FormField,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../shadcn";
import {
  RefundExpensePicker,
  RefundSplit,
  type RefundPart,
  type RefundableExpense,
} from "../Refunds";

type FormHandles = {
  control: Control<TransactionFormData>;
  clearErrors: UseFormClearErrors<TransactionFormData>;
  setValue: UseFormSetValue<TransactionFormData>;
  /** The opener fixed the account: picking a loan or goal does not change it. */
  lockAccount?: boolean;
};

/** Refund or reimbursement: the expense it pays back (or several), then how much. */
export function RefundFields({
  refundOf,
  onRefundOf,
  parts,
  onParts,
  editing,
  amountField,
  total,
  currency,
}: {
  refundOf: RefundableExpense | null;
  onRefundOf: (expense: RefundableExpense | null) => void;
  parts: RefundPart[] | null;
  onParts: (parts: RefundPart[]) => void;
  editing: boolean;
  amountField: ReactNode;
  total: number;
  currency: string;
}) {
  return (
    <>
      {!parts && <RefundExpensePicker value={refundOf} onChange={onRefundOf} editing={editing} />}
      {(refundOf || editing) && amountField}
      {parts && <RefundSplit total={total} currency={currency} parts={parts} onChange={onParts} />}
      {refundOf && !parts && !editing && (
        <div className="sm:col-span-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() =>
              onParts([
                { expense: refundOf, amount: "" },
                { expense: null, amount: "" },
              ])
            }
          >
            It also pays back another expense
          </Button>
        </div>
      )}
    </>
  );
}

/** Loan payment or money received from a loan: which loan, then how much. */
export function LoanFields({
  form,
  mode,
  loans,
  loan,
  missing,
  amountField,
  paymentType,
  onPaymentType,
}: {
  form: FormHandles;
  mode: "loan" | "loan_received";
  loans: any[];
  loan: any;
  missing: boolean;
  amountField: ReactNode;
  paymentType: "monthly" | "extra";
  onPaymentType: (type: "monthly" | "extra") => void;
}) {
  return (
    <>
      <FormField label="Loan" required error={missing ? "Choose the loan" : undefined}>
        <Controller
          name="subtype_id"
          control={form.control}
          render={({ field }) => (
            <Select
              value={field.value || ""}
              onValueChange={(value) => {
                field.onChange(value);
                form.clearErrors("subtype_id");
                // Paid from the loan's account unless changed.
                const picked = loans.find((d: any) => String(d.id) === value);
                if (picked?.linked_account_id && !form.lockAccount)
                  form.setValue("account_id", String(picked.linked_account_id), {
                    shouldValidate: true,
                  });
              }}
            >
              <SelectTrigger>
                <SelectValue placeholder="Choose the loan" />
              </SelectTrigger>
              <SelectContent>
                {loans.map((debt: any) => (
                  <SelectItem key={debt.id} value={String(debt.id)}>
                    {debt.creditor} — {formatCurrency(debt.current_balance, debt.currency)}{" "}
                    remaining
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        />
      </FormField>
      {loan && amountField}
      {loan && mode === "loan_received" && (
        <p className="sm:col-span-2 text-xs text-foreground-muted">
          Money lent to you, arriving on this account: neither income nor
          spending. A loan paid out in parts takes one line per part. What you
          owe does not change.
        </p>
      )}
      {loan && mode === "loan" && (
        <>
          <FormField label="Payment type">
            <Select
              value={paymentType}
              onValueChange={(value) => onPaymentType(value as "monthly" | "extra")}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="monthly">Monthly payment</SelectItem>
                <SelectItem value="extra">Extra payment</SelectItem>
              </SelectContent>
            </Select>
          </FormField>
          <p className="sm:col-span-2 text-xs text-foreground-muted">
            {paymentType === "monthly"
              ? "Booked as on the Debts page: this month's interest as an expense (Debt Interest), the rest as capital repaid (Debt Principal)."
              : "An extra payment is all capital repaid (Debt Principal): it lowers the loan and is not an expense."}
          </p>
        </>
      )}
    </>
  );
}

/** Put aside for a goal (2.42.0): which goal, then how much. */
export function GoalFields({
  form,
  goals,
  goal,
  missing,
  amountField,
  currencyError,
  amountTyped,
}: {
  form: FormHandles;
  goals: any[];
  goal: any;
  missing: boolean;
  amountField: ReactNode;
  currencyError: string | null;
  amountTyped: boolean;
}) {
  return (
    <>
      <FormField label="Savings goal" required error={missing ? "Choose the goal" : undefined}>
        <Controller
          name="subtype_id"
          control={form.control}
          render={({ field }) => (
            <Select
              value={field.value || ""}
              onValueChange={(value) => {
                field.onChange(value);
                form.clearErrors("subtype_id");
                // Kept on the goal's account unless changed.
                const picked = goals.find((g: any) => String(g.id) === value);
                if (picked?.account_id && !form.lockAccount)
                  form.setValue("account_id", String(picked.account_id), {
                    shouldValidate: true,
                  });
                if (picked?.plan?.this_month_left > 0 && !amountTyped)
                  form.setValue("amount", String(picked.plan.this_month_left), {
                    shouldValidate: true,
                  });
              }}
            >
              <SelectTrigger>
                <SelectValue placeholder="Choose the goal" />
              </SelectTrigger>
              <SelectContent>
                {goals.map((g: any) => (
                  <SelectItem key={g.id} value={String(g.id)}>
                    {g.name} — {formatCurrency(g.current_amount, g.currency)} of{" "}
                    {formatCurrency(g.target_amount, g.currency)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        />
      </FormField>
      {goal && amountField}
      {goal && (
        <p
          className={`sm:col-span-2 text-xs ${currencyError ? "text-error" : "text-foreground-muted"}`}
        >
          {currencyError ||
            "The money stays on this account: the goal notes that this much of it is for the goal. Nothing is spent."}
        </p>
      )}
    </>
  );
}

/** Paid from a savings goal (2.42.0): a new expense lowers it. */
export function PaidFromGoalField({
  goals,
  value,
  onChange,
}: {
  goals: any[];
  value: string;
  onChange: (goalId: string) => void;
}) {
  return (
    <FormField
      label="Paid from a savings goal (optional)"
      helperText="For a purchase you saved for: the goal goes down by its amount"
      className="sm:col-span-2"
    >
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger>
          <SelectValue placeholder="No, an ordinary expense" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="">No, an ordinary expense</SelectItem>
          {goals.map((g: any) => (
            <SelectItem key={g.id} value={String(g.id)}>
              {g.name} — {formatCurrency(g.current_amount, g.currency)} saved
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </FormField>
  );
}
