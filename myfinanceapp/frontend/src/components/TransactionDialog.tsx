// The one window for adding or editing a transaction, wherever it is opened
// from: the "Add" button in the top bar, the Transactions page and the
// Reconcile page. Its rules live here once: refunds and reimbursements, loan
// payments booked like the Debts page, transfers, and what is refreshed after
// a save.
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { format } from "date-fns";
import { Sparkles } from "lucide-react";
import {
  accountsAPI,
  categoriesAPI,
  debtsAPI,
  envelopesAPI,
  transactionsAPI,
} from "../services/api";
import { useToast } from "../contexts/ToastContext";
import { useAppearance } from "../contexts/AppearanceContext";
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
} from "./shadcn";
import { AccountOptions } from "./AccountOptions";
import { WorkCost } from "./WorkCost";
import { useInvestments } from "./investments/useInvestments";
import { TradeFields } from "./investments/TradeDialog";
import {
  GOAL_CATEGORY,
  INVESTMENT_CATEGORY,
  LOAN_CATEGORY,
  LOAN_RECEIVED_CATEGORY,
  REFUND_CATEGORY,
  RefundExpensePicker,
  RefundSplit,
  SpecialCategoryItems,
  refundSplitReady,
  type RefundPart,
  refundAmountError,
  refundMaxLabel,
  type RefundableExpense,
} from "./Refunds";

// A refund has no subcategory of its own: it takes the expense's on saving. The
// form's required field holds this until then.
const REFUND_SUBTYPE = "refund";

export interface AddTransactionOptions {
  /** Values to start from, such as a bank line on the Reconcile page. */
  preset?: Partial<TransactionFormData>;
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

  const {
    control,
    register,
    handleSubmit: handleFormSubmit,
    formState: { errors, isValid },
    reset: resetForm,
    watch,
    setValue,
    setError,
    clearErrors,
    trigger,
  } = useForm<TransactionFormData>({
    resolver: zodResolver(transactionSchema),
    mode: "onChange", // Validate on change for immediate feedback
    defaultValues: emptyForm(),
  });
  const formData = watch();

  // The lists the form offers; shared with the pages through the cache.
  const { data: accountsData } = useQuery({
    queryKey: ["accounts"],
    queryFn: async () => (await accountsAPI.getAll()).data.accounts,
    staleTime: 30 * 60 * 1000,
    enabled: open,
  });
  const { data: ownersData } = useQuery({
    queryKey: ["owners"],
    queryFn: async () => (await accountsAPI.getOwners()).data.owners,
    staleTime: 30 * 60 * 1000,
    enabled: open,
  });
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
        : (session.options.bankAmount ?? -1) > 0,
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
  };

  const resetFormCompletely = (preset: Partial<TransactionFormData> = {}) => {
    resetForm({ ...emptyForm(), ...preset });
    setSelectedFormOwner("");
    setAutoCategorizerConfidence(null);
    setRuleApplied(null);
    setAlwaysRule(false);
    setRefundOf(null);
    setLoanPaymentType("monthly");
    setPaidFromGoal("");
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

  // New look: the categories used most in the last 300 lines, as one-tap
  // buttons above the list (new lines only; the list stays for the rest).
  const { isNew } = useAppearance();
  const { data: recentLines } = useQuery({
    queryKey: ["recent-lines-for-categories"],
    queryFn: async () =>
      (await transactionsAPI.getAll({ limit: 300 })).data.transactions || [],
    enabled: isNew,
    staleTime: 10 * 60 * 1000,
  });
  const frequentCategories = useMemo(() => {
    if (!isNew || !recentLines || !pickableCategories) return [];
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
  }, [isNew, recentLines, pickableCategories]);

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
      <Input
        type="number"
        step="0.01"
        {...register("amount")}
        className={refundTooMuch || errors.amount ? "border-error" : ""}
        placeholder={
          refundOf?.remaining != null && !editingTransaction
            ? refundMaxLabel(refundOf.remaining, refundOf.currency)
            : "0.00"
        }
      />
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
    isNew && !editingTransaction && frequentCategories.length > 0;

  const categoryField = (
    <FormField label="Category" required error={errors.type_id?.message}>
      {showQuickCategories && (
        <div className="mb-2">
          <div
            role="group"
            aria-label="Most used categories"
            className="grid grid-cols-2 sm:grid-cols-3 gap-2"
          >
            {frequentCategories.map((category: any) => {
              const on = formData.type_id === String(category.id);
              return (
                <button
                  key={category.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => pickCategory(String(category.id))}
                  className={`h-11 px-3 rounded-xl text-sm truncate transition-colors ${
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
            Your most used categories. All the others are in the list below.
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
              <SelectValue placeholder="Select category" />
            </SelectTrigger>
            <SelectContent>
              {pickableCategories?.map((category: any) => (
                <SelectItem key={category.id} value={category.id.toString()}>
                  {category.name}
                </SelectItem>
              ))}
              {(!editingTransaction ||
                editingTransaction.refund_of ||
                editingTransaction.origin === "trade") && (
                <SpecialCategoryItems
                  loan={!editingTransaction && activeLoans.length > 0}
                  goal={!editingTransaction && activeGoals.length > 0}
                />
              )}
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
      }
    } catch (error: any) {
      // 404 = no history for this recipient — expected, not an error worth logging
      if (error?.response?.status !== 404) {
        console.error("Auto-categorization failed:", error);
      }
    } finally {
      setAutoCategorizingDescription(false);
    }
  };

  // A rule files a new line by itself: typed, or from a bank statement (which
  // opens this window with the shop and description filled). It does not
  // replace a category picked by hand; it follows the text while the
  // category is empty or came from a rule.
  const ruleRecipient = formData.recipient?.trim() || "";
  const ruleDescription = formData.description?.trim() || "";
  useEffect(() => {
    if (editingTransaction || mode) return;
    if (formData.type_id && !ruleApplied) return;
    if (!ruleRecipient && !ruleDescription) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const rule = (
          await categoriesAPI.matchRule(ruleRecipient, ruleDescription)
        ).data.rule;
        if (cancelled || !rule) return;
        setValue("type_id", String(rule.type_id), { shouldValidate: true });
        setValue("subtype_id", String(rule.subtype_id), {
          shouldValidate: true,
        });
        setAutoCategorizerConfidence(null);
        setRuleApplied(
          `${rule.match_text}|${rule.type_name} › ${rule.subtype_name}`,
        );
        setAlwaysRule(false);
      } catch {
        // No rule: the category is chosen by hand, as before.
      }
    }, 400);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ruleRecipient, ruleDescription, editingTransaction, mode]);

  const [ruleText, ruleTarget] = (ruleApplied || "|").split("|");
  // "Always file lines from … here": a new line with a shop and a category
  // picked by hand.
  const canMakeRule =
    !editingTransaction &&
    !mode &&
    !ruleApplied &&
    ruleRecipient.length >= 2 &&
    !!formData.subtype_id &&
    !isTransfer;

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
      is_pending: false,
      tags: formValues.tags || null,
      owner_id: selectedFormOwner ? parseInt(selectedFormOwner) : null,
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
      is_pending: false,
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

  return (
    <Dialog open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
      <DialogContent size="2xl" className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {editingTransaction ? "Edit Transaction" : "Add Transaction"}
          </DialogTitle>
          <DialogDescription>
            {editingTransaction
              ? "Update the transaction details below."
              : options.description ||
                "Enter the details for your new transaction."}
          </DialogDescription>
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

              {/* Account Field */}
              <FormField
                label="Account"
                required
                error={errors.account_id?.message}
                helperText={
                  mode === "goal"
                    ? "The account the money is kept on"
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
                        <SelectValue placeholder="Select account" />
                      </SelectTrigger>
                      <SelectContent>
                        <AccountOptions accounts={accountsData} />
                      </SelectContent>
                    </Select>
                  )}
                />
              </FormField>

              {/* Date Field */}
              <FormField label="Date" required error={errors.date?.message}>
                <Input
                  type="date"
                  {...register("date")}
                  className={errors.date ? "border-error" : ""}
                />
              </FormField>

              {/* Due Date Field */}
              {!mode && (
                <FormField label="Due Date (Optional)">
                  <Input type="date" {...register("due_date")} />
                </FormField>
              )}

              {/* Amount: after the expense or loan it is for, in those modes */}
              {!mode && amountField}

              {categoryField}

              {/* Refund or reimbursement: the expense it pays back, then how much */}
              {mode === "refund" && !refundParts && (
                <RefundExpensePicker
                  value={refundOf}
                  onChange={handleRefundOf}
                  editing={!!editingTransaction}
                />
              )}
              {mode === "refund" &&
                (refundOf || editingTransaction) &&
                amountField}
              {/* One payment back for several expenses: a part for each */}
              {mode === "refund" && refundParts && (
                <RefundSplit
                  total={Math.abs(parseFloat(formData.amount || "0"))}
                  currency={
                    sourceAccount?.currency || refundOf?.currency || "EUR"
                  }
                  parts={refundParts}
                  onChange={(parts) => {
                    setRefundParts(parts);
                    setRefundOf(parts[0]?.expense ?? null);
                  }}
                />
              )}
              {mode === "refund" &&
                refundOf &&
                !refundParts &&
                !editingTransaction && (
                  <div className="sm:col-span-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        setRefundParts([
                          { expense: refundOf, amount: "" },
                          { expense: null, amount: "" },
                        ])
                      }
                    >
                      It also pays back another expense
                    </Button>
                  </div>
                )}

              {/* Loan payment or money received: which loan */}
              {isLoanMode && (
                <FormField
                  label="Loan"
                  required
                  error={errors.subtype_id && "Choose the loan"}
                >
                  <Controller
                    name="subtype_id"
                    control={control}
                    render={({ field }) => (
                      <Select
                        value={field.value || ""}
                        onValueChange={(value) => {
                          field.onChange(value);
                          clearErrors("subtype_id");
                          // Paid from the loan's account unless changed.
                          const picked = activeLoans.find(
                            (d: any) => String(d.id) === value,
                          );
                          if (picked?.linked_account_id && !options.lockAccount)
                            setValue(
                              "account_id",
                              String(picked.linked_account_id),
                              { shouldValidate: true },
                            );
                        }}
                      >
                        <SelectTrigger>
                          <SelectValue placeholder="Choose the loan" />
                        </SelectTrigger>
                        <SelectContent>
                          {activeLoans.map((debt: any) => (
                            <SelectItem key={debt.id} value={String(debt.id)}>
                              {debt.creditor} —{" "}
                              {formatCurrencyUtil(
                                debt.current_balance,
                                debt.currency,
                              )}{" "}
                              remaining
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  />
                </FormField>
              )}
              {loan && amountField}
              {loan && mode === "loan_received" && (
                <p className="sm:col-span-2 text-xs text-foreground-muted">
                  Money lent to you, arriving on this account: neither income
                  nor spending. A loan paid out in parts takes one line per
                  part. What you owe does not change.
                </p>
              )}
              {loan && mode === "loan" && (
                <FormField label="Payment type">
                  <Select
                    value={loanPaymentType}
                    onValueChange={(value) =>
                      setLoanPaymentType(value as "monthly" | "extra")
                    }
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
              )}
              {loan && mode === "loan" && (
                <p className="sm:col-span-2 text-xs text-foreground-muted">
                  {loanPaymentType === "monthly"
                    ? "Booked as on the Debts page: this month's interest as an expense (Debt Interest), the rest as capital repaid (Debt Principal)."
                    : "An extra payment is all capital repaid (Debt Principal): it lowers the loan and is not an expense."}
                </p>
              )}

              {/* Put aside for a goal (2.42.0): which goal, then how much */}
              {mode === "goal" && (
                <FormField
                  label="Savings goal"
                  required
                  error={errors.subtype_id && "Choose the goal"}
                >
                  <Controller
                    name="subtype_id"
                    control={control}
                    render={({ field }) => (
                      <Select
                        value={field.value || ""}
                        onValueChange={(value) => {
                          field.onChange(value);
                          clearErrors("subtype_id");
                          // Kept on the goal's account unless changed.
                          const picked = activeGoals.find(
                            (g: any) => String(g.id) === value,
                          );
                          if (picked?.account_id && !options.lockAccount)
                            setValue("account_id", String(picked.account_id), {
                              shouldValidate: true,
                            });
                          if (
                            picked?.plan?.this_month_left > 0 &&
                            !formData.amount
                          )
                            setValue(
                              "amount",
                              String(picked.plan.this_month_left),
                              {
                                shouldValidate: true,
                              },
                            );
                        }}
                      >
                        <SelectTrigger>
                          <SelectValue placeholder="Choose the goal" />
                        </SelectTrigger>
                        <SelectContent>
                          {activeGoals.map((g: any) => (
                            <SelectItem key={g.id} value={String(g.id)}>
                              {g.name} —{" "}
                              {formatCurrencyUtil(g.current_amount, g.currency)}{" "}
                              of{" "}
                              {formatCurrencyUtil(g.target_amount, g.currency)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  />
                </FormField>
              )}
              {goal && amountField}
              {goal && (
                <p
                  className={`sm:col-span-2 text-xs ${goalCurrencyError ? "text-error" : "text-foreground-muted"}`}
                >
                  {goalCurrencyError ||
                    "The money stays on this account: the goal notes that this much of it is for the goal. Nothing is spent."}
                </p>
              )}

              {/* Paid from a savings goal (2.42.0): a new expense lowers it */}
              {!mode &&
                !editingTransaction &&
                selectedType?.category === "expense" &&
                spendableGoals.length > 0 && (
                  <FormField
                    label="Paid from a savings goal (optional)"
                    helperText="For a purchase you saved for: the goal goes down by its amount"
                    className="sm:col-span-2"
                  >
                    <Select
                      value={paidFromGoal}
                      onValueChange={setPaidFromGoal}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder="No, an ordinary expense" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="">
                          No, an ordinary expense
                        </SelectItem>
                        {spendableGoals.map((g: any) => (
                          <SelectItem key={g.id} value={String(g.id)}>
                            {g.name} —{" "}
                            {formatCurrencyUtil(g.current_amount, g.currency)}{" "}
                            saved
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </FormField>
                )}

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
                          <SelectValue placeholder="Select subcategory" />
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

              {/* Filed by a rule */}
              {ruleApplied && (
                <p className="sm:col-span-2 text-xs text-success">
                  Filed by your rule: lines with "{ruleText}" go to {ruleTarget}
                  . You can still change it.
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

              {/* Auto-categorizer confidence feedback */}
              {autoCategorizerConfidence !== null && (
                <div className="sm:col-span-2 flex items-center gap-2 text-xs">
                  <span className="text-foreground-muted">
                    Based on history:
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full font-medium ${
                      autoCategorizerConfidence >= 0.7
                        ? "bg-success/15 text-success"
                        : autoCategorizerConfidence >= 0.4
                          ? "bg-warning/15 text-warning"
                          : "bg-error/15 text-error"
                    }`}
                  >
                    {Math.round(autoCategorizerConfidence * 100)}% of past
                    transactions
                    {autoCategorizerConfidence < 0.4 && " — verify manually"}
                  </span>
                </div>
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

              {/* Transfer Destination Account (the source, for an incoming line) */}
              {isTransfer && (
                <FormField
                  label={
                    incomingTransfer ? "From Account" : "Destination Account"
                  }
                  required
                  error={errors.transfer_account_id?.message}
                  helperText={
                    incomingTransfer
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
                          <SelectValue
                            placeholder={
                              incomingTransfer
                                ? "Select the account it came from"
                                : "Select destination account"
                            }
                          />
                        </SelectTrigger>
                        <SelectContent>
                          <AccountOptions
                            accounts={accountsData}
                            exclude={formData.account_id}
                          />
                        </SelectContent>
                      </Select>
                    )}
                  />
                </FormField>
              )}

              {/* Cross-currency Transfer Amount */}
              {isDifferentCurrency && (
                <FormField
                  label={
                    incomingTransfer
                      ? `Amount sent, in ${destinationAccount?.currency || "its currency"}`
                      : `Amount in ${destinationAccount?.currency || "destination currency"}`
                  }
                  className="sm:col-span-2"
                  required
                  error={errors.transfer_amount?.message}
                  helperText={
                    incomingTransfer
                      ? `Received: ${formData.amount} ${sourceAccount?.currency || ""}`
                      : `Source: ${formData.amount} ${sourceAccount?.currency || ""} → Destination: ${destinationAccount?.currency || ""}`
                  }
                >
                  <Input
                    type="number"
                    step="0.01"
                    {...register("transfer_amount")}
                    placeholder={`Amount in ${destinationAccount?.currency || ""}`}
                  />
                </FormField>
              )}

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
                    <div className="flex gap-2">
                      <div className="flex-1">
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
                                    : "Select or enter recipient"
                              }
                              freeSolo
                              helperText={
                                mode === "loan_received"
                                  ? `The bank or person who lent you the money. Left empty, it is "${loan?.creditor}".`
                                  : "Select from previous recipients or enter a new one"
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
                          className="shrink-0"
                        >
                          <Sparkles className="w-4 h-4 mr-2" />
                          {autoCategorizingDescription
                            ? "Analyzing..."
                            : "Auto-Categorize"}
                        </Button>
                      )}
                    </div>
                  </div>
                )}

              {/* Description Field */}
              <FormField
                label={
                  isPickMode ? "Notes (Optional)" : "Description (Optional)"
                }
                htmlFor="transaction-description"
                className="sm:col-span-2"
              >
                <Input
                  id="transaction-description"
                  {...register("description")}
                  placeholder="Additional notes or description"
                />
              </FormField>

              {/* Tags Field (a loan payment is tagged as the Debts page does) */}
              {!isPickMode && (
                <div className="sm:col-span-2 space-y-1.5">
                  <Label htmlFor="transaction-tags">Tags (Optional)</Label>
                  <Controller
                    name="tags"
                    control={control}
                    render={({ field }) => (
                      <Autocomplete
                        id="transaction-tags"
                        options={tagsData || []}
                        value={field.value || ""}
                        onChange={field.onChange}
                        placeholder="Select or type tags (comma-separated)"
                        freeSolo
                        helperText="E.g., grocery, monthly, vacation"
                      />
                    )}
                  />
                </div>
              )}
            </div>
            <DialogFooter>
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
                    ? "Updating..."
                    : "Update Transaction"
                  : createMutation.isPending
                    ? "Adding..."
                    : mode === "goal"
                      ? "Put aside"
                      : "Add Transaction"}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** The "Investment trade" mode: the Investments page's trade form, in place.
 * With `tradeId` it edits that trade (opened from its row on the Transactions
 * page); with `preset` it starts on a holding. */
function InvestmentTradeEntry({
  onClose,
  tradeId,
  preset,
  closeOnSave,
  onSaved,
}: {
  onClose: () => void;
  tradeId?: number;
  preset?: AddTransactionOptions["trade"];
  closeOnSave?: boolean;
  onSaved?: AddTransactionOptions["onSaved"];
}) {
  const inv = useInvestments();
  const {
    createTransactionMutation,
    updateTransactionMutation,
    handleSubmitTransaction,
    handleEditTransaction,
    setTransactionForm,
    transactionForm,
    transactionsData,
    holdingsData,
  } = inv;
  const [started, setStarted] = useState(false);

  // Load the trade (or the preset holding) once the holdings are known.
  useEffect(() => {
    if (started || !holdingsData) return;
    if (tradeId) {
      const trade = transactionsData?.find((t: any) => t.id === tradeId);
      if (!trade) return;
      handleEditTransaction(trade);
    } else if (preset) {
      const holding = holdingsData.find(
        (h: any) => String(h.id) === preset.holding_id,
      );
      setTransactionForm((form: any) => ({
        ...form,
        account_id: preset.account_id,
        holding_id: preset.holding_id,
        ...(holding?.investment_type === "bond"
          ? { transaction_type: "buy", quantity: "1" }
          : {}),
        // A phone payment's trade: what was read from it.
        ...(preset.transaction_type ? { transaction_type: preset.transaction_type } : {}),
        ...(preset.quantity ? { quantity: preset.quantity } : {}),
        ...(preset.price ? { price: preset.price } : {}),
        ...(preset.transaction_date ? { transaction_date: preset.transaction_date } : {}),
      }));
    }
    setStarted(true);
  }, [
    started,
    tradeId,
    preset,
    holdingsData,
    transactionsData,
    handleEditTransaction,
    setTransactionForm,
  ]);

  // An edit closes once saved; so does a first purchase.
  useEffect(() => {
    if (updateTransactionMutation.isSuccess) onClose();
  }, [updateTransactionMutation.isSuccess, onClose]);
  // Saved: told once (a phone payment marks itself done), then closed.
  const told = useRef(false);
  useEffect(() => {
    if (!createTransactionMutation.isSuccess || told.current) return;
    told.current = true;
    onSaved?.({ transaction_id: (createTransactionMutation.data as any)?.data?.transaction_id });
  }, [createTransactionMutation.isSuccess, createTransactionMutation.data, onSaved]);
  useEffect(() => {
    if (closeOnSave && createTransactionMutation.isSuccess) onClose();
  }, [closeOnSave, createTransactionMutation.isSuccess, onClose]);

  const ready =
    !!transactionForm.holding_id &&
    parseFloat(transactionForm.price) > 0 &&
    (transactionForm.transaction_type === "dividend" ||
      parseFloat(transactionForm.quantity) > 0);
  if (tradeId && !started) {
    return (
      <p className="py-6 text-sm text-foreground-muted">Loading the trade…</p>
    );
  }
  return (
    <>
      <TradeFields inv={inv} />
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Close
        </Button>
        <Button
          type="button"
          onClick={handleSubmitTransaction}
          disabled={!ready}
          loading={
            createTransactionMutation.isPending ||
            updateTransactionMutation.isPending
          }
        >
          {tradeId ? "Update trade" : "Record trade"}
        </Button>
      </DialogFooter>
    </>
  );
}
