// Refunds and reimbursements: money paid back on an expense.
//
// A refund is recorded against the expense it pays back. It takes that
// expense's category, so it lowers that category's spending in the month it
// arrives, on whatever account it arrives. Several partial refunds may cover
// one expense, never more than its amount (the server enforces it).
//
// In a transaction form it is not a category of its own: "Refund /
// Reimbursement" (and "Loan payment") are form-only entries at the bottom of
// the category list, which switch the form into that mode.
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { Plus, X } from "lucide-react";
import {
  Autocomplete,
  Label,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  Button,
  Input,
} from "./shadcn";
import { transactionsAPI } from "../services/api";
import { formatCurrency } from "../lib/utils";

/** An expense as /transactions/refundable returns it. */
export interface RefundableExpense {
  id: number;
  transaction_date: string;
  amount: number;
  destinataire: string;
  description?: string;
  type_id: number;
  subtype_id?: number | null;
  type_name?: string;
  subtype_name?: string | null;
  account_name?: string;
  currency: string;
  refunded_amount?: number;
  remaining?: number;
}

const shortDate = (date: string) =>
  format(new Date(`${date.slice(0, 10)}T00:00:00`), "d MMM yyyy");

/** One line describing an expense: recipient, amount, date and account. */
export function expenseLabel(e: {
  destinataire?: string;
  description?: string;
  amount: number;
  currency: string;
  transaction_date: string;
  account_name?: string;
}) {
  return (
    `${e.destinataire || e.description || "Expense"} · ` +
    `${formatCurrency(Math.abs(e.amount), e.currency)} · ${shortDate(e.transaction_date)}` +
    (e.account_name ? ` · ${e.account_name}` : "")
  );
}

/** Form-only category values: they switch the form into a mode. */
export const REFUND_CATEGORY = "refund";
export const LOAN_CATEGORY = "loan";
export const LOAN_RECEIVED_CATEGORY = "loan_received";
export const INVESTMENT_CATEGORY = "investment";
export const GOAL_CATEGORY = "goal";

/**
 * Every special entry of the category list, once. The transaction form and the
 * Categories page both read it: a new mode is added here and shows in both.
 */
export const SPECIAL_ENTRIES = [
  {
    value: REFUND_CATEGORY,
    label: "Refund / Reimbursement",
    description:
      "money paid back on an expense; it takes that expense's category and subcategory.",
  },
  {
    value: LOAN_CATEGORY,
    label: "Loan payment",
    description:
      "a payment on a debt; it is filed under the debt's own subcategory. Offered once a loan exists.",
  },
  {
    value: LOAN_RECEIVED_CATEGORY,
    label: "Loan received",
    description:
      "money lent to you arriving on your account, in one go or in parts; neither income nor spending. Offered once a loan exists.",
  },
  {
    value: INVESTMENT_CATEGORY,
    label: "Investment: buy, sell, dividend, fee",
    description:
      "a buy, sell or dividend on a share or fund of an investment account, or a fee the account charges on its own.",
  },
  {
    value: GOAL_CATEGORY,
    label: "Put aside for a goal",
    description:
      "money set aside for a savings goal; it stays on the account and is not spent. Offered once a goal exists.",
  },
] as const;

/** The entries at the top of the add window's category list, before the
 * categories, so an investment or a refund is seen first (2.68.0). */
export function SpecialCategoryItems({
  loan = false,
  goal = false,
}: {
  loan?: boolean;
  goal?: boolean;
}) {
  return (
    <>
      <SelectGroup>
        <SelectLabel>Special</SelectLabel>
        {SPECIAL_ENTRIES.filter((e) =>
          e.value === GOAL_CATEGORY
            ? goal
            : (e.value !== LOAN_CATEGORY &&
                e.value !== LOAN_RECEIVED_CATEGORY) ||
              loan,
        ).map((e) => (
          <SelectItem key={e.value} value={e.value}>
            {e.label}
          </SelectItem>
        ))}
      </SelectGroup>
      <SelectSeparator />
      <SelectGroup>
        <SelectLabel>Categories</SelectLabel>
      </SelectGroup>
    </>
  );
}

/** "Max €20.00": the most that can still be refunded on an expense. */
export const refundMaxLabel = (remaining: number, currency: string) =>
  `Max ${formatCurrency(remaining, currency)}`;

/**
 * Checks a refund amount against what is left on the expense. Only possible
 * here when the refund arrives in the expense's currency; otherwise the
 * server converts and checks.
 */
export function refundAmountError(
  amount: number,
  remaining: number | undefined,
  currency: string,
  accountCurrency?: string,
): string | null {
  if (!(amount > 0)) return null;
  if (remaining == null || (accountCurrency && accountCurrency !== currency))
    return null;
  return amount > remaining + 0.005
    ? `At most ${formatCurrency(remaining, currency)} is left to refund on this expense`
    : null;
}

/**
 * Choosing the expense being paid back: first who it was paid to, then that
 * recipient's expenses that can still take a refund. A shop refunding a purchase
 * and an insurer reimbursing a doctor are recorded the same way, against the
 * expense. An existing refund being edited only shows what it pays back.
 */
export function RefundExpensePicker({
  value,
  onChange,
  editing = false,
  startWith = "",
}: {
  value: RefundableExpense | null;
  onChange: (expense: RefundableExpense | null) => void;
  editing?: boolean;
  /** Who to look under first, e.g. whoever paid the money back. */
  startWith?: string;
}) {
  const [paidTo, setPaidTo] = useState(value?.destinataire || startWith);

  const { data: recipients = [] } = useQuery({
    queryKey: ["refundable", "recipients"],
    queryFn: async () =>
      (await transactionsAPI.getRefundRecipients()).data.recipients as string[],
    enabled: !editing,
  });

  const { data: expenses = [], isFetching } = useQuery({
    queryKey: ["refundable", "expenses", paidTo],
    queryFn: async () =>
      (await transactionsAPI.getRefundable(paidTo)).data
        .expenses as RefundableExpense[],
    enabled: !editing && !!paidTo && !value,
  });

  if (editing) {
    return value ? (
      <div className="sm:col-span-2 rounded-lg border border-primary/20 bg-primary/5 px-3 py-2 text-sm">
        <span className="text-foreground-muted">Paying back: </span>
        <span className="text-foreground">{expenseLabel(value)}</span>
        <p className="text-xs text-foreground-muted mt-0.5">
          Counted in its category, {value.type_name || "the expense's"}.
        </p>
      </div>
    ) : null;
  }

  const label = "Expense paid to";

  return (
    <div className="sm:col-span-2 space-y-2">
      <Label htmlFor="refund-paid-to">{label}</Label>
      {value ? (
        <div className="flex items-start justify-between gap-2 rounded-lg border border-primary/20 bg-primary/5 px-3 py-2 text-sm">
          <div className="min-w-0">
            <p className="text-foreground truncate">{expenseLabel(value)}</p>
            <p className="text-xs text-foreground-muted">
              Counted in {value.type_name}
              {value.subtype_name ? ` › ${value.subtype_name}` : ""}
              {value.remaining != null &&
                ` · ${formatCurrency(value.remaining, value.currency)} left to refund`}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onChange(null)}
            className="text-foreground-muted hover:text-foreground"
            aria-label="Choose another expense"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      ) : (
        <>
          <Autocomplete
            id="refund-paid-to"
            options={recipients}
            value={paidTo}
            onChange={setPaidTo}
            placeholder="Who you paid: the shop, the doctor…"
            helperText="Only recipients with an expense from the last 12 months that can still be refunded"
          />
          {paidTo && (
            <ul
              className="max-h-56 overflow-y-auto divide-y divide-border rounded-md border border-border"
              aria-label={`Expenses paid to ${paidTo}`}
            >
              {expenses.map((e) => (
                <li key={e.id}>
                  <button
                    type="button"
                    onClick={() => onChange(e)}
                    className="w-full text-left px-3 py-2 text-sm hover:bg-surface-hover"
                  >
                    <span className="text-foreground">{expenseLabel(e)}</span>
                    <span className="block text-xs text-foreground-muted">
                      {e.type_name}
                      {e.subtype_name ? ` › ${e.subtype_name}` : ""}
                      {e.description ? ` · ${e.description}` : ""}
                      {e.refunded_amount
                        ? ` · ${formatCurrency(e.remaining ?? 0, e.currency)} left`
                        : ""}
                    </span>
                  </button>
                </li>
              ))}
              {!isFetching && expenses.length === 0 && (
                <li className="px-3 py-2 text-xs text-foreground-muted">
                  No expense paid to {paidTo} in the last 12 months can still be
                  refunded.
                </li>
              )}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

/** One expense a refund pays back, and how much of the refund goes to it. */
export interface RefundPart {
  expense: RefundableExpense | null;
  amount: string;
}

/** The parts of a refund that pays back several expenses at once (a friend
 * paying three months of a shared subscription): each expense takes a part,
 * and the parts add up to what arrived. Saved as one refund line per expense. */
export function RefundSplit({
  total,
  currency,
  parts,
  onChange,
  startWith = "",
}: {
  total: number;
  currency: string;
  parts: RefundPart[];
  onChange: (parts: RefundPart[]) => void;
  startWith?: string;
}) {
  const set = (index: number, part: Partial<RefundPart>) =>
    onChange(parts.map((p, i) => (i === index ? { ...p, ...part } : p)));
  const sum = parts.reduce((s, p) => s + (parseFloat(p.amount) || 0), 0);
  const left = Math.round((total - sum) * 100) / 100;

  return (
    <div className="sm:col-span-2 space-y-3">
      {parts.map((part, index) => (
        <div
          key={index}
          className="rounded-lg border border-border p-3 space-y-2"
        >
          <div className="flex items-start gap-2">
            <div className="flex-1 min-w-0">
              <RefundExpensePicker
                value={part.expense}
                onChange={(expense) =>
                  set(index, {
                    expense,
                    // A new expense starts with what is left, up to what it can take.
                    amount:
                      expense && !part.amount
                        ? String(
                            Math.max(
                              0,
                              Math.min(left, expense.remaining ?? left),
                            ).toFixed(2),
                          )
                        : part.amount,
                  })
                }
                startWith={startWith}
              />
            </div>
            {parts.length > 1 && (
              <button
                type="button"
                onClick={() => onChange(parts.filter((_, i) => i !== index))}
                className="mt-7 text-foreground-muted hover:text-foreground"
                aria-label="Remove this expense"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
          {parts.length > 1 && (
            <div className="flex items-center gap-2">
              <span className="text-sm text-foreground-muted">Part for it</span>
              <Input
                type="number"
                step="0.01"
                min="0"
                value={part.amount}
                onChange={(e) => set(index, { amount: e.target.value })}
                className="w-32"
                placeholder={
                  part.expense?.remaining != null
                    ? refundMaxLabel(
                        part.expense.remaining,
                        part.expense.currency,
                      )
                    : "0.00"
                }
              />
            </div>
          )}
        </div>
      ))}
      <div className="flex items-center justify-between gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => onChange([...parts, { expense: null, amount: "" }])}
          disabled={parts.some((p) => !p.expense)}
        >
          <Plus className="w-4 h-4 mr-1" />
          It also pays back another expense
        </Button>
        {parts.length > 1 && (
          <span
            className={`text-sm ${Math.abs(left) < 0.005 ? "text-foreground-muted" : "text-error"}`}
          >
            {Math.abs(left) < 0.005
              ? `Split: ${formatCurrency(total, currency)}`
              : `${formatCurrency(Math.abs(left), currency)} ${left > 0 ? "still to split" : "too much"}`}
          </span>
        )}
      </div>
    </div>
  );
}

/** Whether the parts are complete and add up to the total. */
export const refundSplitReady = (parts: RefundPart[], total: number) =>
  parts.length > 0 &&
  parts.every((p) => p.expense) &&
  (parts.length === 1 ||
    (parts.every((p) => parseFloat(p.amount) > 0) &&
      Math.abs(
        parts.reduce((s, p) => s + (parseFloat(p.amount) || 0), 0) - total,
      ) < 0.005));
