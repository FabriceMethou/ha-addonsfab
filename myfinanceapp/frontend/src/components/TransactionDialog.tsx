// The one window for adding or editing a transaction, wherever it is opened
// from: the "Add" button in the top bar, the Transactions page and the
// Reconcile page. Its rules live here once: refunds and reimbursements, loan
// payments booked like the Debts page, transfers, and what is refreshed after
// a save.
import { OCCASIONS, occasionLabel } from "../lib/occasions";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { addDays, format, parseISO } from "date-fns";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import {
  categoriesAPI,
  debtsAPI,
  envelopesAPI,
  transactionsAPI,
} from "../services/api";
import { useToast } from "../contexts/ToastContext";
import {
  transactionSchema,
  type TransactionFormData,
} from "../lib/validations";
import { formatCurrency as formatCurrencyUtil } from "../lib/utils";
import {
  Autocomplete,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  FormField,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  shownPlaceholder,
} from "./shadcn";
import { AccountOptions } from "./AccountOptions";
import { WorkCost } from "./WorkCost";
import {
  GOAL_CATEGORY,
  INVESTMENT_CATEGORY,
  LOAN_CATEGORY,
  LOAN_RECEIVED_CATEGORY,
  REFUND_CATEGORY,
  SpecialCategoryItems,
  refundSplitReady,
  type RefundPart,
  refundAmountError,
  refundMaxLabel,
  type RefundableExpense,
} from "./Refunds";

// A refund has no subcategory of its own: it takes the expense's on saving. The
// form's required field holds this until then.
import InvestmentTradeEntry from "./transactions/InvestmentTradeEntry";
import TransferFields from "./transactions/TransferFields";
import { GoalFields, LoanFields, PaidFromGoalField, RefundFields } from "./transactions/SpecialEntryFields";
import { useAccounts, useOwners } from "../hooks/useLists";

const REFUND_SUBTYPE = "refund";

export interface AddTransactionOptions {
  /** Values to start from, such as a bank line on the Reconcile page. */
  preset?: Partial<TransactionFormData>;
  /** Start as a new line like this one ("Add again"), dated today unless
   * `preset` gives a date ("Add it" on a bill). */
  copyOf?: any;
  /** The account cannot be changed (the account being reconciled). */
  lockAccount?: boolean;
  /** Close after saving, instead of staying open for the next one. */
  closeOnSave?: boolean;
  /** The money arrives on the preset account (an incoming bank line): a
   * transfer then comes from the other account to this one. */
  incoming?: boolean;
  /** Replaces "Enter the details for your new transaction." */
  description?: string;
  /** After a transaction, loan payment or trade has been saved, with what the
   * server answered (its transaction_id or payment_id) when there is one. */
  onSaved?: (saved?: { transaction_id?: number; payment_id?: number }) => void;
  /** Start from this expense: "Record refund" on the Transactions page. */
  refundOf?: RefundableExpense;
  /** The signed amount of the bank line this starts from. The amount field only
   * holds its size, so the category decides the direction on saving. */
  bankAmount?: number;
  /** Start as an investment trade on this holding ("Record its first purchase");
   * optionally with its type, shares, price and date (a phone payment). */
  trade?: {
    account_id: string;
    holding_id: string;
    transaction_type?: "buy" | "sell" | "dividend";
    quantity?: string;
    price?: string;
    transaction_date?: string;
  };
}

interface TransactionDialogApi {
  openAdd: (options?: AddTransactionOptions) => void;
  openEdit: (transaction: any) => void;
}

const TransactionDialogContext = createContext<TransactionDialogApi | null>(
  null,
);

/** Opens the transaction window; available under the app's Layout. */
export function useTransactionDialog() {
  const api = useContext(TransactionDialogContext);
  if (!api)
    throw new Error("useTransactionDialog needs a TransactionDialogProvider");
  return api;
}

interface Session {
  open: boolean;
  /** Changes on every opening, so the form starts again from its values. */
  id: number;
  editing: any | null;
  options: AddTransactionOptions;
}

export function TransactionDialogProvider({
  children,
}: {
  children: ReactNode;
}) {
  const [session, setSession] = useState<Session>({
    open: false,
    id: 0,
    editing: null,
    options: {},
  });
  const openAdd = useCallback(
    (options: AddTransactionOptions = {}) =>
      setSession((s) => ({ open: true, id: s.id + 1, editing: null, options })),
    [],
  );
  const openEdit = useCallback(
    (transaction: any) =>
      setSession((s) => ({
        open: true,
        id: s.id + 1,
        editing: transaction,
        options: {},
      })),
    [],
  );
  const api = useMemo(() => ({ openAdd, openEdit }), [openAdd, openEdit]);
  return (
    <TransactionDialogContext.Provider value={api}>
      {children}
      <TransactionDialog
        session={session}
        onClose={() => setSession((s) => ({ ...s, open: false }))}
      />
    </TransactionDialogContext.Provider>
  );
}

// What the shop filled in by itself, as "type|subtype" and an account id. A
// value that still equals it is replaced when the shop changes; one changed by
// hand no longer matches, and is left alone.
const NOTHING_FILLED = { shop: "", category: "", account: "" };

const emptyForm = (): TransactionFormData => ({
  account_id: "",
  date: format(new Date(), "yyyy-MM-dd"),
  due_date: "",
  amount: "",
  type_id: "",
  subtype_id: "",
  description: "",
  recipient: "",
  transfer_account_id: "",
  transfer_amount: "",
  tags: "",
});

function TransactionDialog({
  session,
  onClose,
}: {
  session: Session;
  onClose: () => void;
}) {
  const { open, editing: editingTransaction, options } = session;
  const toast = useToast();
  const queryClient = useQueryClient();

  const [selectedFormOwner, setSelectedFormOwner] = useState<string>("");
  // What an expense was for (lib/occasions.ts); "" = the usual spending. Kept
  // for the next line, like the date: a holiday is usually several lines.
  const [occasion, setOccasion] = useState("");
  // The add window's "More" (owner, due date, note, tags), 2.53.0.
  const [showMore, setShowMore] = useState(false);
  // For a category that is neither income nor spending: did the money come in?
  const [moneyIn, setMoneyIn] = useState(false);
  // The expense the transaction in the form pays back, when it is a refund.
  const [refundOf, setRefundOf] = useState<RefundableExpense | null>(null);
  // Set when the refund pays back several expenses (one part each).
  const [refundParts, setRefundParts] = useState<RefundPart[] | null>(null);
  // "Paid from a savings goal" on a new expense (2.42.0): the goal's id.
  const [paidFromGoal, setPaidFromGoal] = useState("");
  // A loan payment from the form: monthly (interest + capital) or extra.
  const [loanPaymentType, setLoanPaymentType] = useState<"monthly" | "extra">(
    "monthly",
  );
  const [autoCategorizingDescription, setAutoCategorizingDescription] =
    useState(false);
  // Rules (2.33.0): the rule that filed this line, and "always do this".
  const [ruleApplied, setRuleApplied] = useState<string | null>(null);
  const [alwaysRule, setAlwaysRule] = useState(false);
  const [autoCategorizerConfidence, setAutoCategorizerConfidence] = useState<
    number | null
  >(null);
  const [filled, setFilled] = useState(NOTHING_FILLED);

  const {
    control,
    register,
    handleSubmit: handleFormSubmit,
    formState: { errors, isValid },
    reset: resetForm,
    watch,
    setValue,
    getValues,
    setFocus,
    setError,
    clearErrors,
    trigger,
  } = useForm<TransactionFormData>({
    resolver: zodResolver(transactionSchema),
    mode: "onChange", // Validate on change for immediate feedback
    defaultValues: emptyForm(),
  });
  const formData = watch();
  // Shown when asked, or when one of its fields already holds something (a
  // bank statement line arrives with its description).
  const moreShown =
    showMore ||
    !!editingTransaction ||
    !!(formData.description || formData.tags || formData.due_date || selectedFormOwner);

  // The lists the form offers; shared with the pages through the cache.
  const { data: accountsData } = useAccounts(open);
  const { data: ownersData } = useOwners(open);
  const { data: categoriesData } = useQuery({
    queryKey: ["categories-hierarchy"],
    queryFn: async () => (await categoriesAPI.getHierarchy()).data.categories,
    staleTime: 30 * 60 * 1000,
    enabled: open,
  });
  const { data: tagsData } = useQuery({
    queryKey: ["tags"],
    queryFn: async () => (await transactionsAPI.getAllTags()).data.tags,
    staleTime: 30 * 60 * 1000,
    enabled: open,
  });
  const { data: recipientsData } = useQuery({
    queryKey: ["recipients"],
    queryFn: async () =>
      (await transactionsAPI.getAllRecipients()).data.recipients,
    staleTime: 30 * 60 * 1000,
    enabled: open,
  });
  // Open savings goals: "Put aside for a goal" and "Paid from a savings goal".
  const { data: goalsData } = useQuery({
    queryKey: ["envelopes", false],
    queryFn: async () => (await envelopesAPI.getAll(false)).data.envelopes,
    enabled: open,
  });
  const { data: activeDebtsData } = useQuery({
    queryKey: ["debts", false],
    queryFn: async () => (await debtsAPI.getAll(false)).data.debts,
    staleTime: 5 * 60 * 1000,
    enabled: open,
  });

  // Each opening starts from its own values: the transaction being edited,
  // or an empty form with the opener's preset.
  useEffect(() => {
    if (!session.open) return;
    // A trade's row opens the trade itself, in the Investment trade mode.
    if (session.editing?.origin === "trade")
      resetFormCompletely({ type_id: INVESTMENT_CATEGORY });
    else if (session.editing) loadForEdit(session.editing);
    else if (session.options.copyOf) loadCopy(session.options.copyOf, session.options.preset);
    else {
      resetFormCompletely({
        ...session.options.preset,
        ...(session.options.trade ? { type_id: INVESTMENT_CATEGORY } : {}),
      });
      setRefundOf(session.options.refundOf ?? null);
    }
    setRefundParts(null);
    setMoneyIn(
      session.editing
        ? session.editing.amount > 0
        : (session.options.copyOf?.amount ?? session.options.bankAmount ?? -1) > 0,
    );
    // Only when the window is opened again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.id]);

  // A transaction touches balances, budgets, reports, debts and the
  // dashboard: every query on screen is refetched, the rest marked stale.
  const refreshAfterSave = () => queryClient.invalidateQueries();

  const afterCreate = (saved?: { transaction_id?: number; payment_id?: number }) => {
    options.onSaved?.(saved);
    if (options.closeOnSave) onClose();
    // Stays open for the next one: account, date and tags are kept.
    else resetFormPartial();
  };

  const errorDetail = (error: any) =>
    error.response?.data?.detail || error.message || "Unknown error";

  // One refund line per expense it pays back, saved one after the other.
  const refundMutation = useMutation({
    mutationFn: async (items: { expenseId: number; data: any }[]) => {
      for (const { expenseId, data } of items)
        await transactionsAPI.createRefund(expenseId, data);
    },
    onSuccess: () => {
      toast.success("Refund recorded");
      afterCreate();
    },
    onError: (error: any) =>
      toast.error(`Failed to record the refund: ${errorDetail(error)}`),
    onSettled: refreshAfterSave,
  });

  const createMutation = useMutation({
    mutationFn: async (data: any) => {
      const response = await transactionsAPI.create(data);
      // Paid from a savings goal: the goal goes down by it, linked to the line.
      // (The form sends an expense as a positive amount; the server signs it.)
      if (paidFromGoal) {
        try {
          await envelopesAPI.addTransaction({
            envelope_id: parseInt(paidFromGoal),
            amount: -Math.abs(data.amount),
            account_id: data.account_id,
            date: data.date,
            description: data.destinataire || data.description || "",
            transaction_id: response.data.transaction_id,
            kind: "spent",
          });
        } catch (error: any) {
          toast.error(
            `The line is saved, but not taken from the goal: ${errorDetail(error)}`,
          );
        }
      }
      // "Always file lines from … here": the rule is made once the line is in.
      if (alwaysRule && data.destinataire && data.subtype_id) {
        try {
          await categoriesAPI.saveRule({
            match_text: data.destinataire,
            subtype_id: data.subtype_id,
          });
          toast.success(
            `From now on, lines from "${data.destinataire}" are filed there`,
          );
        } catch (error: any) {
          toast.error(
            `The line is saved, but not the rule: ${errorDetail(error)}`,
          );
        }
      }
      return response;
    },
    onSuccess: (response: any) => {
      toast.success("Transaction created successfully!");
      afterCreate({ transaction_id: response?.data?.transaction_id });
    },
    onError: (error: any) =>
      toast.error(`Failed to create transaction: ${errorDetail(error)}`),
    onSettled: refreshAfterSave,
  });

  // "Loan payment" in the form: booked as the Debts page books it, the
  // interest as an expense and the rest as capital repaid.
  const loanReceivedMutation = useMutation({
    mutationFn: ({
      debtId,
      data,
    }: {
      debtId: number;
      data: Record<string, unknown>;
    }) => debtsAPI.addLoanReceived(debtId, data),
    onSuccess: () => {
      toast.success("Money received from the loan recorded");
      afterCreate();
    },
    onError: (error: any) =>
      toast.error(`Failed to record the money received: ${errorDetail(error)}`),
    onSettled: refreshAfterSave,
  });

  const goalMutation = useMutation({
    mutationFn: (data: Record<string, unknown>) =>
      envelopesAPI.addTransaction(data),
    onSuccess: (response: any) => {
      if (response.data?.warning) toast.warning(response.data.warning);
      else toast.success("Money put aside for the goal");
      afterCreate();
    },
    onError: (error: any) =>
      toast.error(`Could not put it aside: ${errorDetail(error)}`),
    onSettled: refreshAfterSave,
  });

  const loanPaymentMutation = useMutation({
    mutationFn: (data: Record<string, unknown>) => debtsAPI.addPayment(data),
    onSuccess: (response: any) => {
      const { interest, principal } = response.data;
      const currency = sourceAccount?.currency || "EUR";
      toast.success(
        `Loan payment recorded: ${formatCurrencyUtil(interest, currency)} interest, ` +
          `${formatCurrencyUtil(principal, currency)} capital repaid`,
      );
      afterCreate({ payment_id: response.data?.payment_id });
    },
    onError: (error: any) =>
      toast.error(`Failed to record the loan payment: ${errorDetail(error)}`),
    onSettled: refreshAfterSave,
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: number; data: any }) =>
      transactionsAPI.update(id, data),
    onSuccess: () => {
      toast.success("Transaction updated successfully!");
      onClose();
    },
    onError: (error: any) =>
      toast.error(`Failed to update transaction: ${errorDetail(error)}`),
    onSettled: refreshAfterSave,
  });

  const resetFormPartial = () => {
    // Only reset amount, category, description, and recipient fields
    // Keep account, date, and tags for easier multiple transaction entry
    const currentValues = watch();
    resetForm({
      account_id: currentValues.account_id,
      date: currentValues.date,
      due_date: currentValues.due_date,
      amount: "",
      type_id: "",
      subtype_id: "",
      description: "",
      recipient: "",
      transfer_account_id: "",
      transfer_amount: "",
      tags: currentValues.tags,
    });
    setPaidFromGoal("");
    setAutoCategorizerConfidence(null);
    setRuleApplied(null);
    setAlwaysRule(false);
    setRefundOf(null);
    setLoanPaymentType("monthly");
    // The account is kept as if chosen: the next shop does not change it.
    setFilled(NOTHING_FILLED);
    // Ready for the next line, once the fields are drawn again.
    setTimeout(() => setFocus("amount"), 0);
  };

  const resetFormCompletely = (preset: Partial<TransactionFormData> = {}) => {
    resetForm({ ...emptyForm(), ...preset });
    setSelectedFormOwner("");
    setOccasion("");
    setAutoCategorizerConfidence(null);
    setRuleApplied(null);
    setAlwaysRule(false);
    setRefundOf(null);
    setLoanPaymentType("monthly");
    setPaidFromGoal("");
    setFilled(NOTHING_FILLED);
  };

  // Picking the expense being paid back. Whoever it was paid to is the starting
  // point for who pays back; change it for an insurer or an employer.
  const handleRefundOf = (expense: RefundableExpense | null) => {
    setRefundOf(expense);
    clearErrors(["amount", "recipient"]);
    if (expense) setValue("recipient", expense.destinataire || "");
  };

  const loadForEdit = (transaction: any) => {
    setRefundOf(
      transaction.refund_of
        ? {
            ...transaction.refund_of,
            type_id: transaction.type_id,
            type_name: transaction.type_name,
            subtype_name: transaction.subtype_name,
          }
        : null,
    );
    // Pre-select the owner: prefer explicit transaction owner_id, fall back to account's owner
    const effectiveOwnerId =
      transaction.owner_id ?? transaction.effective_owner_id;
    setSelectedFormOwner(effectiveOwnerId?.toString() || "");
    setOccasion(transaction.occasion || "");
    resetForm({
      account_id: transaction.account_id.toString(),
      date: transaction.date || format(new Date(), "yyyy-MM-dd"),
      due_date: transaction.due_date || "",
      amount: Math.abs(transaction.amount).toString(),
      // A refund shows as "Refund / Reimbursement"; it keeps its expense's category.
      type_id: transaction.refund_of
        ? REFUND_CATEGORY
        : transaction.type_id.toString(),
      subtype_id: transaction.refund_of
        ? REFUND_SUBTYPE
        : transaction.subtype_id?.toString() || "",
      description: transaction.description || "",
      recipient: transaction.destinataire || "",
      transfer_account_id: transaction.transfer_account_id?.toString() || "",
      transfer_amount: transaction.transfer_amount?.toString() || "",
      tags: transaction.tags || "",
    });
    setAutoCategorizerConfidence(null);
    // Trigger validation after reset to enable the Update button
    setTimeout(() => trigger(), 0);
  };

  // Not its note, due date or occasion: those were that line's own. Nor what
  // a transfer gave in another currency, which follows the day's rate; its
  // recipient is the other account, and the server names it.
  const loadCopy = (line: any, preset?: Partial<TransactionFormData>) => {
    resetFormCompletely({
      account_id: String(line.account_id),
      amount: Math.abs(line.amount).toString(),
      type_id: String(line.type_id),
      subtype_id: String(line.subtype_id),
      recipient: line.transfer_account_id ? "" : line.destinataire || "",
      transfer_account_id: line.transfer_account_id ? String(line.transfer_account_id) : "",
      tags: line.tags || "",
      ...preset,
    });
    setSelectedFormOwner(line.owner_id ? String(line.owner_id) : "");
  };

  const selectedType = categoriesData?.find(
    (c: any) => c.id === parseInt(formData.type_id || "0"),
  );
  // "Transfer" moves money between two of your accounts. Another category of
  // that kind (Work expenses, Money borrowed) counts as neither income nor
  // spending, has no second account, and says which way the money went.
  const isTransfer =
    selectedType?.category === "transfer" && selectedType?.name === "Transfer";
  const isNeutral =
    selectedType?.category === "transfer" && selectedType?.name !== "Transfer";

  // Subcategories only the app files rows under are not offered: picked by hand
  // they would write a row with no loan payment or trade behind it. The row being
  // edited keeps its own.
  const pickable = (subtype: any) =>
    !subtype.app_owned || String(subtype.id) === formData.subtype_id;
  const pickableCategories = categoriesData?.filter(
    (category: any) =>
      String(category.id) === formData.type_id ||
      !category.subtypes?.length ||
      category.subtypes.some(pickable),
  );
  const pickableSubtypes = selectedType?.subtypes?.filter(pickable);

  // The categories used most in the last 300 lines, as one-tap buttons
  // above the list (new lines only; the list stays for the rest).
  const { data: recentLines } = useQuery({
    queryKey: ["recent-lines-for-categories"],
    queryFn: async () =>
      (await transactionsAPI.getAll({ limit: 300 })).data.transactions || [],
    staleTime: 10 * 60 * 1000,
  });
  const frequentCategories = useMemo(() => {
    if (!recentLines || !pickableCategories) return [];
    const counts = new Map<string, number>();
    for (const line of recentLines as any[]) {
      if (line.origin || line.refund_of || line.category === "transfer")
        continue;
      const id = String(line.type_id);
      counts.set(id, (counts.get(id) || 0) + 1);
    }
    return pickableCategories
      .filter((category: any) => counts.has(String(category.id)))
      .sort(
        (a: any, b: any) =>
          (counts.get(String(b.id)) || 0) - (counts.get(String(a.id)) || 0),
      )
      .slice(0, 6);
  }, [recentLines, pickableCategories]);

  // Form-only categories: a refund or reimbursement, or a loan payment.
  const mode =
    formData.type_id === REFUND_CATEGORY
      ? "refund"
      : formData.type_id === LOAN_CATEGORY
        ? "loan"
        : formData.type_id === LOAN_RECEIVED_CATEGORY
          ? "loan_received"
          : formData.type_id === INVESTMENT_CATEGORY
            ? "investment"
            : formData.type_id === GOAL_CATEGORY
              ? "goal"
              : null;
  // Both loan modes pick a loan the same way.
  const isLoanMode = mode === "loan" || mode === "loan_received";
  // A loan or a savings goal is picked in the subcategory's place.
  const isPickMode = isLoanMode || mode === "goal";
  // The saved sign comes from the category, so a mismatch reverses the bank line.
  const bankLineConflict =
    options.bankAmount !== undefined && !editingTransaction && !mode
      ? options.bankAmount > 0 && selectedType?.category === "expense"
        ? "This bank line is money coming in, but this category is an expense: it would be saved as money going out. For money paid back, use Refund / Reimbursement."
        : options.bankAmount < 0 && selectedType?.category === "income"
          ? "This bank line is money going out, but this category is income: it would be saved as money coming in."
          : null
      : null;
  const activeLoans = (activeDebtsData || []).filter(
    (d: any) => d.is_active === 1 || d.status === "active",
  );
  const loan = isLoanMode
    ? activeLoans.find((d: any) => String(d.id) === formData.subtype_id)
    : undefined;

  const sourceAccount = accountsData?.find(
    (a: any) => a.id === parseInt(formData.account_id || "0"),
  );
  // A monthly investment (2.45.0) follows its account's purchases: nothing is
  // put aside for it or paid from it.
  const activeGoals = (goalsData || []).filter(
    (g: any) => g.is_active && g.kind !== "invest",
  );
  const goal =
    mode === "goal"
      ? activeGoals.find((g: any) => String(g.id) === formData.subtype_id)
      : undefined;
  // The goal's amounts are in its currency: so is the account it is kept on.
  const goalCurrencyError =
    goal && sourceAccount && goal.currency !== sourceAccount.currency
      ? `"${goal.name}" is in ${goal.currency}: choose an account in ${goal.currency}`
      : null;
  // Goals a new expense can be paid from: with money in, in its currency.
  const spendableGoals = activeGoals.filter(
    (g: any) => g.current_amount > 0 && g.currency === sourceAccount?.currency,
  );
  const destinationAccount = accountsData?.find(
    (a: any) => a.id === parseInt(formData.transfer_account_id || "0"),
  );
  const isDifferentCurrency =
    isTransfer &&
    sourceAccount &&
    destinationAccount &&
    sourceAccount.currency !== destinationAccount.currency;
  // An incoming bank line booked as a transfer: the money came from the other account.
  const incomingTransfer =
    isTransfer && !!options.incoming && !editingTransaction;

  // A refund cannot exceed what is left on its expense: said as the
  // placeholder ("Max €20.00") and checked as soon as an amount is typed.
  const refundTooMuch =
    mode === "refund" && refundOf && !editingTransaction && !refundParts
      ? refundAmountError(
          Math.abs(parseFloat(formData.amount || "")),
          refundOf.remaining,
          refundOf.currency,
          sourceAccount?.currency,
        )
      : null;
  const amountField = (
    <FormField
      label={
        mode === "refund"
          ? "Amount received"
          : mode === "loan"
            ? "Payment amount"
            : mode === "loan_received"
              ? "Amount received"
              : mode === "goal"
                ? "Amount to put aside"
                : "Amount"
      }
      required
      error={refundTooMuch || errors.amount?.message}
    >
      <div className="relative">
        <Input
          type="number"
          step="0.01"
          {...register("amount")}
          className={`${refundTooMuch || errors.amount ? "border-error" : ""} ${
            sourceAccount?.currency ? "pr-14" : ""
          } tabular-nums`}
          placeholder={
            refundOf?.remaining != null && !editingTransaction
              ? refundMaxLabel(refundOf.remaining, refundOf.currency)
              : "0.00"
          }
        />
        {/* The account's currency, once the account is chosen */}
        {sourceAccount?.currency && (
          <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-foreground-muted">
            {sourceAccount.currency}
          </span>
        )}
      </div>
      {/* What the expense costs in working time */}
      {!mode && selectedType?.category === "expense" && (
        <WorkCost
          amount={parseFloat(formData.amount || "0")}
          currency={sourceAccount?.currency}
          ownerId={
            selectedFormOwner
              ? parseInt(selectedFormOwner)
              : sourceAccount?.owner_id
          }
          className="block text-xs text-foreground-muted mt-1"
        />
      )}
    </FormField>
  );

  const pickCategory = (value: string) => {
    setValue("type_id", value, { shouldValidate: true });
    // A new category needs its own subcategory: checked now, so "Add" stays
    // off and the field says why.
    setValue("subtype_id", value === REFUND_CATEGORY ? REFUND_SUBTYPE : "", {
      shouldValidate: true,
    });
    setRefundOf(null);
    setRefundParts(null);
  };

  const showQuickCategories =
    !editingTransaction && frequentCategories.length > 0;

  const categoryField = (
    <FormField label="Category" required error={errors.type_id?.message}>
      {showQuickCategories && (
        <div className="mb-2">
          <div
            role="group"
            aria-label="Most used categories"
            className="flex flex-wrap gap-2"
          >
            {frequentCategories.map((category: any) => {
              const on = formData.type_id === String(category.id);
              return (
                <button
                  key={category.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => pickCategory(String(category.id))}
                  className={`h-10 px-4 rounded-lg text-sm transition-colors ${
                    on
                      ? "border-2 border-primary bg-primary/10 text-primary font-semibold"
                      : "border border-border text-foreground hover:bg-surface-hover"
                  }`}
                >
                  {category.name}
                </button>
              );
            })}
          </div>
          <p className="text-xs text-foreground-subtle mt-1.5">
            Your most used. The others are in the list below.
          </p>
        </div>
      )}
      <Controller
        name="type_id"
        control={control}
        render={({ field }) => (
          <Select
            value={field.value}
            // A refund keeps its expense's category: not changed here.
            disabled={
              !!editingTransaction?.refund_of ||
              editingTransaction?.origin === "trade"
            }
            onValueChange={(value) => {
              field.onChange(value);
              // A new category needs its own subcategory: checked
              // now, so "Add" stays off and the field says why.
              setValue(
                "subtype_id",
                value === REFUND_CATEGORY ? REFUND_SUBTYPE : "",
                { shouldValidate: true },
              );
              setRefundOf(null);
              setRefundParts(null);
            }}
          >
            <SelectTrigger className={errors.type_id ? "border-error" : ""}>
              <SelectValue>
                {shownPlaceholder(
                  field.value,
                  showQuickCategories ? "Another category" : "Choose a category",
                )}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {(!editingTransaction ||
                editingTransaction.refund_of ||
                editingTransaction.origin === "trade") && (
                <SpecialCategoryItems
                  loan={!editingTransaction && activeLoans.length > 0}
                  goal={!editingTransaction && activeGoals.length > 0}
                />
              )}
              {pickableCategories?.map((category: any) => (
                <SelectItem key={category.id} value={category.id.toString()}>
                  {category.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      />
    </FormField>
  );

  const handleAutoCategorize = async () => {
    if (mode) return;
    const recipient = formData.recipient?.trim();
    const description = formData.description?.trim();

    // Recipient is required — the new approach looks up history by recipient
    if (!recipient) return;

    setAutoCategorizingDescription(true);
    setAutoCategorizerConfidence(null);
    try {
      const response = await transactionsAPI.autoCategorize(
        recipient,
        description,
      );
      const data = response.data;

      if (data.type_id) {
        setValue("type_id", data.type_id.toString());
        setValue(
          "subtype_id",
          data.subtype_id ? data.subtype_id.toString() : "",
        );
        trigger(["type_id", "subtype_id"]);
        // confidence is the percentage of past transactions that used this pair (0–1)
        setAutoCategorizerConfidence(data.confidence ?? null);
        setRuleApplied(null);
        setFilled((f) => ({
          ...f,
          shop: recipient,
          category: `${data.type_id}|${data.subtype_id ?? ""}`,
        }));
      }
    } catch (error: any) {
      // 404 = no history for this recipient: said, so the button never seems dead
      if (error?.response?.status === 404) {
        toast.info(`Nothing filed for "${recipient}" yet: choose the category`);
      } else {
        toast.error(`Could not suggest a category: ${errorDetail(error)}`);
      }
    } finally {
      setAutoCategorizingDescription(false);
    }
  };

  // The shop fills a new line by itself, typed or from a bank statement (which
  // opens this window with the shop and description filled): the category from
  // a rule, else from what this shop's lines were nearly always filed under;
  // and the account, while none is chosen, from its latest line. It never
  // replaces what was picked by hand.
  const ruleRecipient = formData.recipient?.trim() || "";
  const ruleDescription = formData.description?.trim() || "";
  const categoryIsFilled =
    !!filled.category &&
    filled.category === `${formData.type_id}|${formData.subtype_id || ""}`;
  const accountIsFilled =
    !!filled.account && filled.account === formData.account_id;

  const fillFromShop = (found: any) => {
    const now = getValues();
    const next = { ...filled, shop: ruleRecipient };

    const pickedAccount = !!now.account_id && now.account_id !== filled.account;
    if (!options.lockAccount && !pickedAccount) {
      const last = accountsData?.find((a: any) => a.id === found?.account_id);
      next.account = last ? String(last.id) : "";
      if (next.account !== (now.account_id || ""))
        setValue("account_id", next.account, { shouldValidate: !!last });
    }

    const pickedCategory =
      !!now.type_id &&
      filled.category !== `${now.type_id}|${now.subtype_id || ""}`;
    if (!pickedCategory) {
      const byRule = !!found && found.source !== "history";
      const kind = categoriesData?.find(
        (c: any) => c.id === found?.type_id,
      )?.category;
      // The history fills a category alone only when it is nearly sure, and
      // when the bank line goes the same way as the category.
      const sure =
        found?.source === "history" &&
        found.total_transactions >= 3 &&
        found.confidence >= 0.8 &&
        (kind === "expense" || kind === "income") &&
        !((options.bankAmount ?? 0) > 0 && kind === "expense") &&
        !((options.bankAmount ?? 0) < 0 && kind === "income");
      if (byRule || sure) {
        setValue("type_id", String(found.type_id), { shouldValidate: true });
        setValue("subtype_id", String(found.subtype_id), {
          shouldValidate: true,
        });
        setAutoCategorizerConfidence(byRule ? null : found.confidence);
        setRuleApplied(
          byRule
            ? `${found.rule_text ?? found.match_text}|${found.type_name} › ${found.subtype_name}`
            : null,
        );
        if (byRule) setAlwaysRule(false);
        next.category = `${found.type_id}|${found.subtype_id}`;
      } else if (now.type_id && filled.shop !== ruleRecipient) {
        // Filled for another shop: this one says nothing.
        setValue("type_id", "");
        setValue("subtype_id", "");
        setAutoCategorizerConfidence(null);
        setRuleApplied(null);
        next.category = "";
      }
    }
    setFilled(next);
  };

  const listsLoaded = !!categoriesData && !!accountsData;
  useEffect(() => {
    if (editingTransaction || mode || !listsLoaded) return;
    if (!ruleRecipient && !ruleDescription && !filled.shop) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      const known = recipientsData?.some(
        (name: string) => name.toLowerCase() === ruleRecipient.toLowerCase(),
      );
      let found = null;
      try {
        if (known)
          found = (
            await transactionsAPI.autoCategorize(ruleRecipient, ruleDescription)
          ).data;
        else if (ruleRecipient || ruleDescription)
          found = (await categoriesAPI.matchRule(ruleRecipient, ruleDescription))
            .data.rule;
      } catch (error: any) {
        // 404: nothing filed for this shop yet. Anything else: left as it is.
        if (error?.response?.status !== 404) return;
      }
      if (!cancelled) fillFromShop(found);
    }, 400);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    ruleRecipient,
    ruleDescription,
    editingTransaction,
    mode,
    recipientsData,
    listsLoaded,
  ]);

  const [ruleText, ruleTarget] = (ruleApplied || "|").split("|");
  const filedByRule = !!ruleApplied && categoryIsFilled;
  // "Always file lines from … here": a new line with a shop and a category
  // no rule gave.
  const canMakeRule =
    !editingTransaction &&
    !mode &&
    !filedByRule &&
    ruleRecipient.length >= 2 &&
    !!formData.subtype_id &&
    !isTransfer;

  // A line already there with this amount, on this account and day: typed
  // twice, or added from the phone. Only said, never refused.
  const { data: sameDayLines } = useQuery({
    queryKey: ["transactions", "same-day", formData.account_id, formData.date],
    queryFn: async () =>
      (
        await transactionsAPI.getAll({
          account_id: formData.account_id,
          start_date: formData.date,
          end_date: formData.date,
          limit: 100,
        })
      ).data.transactions as any[],
    enabled:
      open &&
      !editingTransaction &&
      !mode &&
      !!formData.account_id &&
      !!formData.date,
    staleTime: 0,
  });
  const typedAmount = Math.abs(parseFloat(formData.amount || ""));
  const sameLine =
    !editingTransaction &&
    !mode &&
    (selectedType?.category === "expense" || selectedType?.category === "income")
      ? sameDayLines?.find(
          (line) =>
            !line.refund_of &&
            line.amount < 0 === (selectedType.category === "expense") &&
            Math.abs(Math.abs(line.amount) - typedAmount) < 0.005,
        )
      : undefined;

  // A line dated on or before a day its account agreed with the bank (2.81.0):
  // that balance stops agreeing, and the next statement starts after it. Both
  // sides of a transfer count. Only said, never refused. The opening balance
  // is a check too, but of nothing: lines before it do not count.
  const alreadyChecked = editingTransaction
    ? []
    : [sourceAccount, isTransfer ? destinationAccount : undefined].filter(
        (a: any) =>
          a?.last_verified &&
          a.account_type !== "investment" &&
          a.last_verified > (a.opening_date || "") &&
          formData.date >= (a.opening_date || "") &&
          formData.date <= a.last_verified,
      );
  const checkedNote = alreadyChecked.length > 0 && (
    <div
      role="status"
      className="sm:col-span-2 rounded-lg border border-warning bg-warning/10 p-3 text-sm text-foreground space-y-1"
    >
      {alreadyChecked.map((a: any) => (
        <p key={a.id}>
          {a.name}
          {a.bank_name ? ` (${a.bank_name})` : ""} agreed with the bank on{" "}
          {format(parseISO(a.last_verified), "d MMM yyyy")}.
        </p>
      ))}
      <p>
        A line dated on or before that day may already be in the app, perhaps
        under another name. Adding it changes a balance that was right.
      </p>
    </div>
  );

  const onSubmit = (formValues: TransactionFormData) => {
    if (mode === "loan") return submitLoanPayment(formValues);
    if (mode === "loan_received") return submitLoanReceived(formValues);
    if (mode === "goal") return submitGoal(formValues);
    if (mode === "refund") return submitRefund(formValues);
    if (isTransfer && !formValues.transfer_account_id) {
      setError("transfer_account_id", {
        message: incomingTransfer
          ? "Choose the account the money came from"
          : "Choose the account the money goes to",
      });
      return;
    }
    if (isDifferentCurrency && !formValues.transfer_amount) {
      setError("transfer_amount", {
        message: `Enter the amount in ${destinationAccount?.currency}: the accounts are in different currencies`,
      });
      return;
    }
    const data = {
      account_id: parseInt(formValues.account_id),
      date: formValues.date,
      due_date: formValues.due_date || null,
      amount: isNeutral
        ? (moneyIn ? 1 : -1) * Math.abs(parseFloat(formValues.amount))
        : parseFloat(formValues.amount),
      type_id: parseInt(formValues.type_id),
      subtype_id: formValues.subtype_id
        ? parseInt(formValues.subtype_id)
        : null,
      description: formValues.description || null,
      destinataire: formValues.recipient || null,
      transfer_account_id:
        isTransfer && formValues.transfer_account_id
          ? parseInt(formValues.transfer_account_id)
          : null,
      transfer_amount:
        isDifferentCurrency && formValues.transfer_amount
          ? parseFloat(formValues.transfer_amount)
          : null,
      tags: formValues.tags || null,
      owner_id: selectedFormOwner ? parseInt(selectedFormOwner) : null,
      occasion: selectedType?.category === "expense" ? occasion || null : null,
    };

    // Money arriving on this account: the transfer is entered from the account
    // it came from, so the two rows go the right way round. Each amount stays
    // in its own account's currency.
    if (incomingTransfer && !editingTransaction) {
      Object.assign(data, {
        account_id: data.transfer_account_id,
        transfer_account_id: data.account_id,
        amount: data.transfer_amount ?? data.amount,
        transfer_amount: data.transfer_amount === null ? null : data.amount,
      });
    }

    if (editingTransaction) {
      updateMutation.mutate({ id: editingTransaction.id, data });
    } else {
      createMutation.mutate(data);
    }
  };

  const submitRefund = (formValues: TransactionFormData) => {
    if (!refundOf) {
      toast.error("Choose the expense being paid back");
      return;
    }
    const amount = Math.abs(parseFloat(formValues.amount));
    const tooMuch =
      !editingTransaction &&
      !refundParts &&
      refundAmountError(
        amount,
        refundOf.remaining,
        refundOf.currency,
        sourceAccount?.currency,
      );
    if (tooMuch) {
      setError("amount", { message: tooMuch });
      return;
    }
    if (!formValues.recipient?.trim()) {
      setError("recipient", { message: "Who paid you back?" });
      return;
    }
    const data = {
      account_id: parseInt(formValues.account_id),
      date: formValues.date,
      due_date: null,
      amount,
      // The expense's category; the server enforces it anyway.
      type_id: refundOf.type_id,
      subtype_id: refundOf.subtype_id ?? null,
      description: formValues.description || null,
      destinataire: formValues.recipient,
      transfer_account_id: null,
      transfer_amount: null,
      tags: formValues.tags || null,
      owner_id: selectedFormOwner ? parseInt(selectedFormOwner) : null,
    };
    if (editingTransaction) {
      updateMutation.mutate({ id: editingTransaction.id, data });
    } else {
      if (refundParts) {
        if (!refundSplitReady(refundParts, amount)) {
          setError("amount", {
            message:
              "Choose each expense, with parts that add up to the amount",
          });
          return;
        }
        refundMutation.mutate(
          refundParts.map((p) => ({
            expenseId: p.expense!.id,
            data: { ...data, amount: parseFloat(p.amount) },
          })),
        );
      } else refundMutation.mutate([{ expenseId: refundOf.id, data }]);
    }
  };

  const submitGoal = (formValues: TransactionFormData) => {
    if (!goal) {
      setError("subtype_id", { message: "Choose the goal" });
      return;
    }
    if (goalCurrencyError) return;
    goalMutation.mutate({
      envelope_id: goal.id,
      amount: Math.abs(parseFloat(formValues.amount)),
      account_id: parseInt(formValues.account_id),
      date: formValues.date,
      description: formValues.description || "",
    });
  };

  const submitLoanReceived = (formValues: TransactionFormData) => {
    if (!loan) {
      setError("subtype_id", { message: "Choose the loan" });
      return;
    }
    loanReceivedMutation.mutate({
      debtId: loan.id,
      data: {
        account_id: parseInt(formValues.account_id),
        amount: Math.abs(parseFloat(formValues.amount)),
        date: formValues.date,
        description: formValues.description || null,
        destinataire: formValues.recipient?.trim() || null,
      },
    });
  };

  const submitLoanPayment = (formValues: TransactionFormData) => {
    if (!loan) {
      setError("subtype_id", { message: "Choose the loan" });
      return;
    }
    loanPaymentMutation.mutate({
      debt_id: loan.id,
      account_id: parseInt(formValues.account_id),
      amount: Math.abs(parseFloat(formValues.amount)),
      payment_date: formValues.date,
      payment_type: loanPaymentType,
      notes: formValues.description || null,
    });
  };


  // The form's fields, placed below in the order of each kind of line.
  const ownerBlock = (
    <>
          {/* Owner Field (a loan payment follows its account) */}
          {!isPickMode && (
            <FormField label="Owner" className="sm:col-span-1">
              <Select
                value={selectedFormOwner}
                onValueChange={setSelectedFormOwner}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Select owner" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="">
                    {mode === "refund"
                      ? "None (the expense's owner)"
                      : "None (account's owner)"}
                  </SelectItem>
                  {ownersData?.map((owner: any) => (
                    <SelectItem key={owner.id} value={owner.id.toString()}>
                      {owner.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
          )}
    </>
  );
  const accountBlock = (
    <>
          {/* Account Field */}
          <FormField
            label={incomingTransfer ? "To account" : "Account"}
            required
            error={errors.account_id?.message}
            helperText={
              accountIsFilled
                ? `Last used for ${filled.shop}`
                : mode === "goal"
                ? "The account the money is kept on"
                : incomingTransfer
                  ? "The account the money arrived on"
                  : isTransfer
                  ? "The account the money leaves"
                  : selectedType?.category === "income"
                    ? "The account the money arrives on"
                    : selectedType?.category === "expense"
                      ? "The account the money was paid from"
                      : "The account the money left or arrived on"
            }
            className="sm:col-span-1"
          >
            <Controller
              name="account_id"
              control={control}
              render={({ field }) => (
                <Select
                  value={field.value}
                  onValueChange={field.onChange}
                  disabled={options.lockAccount}
                >
                  <SelectTrigger
                    className={errors.account_id ? "border-error" : ""}
                  >
                    <SelectValue>{shownPlaceholder(field.value, "Choose the account")}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <AccountOptions accounts={accountsData} />
                  </SelectContent>
                </Select>
              )}
            />
          </FormField>
    </>
  );
  // Only for spending: still counted, shown apart from the usual (2.67.0).
  const occasionBlock = selectedType?.category === "expense" && (
    <FormField
      label="What was it for?"
      helperText="Holidays and things for friends or family still count as spending, and show apart from your usual spending"
    >
      <Select value={occasion} onValueChange={setOccasion}>
        <SelectTrigger id="transaction-occasion" aria-label="What was it for?">
          <SelectValue>{occasionLabel(occasion) || "Our usual spending"}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="">Our usual spending</SelectItem>
          {OCCASIONS.map((o) => (
            <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
          ))}
        </SelectContent>
      </Select>
    </FormField>
  );
  const moveDate = (days: number) =>
    setValue(
      "date",
      format(addDays(parseISO(formData.date), days), "yyyy-MM-dd"),
      { shouldValidate: true },
    );
  const dateBlock = (
    <>
          {/* Date Field */}
          <FormField label="Date" required error={errors.date?.message}>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="shrink-0"
                aria-label="One day earlier"
                title="One day earlier"
                disabled={!formData.date}
                onClick={() => moveDate(-1)}
              >
                <ChevronLeft className="w-4 h-4" />
              </Button>
              <Input
                type="date"
                {...register("date")}
                className={errors.date ? "border-error" : ""}
              />
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="shrink-0"
                aria-label="One day later"
                title="One day later"
                disabled={!formData.date}
                onClick={() => moveDate(1)}
              >
                <ChevronRight className="w-4 h-4" />
              </Button>
            </div>
          </FormField>
    </>
  );
  const dueBlock = (
    <>
          {/* Due Date Field */}
          {!mode && (
            <FormField label="Due date">
              <Input type="date" {...register("due_date")} />
            </FormField>
          )}
    </>
  );
  const form = { control, clearErrors, setValue, lockAccount: options.lockAccount };
  const modesBlock = (
    <>
      {mode === "refund" && (
        <RefundFields
          refundOf={refundOf}
          onRefundOf={handleRefundOf}
          parts={refundParts}
          onParts={(parts) => {
            setRefundParts(parts);
            setRefundOf(parts[0]?.expense ?? null);
          }}
          editing={!!editingTransaction}
          amountField={amountField}
          total={Math.abs(parseFloat(formData.amount || "0"))}
          currency={sourceAccount?.currency || refundOf?.currency || "EUR"}
        />
      )}
      {isLoanMode && (
        <LoanFields
          form={form}
          mode={mode}
          loans={activeLoans}
          loan={loan}
          missing={!!errors.subtype_id}
          amountField={amountField}
          paymentType={loanPaymentType}
          onPaymentType={setLoanPaymentType}
        />
      )}
      {mode === "goal" && (
        <GoalFields
          form={form}
          goals={activeGoals}
          goal={goal}
          missing={!!errors.subtype_id}
          amountField={amountField}
          currencyError={goalCurrencyError}
          amountTyped={!!formData.amount}
        />
      )}
      {!mode &&
        !editingTransaction &&
        selectedType?.category === "expense" &&
        spendableGoals.length > 0 && (
          <PaidFromGoalField goals={spendableGoals} value={paidFromGoal} onChange={setPaidFromGoal} />
        )}
    </>
  );
  const afterCategoryBlock = (
    <>
          {/* Subcategory Field (required: every transaction has one) */}
          {formData.type_id && !mode && (
            <FormField
              label="Subcategory"
              required
              error={
                selectedType && !selectedType.subtypes?.length
                  ? "This category has no subcategory yet: add one on the Categories page"
                  : errors.subtype_id?.message
              }
            >
              <Controller
                name="subtype_id"
                control={control}
                render={({ field }) => (
                  <Select
                    value={field.value || ""}
                    onValueChange={field.onChange}
                  >
                    <SelectTrigger
                      className={errors.subtype_id ? "border-error" : ""}
                    >
                      <SelectValue>{shownPlaceholder(field.value, "Choose a subcategory")}</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {pickableSubtypes?.map((subtype: any) => (
                        <SelectItem
                          key={subtype.id}
                          value={subtype.id.toString()}
                        >
                          {subtype.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
            </FormField>
          )}

          {/* These categories look like the place for a trade: they are not. */}
          {!mode && ["Investment Income", "Investments"].includes(selectedType?.name) && (
            <p className="sm:col-span-2 text-xs text-foreground-muted">
              A purchase, a sale, a dividend or an account fee is recorded with{" "}
              <button
                type="button"
                className="text-primary hover:underline"
                onClick={() => pickCategory(INVESTMENT_CATEGORY)}
              >
                Investment: buy, sell, dividend, fee
              </button>
              , which updates the shares held too.
            </p>
          )}

          {/* Filed by a rule */}
          {filedByRule && (
            <p className="sm:col-span-2 text-xs text-success">
              Filed by your rule: lines with "{ruleText}" go to {ruleTarget}
              . You can still change it.
            </p>
          )}
          {/* Auto-categorizer confidence feedback */}
          {autoCategorizerConfidence !== null && categoryIsFilled && (
            <p
          className={`sm:col-span-2 text-xs ${
            autoCategorizerConfidence < 0.4 ? "text-warning" : "text-foreground-muted"
          }`}
        >
          Suggested from history: this shop's lines were filed there{" "}
          {Math.round(autoCategorizerConfidence * 100)}% of the time
          {autoCategorizerConfidence < 0.4 && ", so check it"}
        </p>
          )}
          {canMakeRule && (
            <label className="sm:col-span-2 flex items-start gap-2 text-sm text-foreground cursor-pointer">
              <input
                type="checkbox"
                className="h-4 w-4 mt-0.5 accent-primary"
                checked={alwaysRule}
                onChange={(e) => setAlwaysRule(e.target.checked)}
              />
              <span>
                Always file lines from "{ruleRecipient}" under this category
                <span className="block text-xs text-foreground-muted">
                  Next time, typed or imported from a bank statement, they
                  are filed by themselves. Your rules are on the Categories
                  page.
                </span>
              </span>
            </label>
          )}

          {/* Neither income nor spending: which way the money went */}
          {isNeutral && (
            <FormField
              label="Direction"
              helperText="This category counts as neither income nor spending"
              className="sm:col-span-2"
            >
              <Select
                value={moneyIn ? "in" : "out"}
                onValueChange={(value) => setMoneyIn(value === "in")}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="out">
                    Money out of the account
                  </SelectItem>
                  <SelectItem value="in">Money into the account</SelectItem>
                </SelectContent>
              </Select>
            </FormField>
          )}

          {isTransfer && (
            <TransferFields
              control={control}
              register={register}
              clearErrors={clearErrors}
              accountError={errors.transfer_account_id?.message}
              amountError={errors.transfer_amount?.message}
              incoming={incomingTransfer}
              accounts={accountsData}
              fromAccountId={formData.account_id}
              amount={formData.amount}
              sourceCurrency={sourceAccount?.currency}
              otherCurrency={isDifferentCurrency ? destinationAccount?.currency : undefined}
            />
          )}
    </>
  );
  const recipientBlock = (
    <>
          {/* Recipient Field (non-transfer). On a refund, whoever paid it
              back; on money received from a loan, whoever lent it. */}
          {!isTransfer &&
            (!mode ||
              (mode === "refund" && (refundOf || editingTransaction)) ||
              (mode === "loan_received" && loan)) && (
              <div className="sm:col-span-2 space-y-1.5">
                <Label htmlFor="transaction-recipient">
                  {mode === "loan_received"
                    ? "Lent by"
                    : mode
                      ? "Paid back by"
                      : "Recipient"}
                </Label>
                <div className="flex flex-col sm:flex-row gap-2">
                      <div className="flex-1 min-w-0">
                        <Controller
                          name="recipient"
                      control={control}
                      render={({ field }) => (
                        <Autocomplete
                          id="transaction-recipient"
                          options={recipientsData || []}
                          value={field.value || ""}
                          onChange={field.onChange}
                          placeholder={
                            mode === "loan_received"
                              ? loan?.creditor
                              : mode
                                ? "The shop, insurer or employer who paid you back"
                                : "Shop, person or employer"
                          }
                          freeSolo
                          helperText={
                            mode === "loan_received"
                              ? `The bank or person who lent you the money. Left empty, it is "${loan?.creditor}".`
                              : "The latest ones come first. Pick one, or type a new one"
                          }
                        />
                      )}
                    />
                    {errors.recipient && (
                      <p className="text-xs text-error mt-1">
                        {errors.recipient.message}
                      </p>
                    )}
                  </div>
                  {!mode && (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={handleAutoCategorize}
                      disabled={
                        !formData.recipient?.trim() ||
                        autoCategorizingDescription
                      }
                      className="shrink-0 self-start"
                        >
                          {autoCategorizingDescription
                            ? "Looking…"
                            : "Suggest category"}
                    </Button>
                  )}
                </div>
              </div>
            )}
    </>
  );
  const descriptionBlock = (
    <>
          {/* Description Field */}
          <FormField
            label="Note"
            htmlFor="transaction-description"
            className="sm:col-span-2"
          >
            <Input
              id="transaction-description"
              {...register("description")}
              placeholder="Anything to remember about it"
            />
          </FormField>
    </>
  );
  const tagsBlock = (
    <>
          {/* Tags Field (a loan payment is tagged as the Debts page does) */}
          {!isPickMode && (
            <div className="sm:col-span-2 space-y-1.5">
              <Label htmlFor="transaction-tags">Tags</Label>
              <Controller
                name="tags"
                control={control}
                render={({ field }) => (
                  <Autocomplete
                    id="transaction-tags"
                    options={tagsData || []}
                    value={field.value || ""}
                    onChange={field.onChange}
                    placeholder="Tags, separated by commas"
                    freeSolo
                    helperText="For example: gift, work"
                  />
                )}
              />
            </div>
          )}
    </>
  );

  return (
    <Dialog open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
      <DialogContent size="2xl" className="max-h-[90vh] overflow-y-auto scroll-pb-24">
        <DialogHeader>
          <DialogTitle>
            {editingTransaction ? "Edit transaction" : "Add transaction"}
          </DialogTitle>
          {!editingTransaction && options.description && (
            <DialogDescription>{options.description}</DialogDescription>
          )}
        </DialogHeader>
        {mode === "investment" ? (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4">
              {categoryField}
            </div>
            <InvestmentTradeEntry
              onClose={onClose}
              tradeId={editingTransaction?.trade_id}
              preset={options.trade}
              closeOnSave={options.closeOnSave}
              onSaved={options.onSaved}
            />
          </>
        ) : (
          <form onSubmit={handleFormSubmit(onSubmit)}>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 py-4">
              {bankLineConflict && (
                <p
                  role="alert"
                  className="sm:col-span-2 rounded-lg border border-warning bg-warning/10 p-3 text-sm text-foreground"
                >
                  {bankLineConflict}
                </p>
              )}
              {!mode ? (
                <>
                  {/* An ordinary line (2.53.0): what it cost, where, what
                      for; a rule on the shop fills the category below it. */}
                  <div className="sm:col-span-2">{amountField}</div>
                  {sameLine && (
                    <p
                      role="status"
                      className="sm:col-span-2 rounded-lg border border-warning bg-warning/10 p-3 text-sm text-foreground"
                    >
                      Maybe already added:{" "}
                      {formatCurrencyUtil(
                        Math.abs(sameLine.amount),
                        sameLine.account_currency || "EUR",
                      )}{" "}
                      {sameLine.destinataire ? `for ${sameLine.destinataire} ` : ""}
                      is there on the same day and account. Add this one only if it
                      is another payment.
                    </p>
                  )}
                  {recipientBlock}
                  <div className="sm:col-span-2">{categoryField}</div>
                  {modesBlock}
                  {afterCategoryBlock}
                  {accountBlock}
                  {dateBlock}
                  {checkedNote}
                  {occasionBlock}
                  {moreShown ? (
                    <>
                      {ownerBlock}
                      {dueBlock}
                      {descriptionBlock}
                      {tagsBlock}
                    </>
                  ) : (
                    <div className="sm:col-span-2">
                      <Button
                        type="button"
                        variant="ghost"
                        onClick={() => setShowMore(true)}
                        aria-expanded={false}
                      >
                        <ChevronDown className="w-4 h-4 mr-2" />
                        More: owner, due date, note, tags
                      </Button>
                    </div>
                  )}
                </>
              ) : (
                <>
                  {/* Refund, loan, goal, trade: their own order, as before */}
                  {ownerBlock}
                  {accountBlock}
                  {dateBlock}
                  {checkedNote}
                  {dueBlock}
                  {categoryField}
                  {modesBlock}
                  {afterCategoryBlock}
                  {recipientBlock}
                  {descriptionBlock}
                  {tagsBlock}
                </>
              )}
            </div>
            <DialogFooter sticky>
              <Button type="button" variant="outline" onClick={onClose}>
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={!isValid || !!refundTooMuch || !!goalCurrencyError}
                loading={
                  createMutation.isPending ||
                  updateMutation.isPending ||
                  refundMutation.isPending ||
                  loanPaymentMutation.isPending ||
                  loanReceivedMutation.isPending ||
                  goalMutation.isPending
                }
              >
                {editingTransaction
                  ? updateMutation.isPending
                    ? "Saving…"
                    : "Save changes"
                  : createMutation.isPending
                    ? "Adding…"
                    : mode === "goal"
                      ? "Put aside"
                      : "Add transaction"}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
