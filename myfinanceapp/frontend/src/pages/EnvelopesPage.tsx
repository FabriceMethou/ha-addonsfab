// Savings goals (2.42.0). A goal earmarks money that stays on an account: it
// notes what the money is for. Its saved amount is the sum of its entries
// (money put aside, taken out, or spent from it), each of which can be
// corrected. Each goal carries its plan from the server (savings_goals.py):
// what to put aside this month and whether it is done.
// 2.45.0: a goal may have no amount to reach (target 0: it keeps going), and a
// goal may be a monthly investment (kind 'invest'): it follows the purchases
// on one investment account, with no entries of its own. "In 20 years"
// (GoalProjection) shows what the goals that keep going could be worth.
import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import {
  AlertTriangle,
  Bell,
  CheckCircle,
  Minus,
  Pencil,
  PiggyBank,
  Plus,
  RefreshCw,
  Repeat,
  ShoppingCart,
  Trash2,
  TrendingUp,
  Archive,
  ArrowRightLeft,
} from "lucide-react";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
  Button,
  Card,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EnvelopesSkeleton,
  FormField,
  Input,
  Progress,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Spinner,
  Textarea,
} from "../components/shadcn";
import { AccountOptions } from "../components/AccountOptions";
import { GoalProjection } from "../components/GoalProjection";
import { useTransactionDialog } from "../components/TransactionDialog";
import {
  accountsAPI,
  currenciesAPI,
  envelopesAPI,
  settingsAPI,
} from "../services/api";
import { useToast } from "../contexts/ToastContext";
import { formatCurrency } from "../lib/utils";

type Plan = {
  saved: number;
  left: number;
  percent: number | null;
  monthly: number | null;
  this_month: number;
  this_month_left: number;
  months_left: number | null;
  status: "reached" | "done" | "to_do" | "late" | "no_plan";
  /** A monthly investment: what its account is worth today, what went in
   * since the goal was created, and whether it has holdings (else: gold). */
  value?: number;
  invested_total?: number;
  has_holdings?: boolean;
};

type Goal = {
  id: number;
  name: string;
  description: string | null;
  target_amount: number;
  current_amount: number;
  deadline: string | null;
  color: string | null;
  tags: string | null;
  is_active: number;
  owner_id: number | null;
  currency: string;
  monthly_amount: number | null;
  auto_put_aside: number;
  reminder: number;
  day: number;
  account_id: number | null;
  /** "save": money put aside; "invest": a monthly investment (2.45.0). */
  kind: "save" | "invest";
  /** Yearly growth (%) assumed for "In 20 years". */
  expected_return: number | null;
  created_at: string | null;
  plan: Plan;
  /** Where its money is kept, per account (null: no account in particular). */
  by_account: {
    account_id: number | null;
    account_name: string | null;
    amount: number;
  }[];
};

type Entry = {
  id: number;
  amount: number;
  date: string;
  description: string;
  account_id: number | null;
  account_name: string | null;
  kind: "start" | "manual" | "auto" | "spent" | "move";
  linked_transaction: { description: string; amount: number } | null;
};

const KIND_WORDS: Record<Entry["kind"], string> = {
  start: "Starting amount",
  manual: "",
  auto: "Monthly put-aside",
  spent: "Paid from the goal",
  move: "Moved between accounts",
};

const today = () => format(new Date(), "yyyy-MM-dd");
const errorText = (error: any) =>
  error?.response?.data?.detail || error?.message || "Unknown error";

const emptyGoalForm = (currency: string, kind: "save" | "invest" = "save") => ({
  kind,
  name: "",
  target_amount: "",
  current_amount: "",
  deadline: "",
  owner_id: "",
  currency,
  monthly_amount: "",
  auto_put_aside: false,
  reminder: false,
  day: "1",
  account_id: "",
  description: "",
  color: "#4ECDC4",
  expected_return: kind === "invest" ? "5" : "",
});

type GoalForm = ReturnType<typeof emptyGoalForm>;

export default function EnvelopesPage() {
  const toast = useToast();
  const transactionDialog = useTransactionDialog();
  const queryClient = useQueryClient();
  const [showClosed, setShowClosed] = useState(false);
  const [goalDialog, setGoalDialog] = useState<{ goal: Goal | null } | null>(
    null,
  );
  const [goalForm, setGoalForm] = useState<GoalForm>(emptyGoalForm("EUR"));
  const [entryDialog, setEntryDialog] = useState<{
    goal: Goal;
    mode: "in" | "out" | "edit";
    entry?: Entry;
  } | null>(null);
  const [entryForm, setEntryForm] = useState({
    amount: "",
    account_id: "",
    date: today(),
    description: "",
  });
  const [closeConfirm, setCloseConfirm] = useState<Goal | null>(null);
  const [deleteGoalConfirm, setDeleteGoalConfirm] = useState<Goal | null>(null);
  // Moving some of a goal's money to another account (2.43.1).
  const [moveDialog, setMoveDialog] = useState<Goal | null>(null);
  const [moveForm, setMoveForm] = useState({
    from: "",
    to: "",
    amount: "",
    date: today(),
  });
  const [deleteEntryConfirm, setDeleteEntryConfirm] = useState<{
    goal: Goal;
    entry: Entry;
  } | null>(null);

  const {
    data: goals,
    isLoading,
    error,
  } = useQuery({
    queryKey: ["envelopes", showClosed],
    queryFn: async () =>
      (await envelopesAPI.getAll(showClosed)).data.envelopes as Goal[],
  });
  const { data: accounts } = useQuery({
    queryKey: ["accounts"],
    queryFn: async () => (await accountsAPI.getAll()).data.accounts,
  });
  const { data: owners } = useQuery({
    queryKey: ["owners"],
    queryFn: async () => (await accountsAPI.getOwners()).data.owners,
  });
  const { data: currencies } = useQuery({
    queryKey: ["currencies"],
    queryFn: async () => (await currenciesAPI.getAll()).data.currencies,
    staleTime: 30 * 60 * 1000,
  });
  const { data: settings } = useQuery({
    queryKey: ["settings"],
    queryFn: async () => (await settingsAPI.getAll()).data.settings || {},
  });
  const { data: allocations } = useQuery({
    queryKey: ["envelope-allocations"],
    queryFn: async () =>
      (await envelopesAPI.getAllocationsByAccount()).data.accounts,
  });

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ["envelopes"] });
    queryClient.invalidateQueries({ queryKey: ["envelope-transactions"] });
    queryClient.invalidateQueries({ queryKey: ["envelope-allocations"] });
    queryClient.invalidateQueries({ queryKey: ["active-envelopes"] });
  };

  const saveGoal = useMutation({
    mutationFn: ({
      id,
      data,
    }: {
      id?: number;
      data: Record<string, unknown>;
    }) => (id ? envelopesAPI.update(id, data) : envelopesAPI.create(data)),
    onSuccess: (_r, vars) => {
      refresh();
      setGoalDialog(null);
      toast.success(vars.id ? "Savings goal saved" : "Savings goal created");
    },
    onError: (e: any) => toast.error(`Could not save: ${errorText(e)}`),
  });
  const closeGoal = useMutation({
    mutationFn: (id: number) => envelopesAPI.delete(id),
    onSuccess: () => {
      refresh();
      setCloseConfirm(null);
      toast.success("Goal closed: its money is free again");
    },
    onError: (e: any) => toast.error(`Could not close: ${errorText(e)}`),
  });
  const reopenGoal = useMutation({
    mutationFn: (id: number) => envelopesAPI.reactivate(id),
    onSuccess: () => {
      refresh();
      toast.success("Goal open again");
    },
    onError: (e: any) => toast.error(`Could not reopen: ${errorText(e)}`),
  });
  const deleteGoal = useMutation({
    mutationFn: (id: number) => envelopesAPI.permanentDelete(id),
    onSuccess: () => {
      refresh();
      setDeleteGoalConfirm(null);
      toast.success("Goal deleted");
    },
    onError: (e: any) => toast.error(`Could not delete: ${errorText(e)}`),
  });
  const moveMoney = useMutation({
    mutationFn: ({
      goal,
      data,
    }: {
      goal: number;
      data: Record<string, unknown>;
    }) => envelopesAPI.move(goal, data),
    onSuccess: (response: any) => {
      refresh();
      setMoveDialog(null);
      if (response?.data?.warning) toast.warning(response.data.warning);
      else toast.success("Moved: the goal's total is the same");
    },
    onError: (e: any) => toast.error(`Could not move: ${errorText(e)}`),
  });
  const saveEntry = useMutation({
    mutationFn: (args: { id?: number; data: Record<string, unknown> }) =>
      args.id
        ? envelopesAPI.updateTransaction(args.id, args.data)
        : envelopesAPI.addTransaction(args.data),
    onSuccess: (response: any) => {
      refresh();
      setEntryDialog(null);
      const warning = response?.data?.warning;
      if (warning) toast.warning(warning);
      else toast.success("Saved");
    },
    onError: (e: any) => toast.error(`Could not save: ${errorText(e)}`),
  });
  const deleteEntry = useMutation({
    mutationFn: (id: number) => envelopesAPI.deleteTransaction(id),
    onSuccess: () => {
      refresh();
      setDeleteEntryConfirm(null);
      toast.success("Entry deleted");
    },
    onError: (e: any) => toast.error(`Could not delete: ${errorText(e)}`),
  });

  const displayCurrency = settings?.display_currency || "EUR";
  const accountsIn = (currency: string) =>
    (accounts || []).filter((a: any) => a.currency === currency);
  const ownerName = (id: number | null) =>
    owners?.find((o: any) => o.id === id)?.name;
  // "Free on this account: €350" (2.43.1): before putting money aside there.
  const freeHint = (accountId: string, currency: string) => {
    const a = allocations?.find((x: any) => String(x.account_id) === accountId);
    return a
      ? `Free on this account: ${formatCurrency(a.available, a.currency || currency)}`
      : "Where the money is kept";
  };
  const accountName = (id: number | null) =>
    accounts?.find((a: any) => a.id === id)?.name;

  const openNewGoal = () => {
    setGoalForm(emptyGoalForm(displayCurrency));
    setGoalDialog({ goal: null });
  };
  const investmentAccounts = (accounts || []).filter(
    (a: any) => a.account_type === "investment",
  );
  // "Add a purchase" on a monthly investment: the add window, as an
  // investment trade on its account; for gold (no holdings) a plain line,
  // where the transfer into it is entered.
  const addPurchase = (goal: Goal) =>
    goal.plan.has_holdings && goal.account_id
      ? transactionDialog.openAdd({
          trade: {
            account_id: String(goal.account_id),
            holding_id: "",
            transaction_type: "buy",
          },
          closeOnSave: true,
        })
      : transactionDialog.openAdd({
          description: `Move money into ${accountName(goal.account_id) || "the account"} with the Transfer category.`,
        });
  const openEditGoal = (goal: Goal) => {
    setGoalForm({
      kind: goal.kind || "save",
      name: goal.name,
      target_amount: goal.target_amount ? String(goal.target_amount) : "",
      current_amount: "",
      deadline: goal.deadline || "",
      owner_id: goal.owner_id ? String(goal.owner_id) : "",
      currency: goal.currency,
      monthly_amount: goal.monthly_amount ? String(goal.monthly_amount) : "",
      auto_put_aside: !!goal.auto_put_aside,
      reminder: !!goal.reminder,
      day: String(goal.day || 1),
      account_id: goal.account_id ? String(goal.account_id) : "",
      description: goal.description || "",
      color: goal.color || "#4ECDC4",
      expected_return:
        goal.expected_return != null ? String(goal.expected_return) : "",
    });
    setGoalDialog({ goal });
  };
  const submitGoal = () => {
    const f = goalForm;
    const invest = f.kind === "invest";
    const data: Record<string, unknown> = {
      name: f.name.trim(),
      kind: f.kind,
      // Empty: no amount to reach, the goal keeps going.
      target_amount: invest ? 0 : parseFloat(f.target_amount) || 0,
      deadline: invest ? null : f.deadline || null,
      owner_id: f.owner_id ? Number(f.owner_id) : null,
      currency: f.currency,
      monthly_amount: f.monthly_amount ? parseFloat(f.monthly_amount) : null,
      auto_put_aside: !invest && f.auto_put_aside,
      reminder: f.reminder && (invest || !f.auto_put_aside),
      day: Number(f.day) || 1,
      account_id: f.account_id ? Number(f.account_id) : null,
      description: f.description,
      color: f.color,
      expected_return:
        f.expected_return.trim() === "" ? null : parseFloat(f.expected_return),
    };
    if (invest)
      // Its amounts are those of the account it follows.
      data.currency =
        accounts?.find((a: any) => String(a.id) === f.account_id)?.currency ||
        f.currency;
    if (!invest && !goalDialog?.goal && f.current_amount)
      data.current_amount = parseFloat(f.current_amount);
    saveGoal.mutate({ id: goalDialog?.goal?.id, data });
  };
  const noTarget = !(parseFloat(goalForm.target_amount) > 0);
  const growth = parseFloat(goalForm.expected_return);
  const goalFormError = !goalForm.name.trim()
    ? "Give the goal a name"
    : goalForm.expected_return.trim() !== "" && !(growth >= -50 && growth <= 50)
      ? "The yearly growth must be between -50 % and 50 %"
      : goalForm.kind === "invest"
        ? !goalForm.account_id
          ? "Choose the investment account"
          : !(parseFloat(goalForm.monthly_amount) > 0)
            ? "Enter how much you want to invest each month"
            : null
        : parseFloat(goalForm.target_amount) < 0
          ? "The amount to save cannot be negative"
          : noTarget && !(parseFloat(goalForm.monthly_amount) > 0)
            ? "Enter the amount you want to save, or how much to put aside each month"
            : goalForm.auto_put_aside &&
                !goalForm.monthly_amount &&
                !goalForm.deadline
              ? "To put money aside automatically, enter a monthly amount or a date"
              : goalForm.auto_put_aside && !goalForm.account_id
                ? "Choose the account the money is put aside on"
                : null;

  const openEntry = (goal: Goal, mode: "in" | "out", entry?: Entry) => {
    setEntryForm(
      entry
        ? {
            amount: String(Math.abs(entry.amount)),
            account_id: entry.account_id ? String(entry.account_id) : "",
            date: entry.date,
            description: entry.description || "",
          }
        : {
            amount:
              mode === "in" && goal.plan.this_month_left > 0
                ? String(goal.plan.this_month_left)
                : "",
            account_id: goal.account_id ? String(goal.account_id) : "",
            date: today(),
            description: "",
          },
    );
    setEntryDialog({ goal, mode: entry ? "edit" : mode, entry });
  };
  const submitEntry = () => {
    if (!entryDialog) return;
    const amount = Math.abs(parseFloat(entryForm.amount));
    const negative =
      entryDialog.mode === "out" ||
      (entryDialog.entry && entryDialog.entry.amount < 0);
    const data: Record<string, unknown> = {
      amount: negative ? -amount : amount,
      account_id: entryForm.account_id ? Number(entryForm.account_id) : null,
      date: entryForm.date,
      description: entryForm.description,
    };
    if (entryDialog.entry) saveEntry.mutate({ id: entryDialog.entry.id, data });
    else
      saveEntry.mutate({ data: { ...data, envelope_id: entryDialog.goal.id } });
  };

  if (isLoading) return <EnvelopesSkeleton />;
  if (error)
    return (
      <div className="p-6">
        <div className="flex items-start gap-3 p-4 rounded-lg bg-error/10 text-error">
          <AlertTriangle className="h-5 w-5 flex-shrink-0 mt-0.5" />
          <p>Could not load the savings goals: {errorText(error)}</p>
        </div>
      </div>
    );

  const open = (goals || []).filter((g) => g.is_active);
  const openSave = open.filter((g) => g.kind !== "invest");
  const openInvest = open.filter((g) => g.kind === "invest");
  /** "€150 + 300 kr": one sum per currency. */
  const thisMonthLeft = (list: Goal[]) =>
    [...new Set(list.map((g) => g.currency))]
      .map((c) =>
        formatCurrency(
          list
            .filter((g) => g.currency === c)
            .reduce((sum, g) => sum + g.plan.this_month_left, 0),
          c,
        ),
      )
      .join(" + ");
  const reached = open.filter((g) => g.plan.status === "reached").length;
  const reserved = (allocations || []).filter((a: any) => a.allocated > 0.005);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap justify-between items-center gap-3">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Savings goals</h1>
          <p className="text-sm text-foreground-muted mt-1">
            Money put aside stays on your accounts: a goal notes what it is for.
          </p>
        </div>
        <div className="flex items-center gap-4">
          <label className="flex items-center gap-2 text-sm text-foreground-muted cursor-pointer">
            <input
              type="checkbox"
              checked={showClosed}
              onChange={(e) => setShowClosed(e.target.checked)}
              className="w-4 h-4 rounded border-border bg-surface text-primary focus:ring-primary"
            />
            Show closed goals
          </label>
          <Button onClick={openNewGoal}>
            <Plus className="h-4 w-4 mr-2" />
            New goal
          </Button>
        </div>
      </div>

      {/* Where the money is */}
      {reserved.length > 0 && (
        <Card className="p-5">
          <h2 className="text-base font-semibold text-foreground">
            Where the money is
          </h2>
          <p className="text-sm text-foreground-muted mb-3">
            What each account holds, what is set aside for goals, and what is
            free to spend.
          </p>
          <div className="space-y-2">
            {reserved.map((a: any) => (
              <div
                key={a.account_id}
                className="flex flex-wrap items-baseline justify-between gap-2 text-sm"
              >
                <span className="text-foreground">{a.name}</span>
                <span className="tabular-nums text-foreground-muted">
                  holds {formatCurrency(a.balance, a.currency)} ·{" "}
                  <span className="text-foreground">
                    {formatCurrency(a.allocated, a.currency)}
                  </span>{" "}
                  set aside ·{" "}
                  <span
                    className={
                      a.available < 0
                        ? "text-error font-semibold"
                        : "text-success font-semibold"
                    }
                  >
                    {formatCurrency(a.available, a.currency)} free
                  </span>
                </span>
                {a.goals?.length > 0 && (
                  <p className="w-full text-xs text-foreground-muted -mt-1">
                    {a.goals
                      .map(
                        (g: any) =>
                          `${g.name} ${formatCurrency(g.amount, a.currency)}`,
                      )
                      .join(" · ")}
                  </p>
                )}
                {a.over_allocated && (
                  <p className="w-full text-xs text-error flex items-center gap-1">
                    <AlertTriangle className="h-3 w-3" />
                    Your goals count on more than this account holds: some money
                    set aside is not there.
                  </p>
                )}
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Summary */}
      {open.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <Card className="p-4">
            <span className="text-sm text-foreground-muted">Open goals</span>
            <p className="text-3xl font-bold text-foreground">{open.length}</p>
          </Card>
          <Card className="p-4">
            <span className="text-sm text-foreground-muted">Reached</span>
            <p
              className={`text-3xl font-bold ${reached ? "text-success" : "text-foreground-muted"}`}
            >
              {reached}
            </p>
          </Card>
          <Card className="p-4">
            <span className="text-sm text-foreground-muted">
              {openSave.length
                ? "To put aside this month"
                : "To invest this month"}
            </span>
            <p className="text-2xl font-bold text-foreground mt-1">
              {thisMonthLeft(openSave.length ? openSave : openInvest)}
            </p>
            {openSave.length > 0 && openInvest.length > 0 && (
              <p className="text-sm text-foreground-muted mt-1">
                and {thisMonthLeft(openInvest)} to invest
              </p>
            )}
          </Card>
        </div>
      )}

      {/* Goals */}
      {goals && goals.length > 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {goals.map((goal) => (
            <GoalCard
              key={goal.id}
              goal={goal}
              owner={ownerName(goal.owner_id)}
              account={accountName(goal.account_id)}
              onEdit={() => openEditGoal(goal)}
              onIn={() => openEntry(goal, "in")}
              onOut={() => openEntry(goal, "out")}
              onEditEntry={(entry) =>
                openEntry(goal, entry.amount < 0 ? "out" : "in", entry)
              }
              onDeleteEntry={(entry) => setDeleteEntryConfirm({ goal, entry })}
              onClose={() => setCloseConfirm(goal)}
              onReopen={() => reopenGoal.mutate(goal.id)}
              onDelete={() => setDeleteGoalConfirm(goal)}
              onAddPurchase={() => addPurchase(goal)}
              onMove={() => {
                const first = goal.by_account[0];
                setMoveForm({
                  from: first ? String(first.account_id ?? "none") : "",
                  to: "",
                  amount: first ? String(first.amount) : "",
                  date: today(),
                });
                setMoveDialog(goal);
              }}
            />
          ))}
        </div>
      ) : (
        <Card className="p-6">
          <div className="flex flex-col items-center justify-center min-h-[260px] text-center">
            <PiggyBank className="h-16 w-16 text-foreground-muted mb-4" />
            <h2 className="text-xl font-semibold text-foreground mb-2">
              No savings goal yet
            </h2>
            <p className="text-sm text-foreground-muted mb-6 max-w-md">
              A goal is something you save for: holidays, a car, a safety
              cushion. Say how much and, if you like, by when: the app works out
              what to put aside each month. It can also be an amount you invest
              every month, for example in your share account.
            </p>
            <Button onClick={openNewGoal}>
              <Plus className="h-4 w-4 mr-2" />
              New goal
            </Button>
          </div>
        </Card>
      )}

      <GoalProjection />

      {/* New / edit goal */}
      <Dialog
        open={!!goalDialog}
        onOpenChange={(o) => !o && setGoalDialog(null)}
      >
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>
              {goalDialog?.goal
                ? `Edit "${goalDialog.goal.name}"`
                : goalForm.kind === "invest"
                  ? "New monthly investment"
                  : "New savings goal"}
            </DialogTitle>
            <DialogDescription>
              {goalForm.kind === "invest"
                ? "An amount you invest every month, in one investment account."
                : "Something you save for, how much, and by when."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2 max-h-[65vh] overflow-y-auto pr-1">
            {!goalDialog?.goal && (
              <div
                role="radiogroup"
                aria-label="Kind of goal"
                className="grid grid-cols-1 sm:grid-cols-2 gap-2"
              >
                {(
                  [
                    [
                      "save",
                      PiggyBank,
                      "Save money",
                      "Put money aside on an account, for something or to keep going",
                    ],
                    [
                      "invest",
                      TrendingUp,
                      "Invest each month",
                      "An amount that goes into an investment account every month",
                    ],
                  ] as const
                ).map(([kind, Icon, title, hint]) => (
                  <button
                    key={kind}
                    type="button"
                    role="radio"
                    aria-checked={goalForm.kind === kind}
                    onClick={() =>
                      goalForm.kind !== kind &&
                      setGoalForm({
                        ...emptyGoalForm(displayCurrency, kind),
                        name: goalForm.name,
                      })
                    }
                    className={`text-left rounded-lg border p-3 min-h-[40px] ${
                      goalForm.kind === kind
                        ? "border-primary bg-primary/10"
                        : "border-border hover:bg-surface-hover"
                    }`}
                  >
                    <span className="flex items-center gap-2 text-sm font-semibold text-foreground">
                      <Icon className="h-4 w-4" /> {title}
                    </span>
                    <span className="block text-xs text-foreground-muted mt-1">
                      {hint}
                    </span>
                  </button>
                ))}
              </div>
            )}
            <FormField
              label="Name"
              required
              helperText={
                goalForm.kind === "invest"
                  ? "What this money is for"
                  : "What you are saving for"
              }
            >
              <Input
                value={goalForm.name}
                onChange={(e) =>
                  setGoalForm({ ...goalForm, name: e.target.value })
                }
                placeholder={
                  goalForm.kind === "invest"
                    ? "e.g. World fund every month"
                    : "e.g. Summer holidays, New car"
                }
              />
            </FormField>
            {goalForm.kind === "invest" ? (
              <InvestFields
                form={goalForm}
                setForm={setGoalForm}
                accounts={investmentAccounts}
                owners={owners || []}
              />
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <FormField
                    label="Amount to save (optional)"
                    helperText="The total you want to reach. Leave empty to keep saving with no end"
                  >
                    <Input
                      type="number"
                      step="0.01"
                      value={goalForm.target_amount}
                      onChange={(e) =>
                        setGoalForm({
                          ...goalForm,
                          target_amount: e.target.value,
                        })
                      }
                      placeholder="0.00"
                    />
                  </FormField>
                  <FormField
                    label="By when (optional)"
                    helperText={
                      noTarget
                        ? "Only with an amount to save"
                        : "With a date, the app says what to put aside each month"
                    }
                  >
                    <Input
                      type="date"
                      disabled={noTarget}
                      value={noTarget ? "" : goalForm.deadline}
                      onChange={(e) =>
                        setGoalForm({ ...goalForm, deadline: e.target.value })
                      }
                    />
                  </FormField>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <FormField label="Whose goal">
                    <Select
                      value={goalForm.owner_id}
                      onValueChange={(v) =>
                        setGoalForm({ ...goalForm, owner_id: v })
                      }
                    >
                      <SelectTrigger>
                        <SelectValue placeholder="Both of you" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="">Both of you</SelectItem>
                        {owners?.map((o: any) => (
                          <SelectItem key={o.id} value={String(o.id)}>
                            {o.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </FormField>
                  <FormField
                    label="Currency"
                    helperText="That of the accounts the money is kept on"
                  >
                    <Select
                      value={goalForm.currency}
                      onValueChange={(v) =>
                        setGoalForm({
                          ...goalForm,
                          currency: v,
                          account_id: "",
                        })
                      }
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {(currencies || [{ code: goalForm.currency }]).map(
                          (c: any) => (
                            <SelectItem key={c.code} value={c.code}>
                              {c.code}
                            </SelectItem>
                          ),
                        )}
                      </SelectContent>
                    </Select>
                  </FormField>
                </div>
                <FormField
                  label="Account the money is kept on"
                  helperText="Where you put the money aside. Each time, you can choose another one"
                >
                  <Select
                    value={goalForm.account_id}
                    onValueChange={(v) =>
                      setGoalForm({ ...goalForm, account_id: v })
                    }
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Choose an account" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="">No account in particular</SelectItem>
                      <AccountOptions
                        accounts={accountsIn(goalForm.currency)}
                        showBalance
                      />
                    </SelectContent>
                  </Select>
                </FormField>
                {!goalDialog?.goal && (
                  <FormField
                    label="Already saved (optional)"
                    helperText="Money already set aside for this goal, on the account above"
                  >
                    <Input
                      type="number"
                      step="0.01"
                      value={goalForm.current_amount}
                      onChange={(e) =>
                        setGoalForm({
                          ...goalForm,
                          current_amount: e.target.value,
                        })
                      }
                      placeholder="0.00"
                    />
                  </FormField>
                )}

                <div className="rounded-lg border border-border p-4 space-y-3">
                  <p className="text-sm font-semibold text-foreground">
                    Each month
                  </p>
                  <FormField
                    label={
                      noTarget
                        ? "Amount to put aside each month"
                        : "Amount to put aside each month (optional)"
                    }
                    required={noTarget}
                    helperText={
                      noTarget
                        ? "With no amount to reach, the goal is this much every month"
                        : goalForm.deadline
                          ? "Leave empty: what is left is spread over the months until the date"
                          : "Without a date, say how much you want to put aside each month"
                    }
                  >
                    <Input
                      type="number"
                      step="0.01"
                      value={goalForm.monthly_amount}
                      onChange={(e) =>
                        setGoalForm({
                          ...goalForm,
                          monthly_amount: e.target.value,
                        })
                      }
                      placeholder="0.00"
                    />
                  </FormField>
                  <label className="flex items-start gap-2 text-sm text-foreground cursor-pointer">
                    <input
                      type="checkbox"
                      checked={goalForm.auto_put_aside}
                      onChange={(e) =>
                        setGoalForm({
                          ...goalForm,
                          auto_put_aside: e.target.checked,
                        })
                      }
                      className="w-4 h-4 mt-0.5 rounded border-border"
                    />
                    <span>
                      Put it aside automatically each month
                      <span className="block text-xs text-foreground-muted">
                        On the day below, the app notes the month's amount as
                        put aside on the account above (no money moves: it stays
                        where it is).
                      </span>
                    </span>
                  </label>
                  <label className="flex items-start gap-2 text-sm text-foreground cursor-pointer">
                    <input
                      type="checkbox"
                      checked={goalForm.reminder && !goalForm.auto_put_aside}
                      disabled={goalForm.auto_put_aside}
                      onChange={(e) =>
                        setGoalForm({ ...goalForm, reminder: e.target.checked })
                      }
                      className="w-4 h-4 mt-0.5 rounded border-border"
                    />
                    <span>
                      Remind me when the month's amount is not put aside
                      <span className="block text-xs text-foreground-muted">
                        Under the bell (and on Signal, if it is set up), on the
                        day below.
                      </span>
                    </span>
                  </label>
                  {(goalForm.auto_put_aside || goalForm.reminder) && (
                    <FormField
                      label="On which day of the month"
                      helperText="1 to 28"
                    >
                      <Input
                        type="number"
                        min={1}
                        max={28}
                        value={goalForm.day}
                        onChange={(e) =>
                          setGoalForm({ ...goalForm, day: e.target.value })
                        }
                        className="w-24"
                      />
                    </FormField>
                  )}
                </div>
                {noTarget && (
                  <GrowthField form={goalForm} setForm={setGoalForm} />
                )}
              </>
            )}

            <FormField label="Note (optional)">
              <Textarea
                value={goalForm.description}
                onChange={(e) =>
                  setGoalForm({ ...goalForm, description: e.target.value })
                }
                placeholder="What it is for, where you want to go…"
                rows={2}
              />
            </FormField>
            <FormField label="Colour">
              <input
                type="color"
                value={goalForm.color}
                onChange={(e) =>
                  setGoalForm({ ...goalForm, color: e.target.value })
                }
                className="w-10 h-10 rounded cursor-pointer border border-border"
                aria-label="Colour of the goal"
              />
            </FormField>
          </div>
          {goalFormError && (
            <p className="text-xs text-foreground-muted">{goalFormError}</p>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setGoalDialog(null)}>
              Cancel
            </Button>
            <Button
              onClick={submitGoal}
              disabled={!!goalFormError || saveGoal.isPending}
            >
              {goalDialog?.goal ? "Save" : "Create the goal"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Put aside / take out / correct an entry */}
      <Dialog
        open={!!entryDialog}
        onOpenChange={(o) => !o && setEntryDialog(null)}
      >
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>
              {entryDialog?.mode === "edit"
                ? "Correct this entry"
                : entryDialog?.mode === "out"
                  ? `Take money out of "${entryDialog?.goal.name}"`
                  : `Put money aside for "${entryDialog?.goal.name}"`}
            </DialogTitle>
            <DialogDescription>
              {entryDialog?.mode === "out"
                ? "The goal goes down; the money is free to spend again."
                : "No money moves: the goal notes that this much of the account is for it."}
            </DialogDescription>
          </DialogHeader>
          {entryDialog && (
            <div className="space-y-4 py-2">
              <FormField
                label="Amount"
                required
                helperText={
                  entryDialog.mode === "in" &&
                  entryDialog.goal.plan.this_month_left > 0
                    ? `This month's plan: ${formatCurrency(entryDialog.goal.plan.monthly || 0, entryDialog.goal.currency)}`
                    : entryDialog.mode === "out"
                      ? `In the goal: ${formatCurrency(entryDialog.goal.current_amount, entryDialog.goal.currency)}`
                      : undefined
                }
              >
                <Input
                  type="number"
                  step="0.01"
                  value={entryForm.amount}
                  onChange={(e) =>
                    setEntryForm({ ...entryForm, amount: e.target.value })
                  }
                  placeholder="0.00"
                />
              </FormField>
              {entryDialog.entry?.kind !== "move" && (
                <FormField
                  label="On which account"
                  helperText={
                    entryDialog.mode === "in"
                      ? freeHint(
                          entryForm.account_id,
                          entryDialog.goal.currency,
                        )
                      : "Where the money is kept"
                  }
                >
                  <Select
                    value={entryForm.account_id}
                    onValueChange={(v) =>
                      setEntryForm({ ...entryForm, account_id: v })
                    }
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="No account in particular" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="">No account in particular</SelectItem>
                      <AccountOptions
                        accounts={accountsIn(entryDialog.goal.currency)}
                        showBalance
                      />
                    </SelectContent>
                  </Select>
                </FormField>
              )}
              <FormField label="Date">
                <Input
                  type="date"
                  value={entryForm.date}
                  onChange={(e) =>
                    setEntryForm({ ...entryForm, date: e.target.value })
                  }
                />
              </FormField>
              <FormField label="Note (optional)">
                <Input
                  value={entryForm.description}
                  onChange={(e) =>
                    setEntryForm({ ...entryForm, description: e.target.value })
                  }
                  placeholder={
                    entryDialog.mode === "out"
                      ? "e.g. Hotel deposit"
                      : "e.g. November"
                  }
                />
              </FormField>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setEntryDialog(null)}>
              Cancel
            </Button>
            <Button
              onClick={submitEntry}
              disabled={
                !(parseFloat(entryForm.amount) > 0) || saveEntry.isPending
              }
            >
              {entryDialog?.mode === "edit"
                ? "Save"
                : entryDialog?.mode === "out"
                  ? "Take out"
                  : "Put aside"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Move some of a goal's money to another account (2.43.1) */}
      <Dialog
        open={!!moveDialog}
        onOpenChange={(o) => !o && setMoveDialog(null)}
      >
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>Move money of "{moveDialog?.name}"</DialogTitle>
            <DialogDescription>
              After you moved money between your accounts, note it here: the
              goal keeps its total, only where it is kept changes.
            </DialogDescription>
          </DialogHeader>
          {moveDialog && (
            <div className="space-y-4 py-2">
              <FormField label="From">
                <Select
                  value={moveForm.from}
                  onValueChange={(v) => {
                    const part = moveDialog.by_account.find(
                      (p) => String(p.account_id ?? "none") === v,
                    );
                    setMoveForm({
                      ...moveForm,
                      from: v,
                      amount: part ? String(part.amount) : moveForm.amount,
                    });
                  }}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Choose where it is now" />
                  </SelectTrigger>
                  <SelectContent>
                    {moveDialog.by_account.map((p) => (
                      <SelectItem
                        key={p.account_id ?? "none"}
                        value={String(p.account_id ?? "none")}
                      >
                        {(p.account_name || "Not on a specific account") +
                          " — " +
                          formatCurrency(p.amount, moveDialog.currency)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>
              <FormField
                label="To"
                helperText={freeHint(moveForm.to, moveDialog.currency)}
              >
                <Select
                  value={moveForm.to || undefined}
                  onValueChange={(v) => setMoveForm({ ...moveForm, to: v })}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Choose the account" />
                  </SelectTrigger>
                  <SelectContent>
                    <AccountOptions
                      accounts={accountsIn(moveDialog.currency).filter(
                        (a: any) => String(a.id) !== moveForm.from,
                      )}
                      showBalance
                    />
                  </SelectContent>
                </Select>
              </FormField>
              <FormField label="Amount">
                <Input
                  type="number"
                  step="0.01"
                  value={moveForm.amount}
                  onChange={(e) =>
                    setMoveForm({ ...moveForm, amount: e.target.value })
                  }
                />
              </FormField>
              <FormField label="Date">
                <Input
                  type="date"
                  value={moveForm.date}
                  onChange={(e) =>
                    setMoveForm({ ...moveForm, date: e.target.value })
                  }
                />
              </FormField>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setMoveDialog(null)}>
              Cancel
            </Button>
            <Button
              onClick={() =>
                moveDialog &&
                moveMoney.mutate({
                  goal: moveDialog.id,
                  data: {
                    amount: parseFloat(moveForm.amount),
                    from_account_id:
                      moveForm.from && moveForm.from !== "none"
                        ? Number(moveForm.from)
                        : null,
                    to_account_id: Number(moveForm.to),
                    date: moveForm.date,
                  },
                })
              }
              disabled={
                !moveForm.from ||
                !moveForm.to ||
                !(parseFloat(moveForm.amount) > 0) ||
                moveMoney.isPending
              }
            >
              Move
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Close a goal */}
      <Dialog
        open={!!closeConfirm}
        onOpenChange={(o) => !o && setCloseConfirm(null)}
      >
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>Close "{closeConfirm?.name}"?</DialogTitle>
            <DialogDescription>
              The money it set aside becomes free to spend again. The goal and
              its history stay under "Show closed goals", and it can be opened
              again.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCloseConfirm(null)}>
              Cancel
            </Button>
            <Button
              onClick={() => closeConfirm && closeGoal.mutate(closeConfirm.id)}
              disabled={closeGoal.isPending}
            >
              Close the goal
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete a goal */}
      <Dialog
        open={!!deleteGoalConfirm}
        onOpenChange={(o) => !o && setDeleteGoalConfirm(null)}
      >
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>
              Delete "{deleteGoalConfirm?.name}" for good?
            </DialogTitle>
            <DialogDescription>
              The goal and everything noted in it are deleted. Your accounts and
              transactions do not change. This cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setDeleteGoalConfirm(null)}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() =>
                deleteGoalConfirm && deleteGoal.mutate(deleteGoalConfirm.id)
              }
              disabled={deleteGoal.isPending}
            >
              Delete for good
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete an entry */}
      <Dialog
        open={!!deleteEntryConfirm}
        onOpenChange={(o) => !o && setDeleteEntryConfirm(null)}
      >
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>Delete this entry?</DialogTitle>
            <DialogDescription>
              {deleteEntryConfirm &&
                `${formatCurrency(deleteEntryConfirm.entry.amount, deleteEntryConfirm.goal.currency)} on ${format(
                  parseISO(deleteEntryConfirm.entry.date),
                  "d MMMM yyyy",
                )}. The goal's amount follows. Your accounts and transactions do not change.`}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setDeleteEntryConfirm(null)}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() =>
                deleteEntryConfirm &&
                deleteEntry.mutate(deleteEntryConfirm.entry.id)
              }
              disabled={deleteEntry.isPending}
            >
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** "On track" in one sentence, coloured by her rule. */
function PlanLine({ goal }: { goal: Goal }) {
  const p = goal.plan;
  const money = (v: number) => formatCurrency(v, goal.currency);
  if (goal.kind === "invest") {
    if (p.status === "no_plan")
      return (
        <p className="text-sm text-error">
          Its account was deleted: choose another one with the pencil.
        </p>
      );
    if (p.status === "done")
      return (
        <p className="text-sm text-success flex items-center gap-1">
          <CheckCircle className="h-4 w-4" /> This month's{" "}
          {money(p.monthly || 0)} is invested.
        </p>
      );
    return (
      <p className="text-sm text-foreground">
        <span className="font-semibold">{money(p.this_month_left)}</span> still
        to invest this month
        <span className="text-foreground-muted">
          {" "}
          (plan: {money(p.monthly || 0)} a month
          {p.this_month > 0 ? `, ${money(p.this_month)} in so far` : ""})
        </span>
      </p>
    );
  }
  if (p.status === "reached")
    return (
      <p className="text-sm text-success font-semibold flex items-center gap-1">
        <CheckCircle className="h-4 w-4" /> Goal reached!
      </p>
    );
  if (p.status === "late")
    return (
      <p className="text-sm text-error">
        The date has passed: {money(p.left)} still missing. Change the date to
        make a new plan.
      </p>
    );
  if (p.status === "no_plan")
    return (
      <p className="text-sm text-foreground-muted">
        Add a date or a monthly amount to see what to put aside each month.
      </p>
    );
  if (p.status === "done")
    return (
      <p className="text-sm text-success flex items-center gap-1">
        <CheckCircle className="h-4 w-4" /> This month's {money(p.monthly || 0)}{" "}
        is put aside.
      </p>
    );
  return (
    <p className="text-sm text-foreground">
      <span className="font-semibold">{money(p.this_month_left)}</span> still to
      put aside this month
      <span className="text-foreground-muted">
        {" "}
        (plan: {money(p.monthly || 0)} a month)
      </span>
    </p>
  );
}

function GoalCard({
  goal,
  owner,
  account,
  onEdit,
  onIn,
  onOut,
  onEditEntry,
  onDeleteEntry,
  onClose,
  onReopen,
  onDelete,
  onMove,
  onAddPurchase,
}: {
  goal: Goal;
  owner?: string;
  account?: string;
  onEdit: () => void;
  onIn: () => void;
  onOut: () => void;
  onEditEntry: (e: Entry) => void;
  onDeleteEntry: (e: Entry) => void;
  onClose: () => void;
  onReopen: () => void;
  onDelete: () => void;
  onMove: () => void;
  onAddPurchase: () => void;
}) {
  const closed = !goal.is_active;
  const invest = goal.kind === "invest";
  const p = goal.plan;
  const money = (v: number) => formatCurrency(v, goal.currency);
  return (
    <Card className={`p-6 ${closed ? "opacity-70" : ""}`}>
      <div className="flex justify-between items-start gap-3 mb-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            {goal.color && (
              <span
                aria-hidden
                className="w-3 h-3 rounded-full shrink-0"
                style={{ backgroundColor: goal.color }}
              />
            )}
            <h3 className="text-lg font-semibold text-foreground truncate">
              {goal.name}
            </h3>
          </div>
          <p className="text-xs text-foreground-muted mt-1">
            {invest && (
              <>
                <TrendingUp className="inline h-3 w-3 mr-1" />
                Monthly investment{account ? ` in ${account}` : ""} ·{" "}
              </>
            )}
            {owner ? `${owner}'s goal` : "For both of you"}
            {goal.deadline &&
              ` · by ${format(parseISO(goal.deadline), "d MMMM yyyy")}`}
            {closed && " · closed"}
          </p>
          {goal.description && (
            <p className="text-sm text-foreground-muted mt-1">
              {goal.description}
            </p>
          )}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {closed ? (
            <>
              <Button
                variant="ghost"
                size="sm"
                onClick={onReopen}
                aria-label="Open the goal again"
                title="Open again"
              >
                <RefreshCw className="h-4 w-4" />
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={onDelete}
                aria-label="Delete the goal for good"
                title="Delete for good"
                className="text-error hover:text-error"
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </>
          ) : (
            <>
              <Button
                variant="ghost"
                size="sm"
                onClick={onEdit}
                aria-label="Edit the goal"
                title="Edit"
              >
                <Pencil className="h-4 w-4" />
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={onClose}
                aria-label="Close the goal"
                title="Close the goal"
              >
                <Archive className="h-4 w-4" />
              </Button>
            </>
          )}
        </div>
      </div>

      {invest ? (
        <div className="mb-3">
          <span className="text-xl font-semibold tabular-nums text-foreground">
            {money(p.value || 0)}
          </span>
          <span className="text-sm text-foreground-muted"> worth today</span>
          {(p.invested_total || 0) > 0 && goal.created_at && (
            <p className="text-xs text-foreground-muted tabular-nums">
              {money(p.invested_total || 0)} invested since{" "}
              {format(parseISO(goal.created_at.slice(0, 10)), "d MMMM yyyy")}
            </p>
          )}
        </div>
      ) : goal.target_amount > 0 ? (
        <>
          <div className="flex justify-between items-baseline mb-1">
            <span
              className={`text-xl font-semibold tabular-nums ${goal.current_amount > 0 ? "text-success" : "text-foreground-muted"}`}
            >
              {money(goal.current_amount)}
            </span>
            <span className="text-sm text-foreground-muted tabular-nums">
              of {money(goal.target_amount)}
              {p.percent != null && ` · ${p.percent} %`}
            </span>
          </div>
          <Progress
            value={Math.min(p.percent || 0, 100)}
            variant={p.status === "reached" ? "success" : "default"}
            className="h-2.5 mb-3"
          />
        </>
      ) : (
        <div className="flex justify-between items-baseline mb-3">
          <span
            className={`text-xl font-semibold tabular-nums ${goal.current_amount > 0 ? "text-success" : "text-foreground-muted"}`}
          >
            {money(goal.current_amount)}
          </span>
          <span className="text-sm text-foreground-muted">
            saved · keeps going, no amount to reach
          </span>
        </div>
      )}

      {!closed && <PlanLine goal={goal} />}
      {goal.by_account.length > 0 && (
        <div className="mt-3 space-y-1.5" aria-label="Where its money is kept">
          <p className="text-xs text-foreground-muted">Kept on</p>
          {goal.by_account.map((part) => (
            <div
              key={part.account_id ?? "none"}
              className="flex items-center gap-3 text-sm"
            >
              <span className="w-48 truncate text-foreground">
                {part.account_name || "Not on a specific account"}
              </span>
              <span className="flex-1 h-1.5 rounded-full bg-surface-hover overflow-hidden">
                <span
                  className="block h-full rounded-full bg-primary"
                  style={{
                    width: `${goal.current_amount > 0 ? Math.max(2, Math.min(100, (part.amount / goal.current_amount) * 100)) : 0}%`,
                  }}
                />
              </span>
              <span className="tabular-nums text-foreground w-28 text-right">
                {money(part.amount)}
              </span>
            </div>
          ))}
        </div>
      )}
      {!closed &&
      (goal.auto_put_aside || goal.reminder) &&
      p.status !== "reached" ? (
        <p className="text-xs text-foreground-muted mt-1 flex items-center gap-1">
          {goal.auto_put_aside ? (
            <>
              <Repeat className="h-3 w-3" /> Put aside automatically on the{" "}
              {goal.day}
              {ordinal(goal.day)}
              {account ? `, on ${account}` : ""}
            </>
          ) : (
            <>
              <Bell className="h-3 w-3" /> Reminder on the {goal.day}
              {ordinal(goal.day)} if it is not done
            </>
          )}
        </p>
      ) : null}

      {!closed && invest && (
        <div className="flex flex-wrap gap-2 mt-4">
          <Button size="sm" onClick={onAddPurchase} disabled={!goal.account_id}>
            <ShoppingCart className="h-4 w-4 mr-1" />
            Add a purchase
          </Button>
        </div>
      )}
      {!closed && !invest && (
        <div className="flex flex-wrap gap-2 mt-4">
          {p.status === "reached" ? (
            <Button size="sm" onClick={onClose}>
              <Archive className="h-4 w-4 mr-1" />
              Close the goal
            </Button>
          ) : (
            <Button size="sm" onClick={onIn}>
              <Plus className="h-4 w-4 mr-1" />
              Put money aside
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={onOut}
            disabled={goal.current_amount <= 0}
          >
            <Minus className="h-4 w-4 mr-1" />
            Take money out
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={onMove}
            disabled={goal.by_account.length === 0}
            title="Keep some of it on another account"
          >
            <ArrowRightLeft className="h-4 w-4 mr-1" />
            Move
          </Button>
        </div>
      )}

      {!invest && (
        <Accordion className="mt-4">
          <AccordionItem className="border-0 bg-transparent">
            <AccordionTrigger className="px-0 py-2 hover:bg-transparent">
              <span className="text-sm text-foreground-muted">
                What went in and out
              </span>
            </AccordionTrigger>
            <AccordionContent className="px-0">
              <GoalEntries
                goal={goal}
                onEdit={onEditEntry}
                onDelete={onDeleteEntry}
              />
            </AccordionContent>
          </AccordionItem>
        </Accordion>
      )}
    </Card>
  );
}

function ordinal(day: number) {
  if (day % 10 === 1 && day !== 11) return "st";
  if (day % 10 === 2 && day !== 12) return "nd";
  if (day % 10 === 3 && day !== 13) return "rd";
  return "th";
}

function GoalEntries({
  goal,
  onEdit,
  onDelete,
}: {
  goal: Goal;
  onEdit: (e: Entry) => void;
  onDelete: (e: Entry) => void;
}) {
  const { data, isLoading, error } = useQuery({
    queryKey: ["envelope-transactions", goal.id],
    queryFn: async () =>
      (await envelopesAPI.getTransactions(goal.id)).data
        .transactions as Entry[],
  });
  if (isLoading)
    return (
      <div className="flex justify-center p-4">
        <Spinner size="sm" />
      </div>
    );
  if (error)
    return <p className="text-sm text-error">Could not load the entries.</p>;
  if (!data || data.length === 0)
    return (
      <p className="text-sm text-foreground-muted py-3">
        Nothing yet: use "Put money aside".
      </p>
    );
  return (
    <div className="divide-y divide-border">
      {data.map((e) => (
        <div key={e.id} className="flex items-center gap-3 py-2">
          <span className="text-xs text-foreground-muted tabular-nums w-20 shrink-0">
            {format(parseISO(e.date), "d MMM yyyy")}
          </span>
          <span className="flex-1 min-w-0">
            <span className="block text-sm text-foreground truncate">
              {e.description ||
                KIND_WORDS[e.kind] ||
                (e.amount < 0 ? "Taken out" : "Put aside")}
            </span>
            <span className="block text-xs text-foreground-muted truncate">
              {[
                KIND_WORDS[e.kind] && e.description !== KIND_WORDS[e.kind]
                  ? KIND_WORDS[e.kind]
                  : null,
                e.account_name,
                e.linked_transaction?.description
                  ? `for "${e.linked_transaction.description}"`
                  : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </span>
          <span
            className={`text-sm tabular-nums font-semibold ${e.amount >= 0 ? "text-success" : "text-error"}`}
          >
            {e.amount > 0 ? "+" : ""}
            {formatCurrency(e.amount, goal.currency)}
          </span>
          {e.kind === "spent" ? (
            <Link
              to="/transactions"
              className="text-xs text-primary underline shrink-0"
            >
              Edit the expense
            </Link>
          ) : (
            <span className="flex shrink-0">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => onEdit(e)}
                aria-label="Correct this entry"
                title="Correct"
              >
                <Pencil className="h-3.5 w-3.5" />
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => onDelete(e)}
                aria-label="Delete this entry"
                title="Delete"
                className="text-error hover:text-error"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </span>
          )}
        </div>
      ))}
    </div>
  );
}

/** "Expected growth per year": for "In 20 years" only. */
function GrowthField({
  form,
  setForm,
}: {
  form: GoalForm;
  setForm: (f: GoalForm) => void;
}) {
  return (
    <FormField
      label="Expected growth per year, in % (optional)"
      helperText="Only for the estimate in 20 years. A guess, not a promise: for shares, people often count 4 to 6 % a year; for a savings account, its interest rate. Empty: no growth"
    >
      <Input
        type="number"
        step="0.1"
        value={form.expected_return}
        onChange={(e) => setForm({ ...form, expected_return: e.target.value })}
        placeholder="e.g. 5"
        className="w-32"
      />
    </FormField>
  );
}

/** The fields of a monthly investment (2.45.0). */
function InvestFields({
  form,
  setForm,
  accounts,
  owners,
}: {
  form: GoalForm;
  setForm: (f: GoalForm) => void;
  accounts: any[];
  owners: any[];
}) {
  if (accounts.length === 0)
    return (
      <p className="text-sm text-foreground-muted">
        No investment account yet: create one on the{" "}
        <Link to="/accounts" className="text-primary underline">
          Accounts
        </Link>{" "}
        page (type "Investment"), then come back.
      </p>
    );
  return (
    <>
      <FormField
        label="Investment account"
        required
        helperText="Where the money is invested. Its purchases count towards the goal"
      >
        <Select
          value={form.account_id || undefined}
          onValueChange={(v) => setForm({ ...form, account_id: v })}
        >
          <SelectTrigger>
            <SelectValue placeholder="Choose the investment account" />
          </SelectTrigger>
          <SelectContent>
            <AccountOptions accounts={accounts} showBalance />
          </SelectContent>
        </Select>
      </FormField>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <FormField
          label="Amount to invest each month"
          required
          helperText="In the account's currency, fees included"
        >
          <Input
            type="number"
            step="0.01"
            value={form.monthly_amount}
            onChange={(e) =>
              setForm({ ...form, monthly_amount: e.target.value })
            }
            placeholder="0.00"
          />
        </FormField>
        <FormField label="Whose goal">
          <Select
            value={form.owner_id}
            onValueChange={(v) => setForm({ ...form, owner_id: v })}
          >
            <SelectTrigger>
              <SelectValue placeholder="Both of you" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="">Both of you</SelectItem>
              {owners.map((o: any) => (
                <SelectItem key={o.id} value={String(o.id)}>
                  {o.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormField>
      </div>
      <label className="flex items-start gap-2 text-sm text-foreground cursor-pointer">
        <input
          type="checkbox"
          checked={form.reminder}
          onChange={(e) => setForm({ ...form, reminder: e.target.checked })}
          className="w-4 h-4 mt-0.5 rounded border-border"
        />
        <span>
          Remind me when the month's amount is not invested
          <span className="block text-xs text-foreground-muted">
            Under the bell (and on Signal, if it is set up), on the day below.
          </span>
        </span>
      </label>
      {form.reminder && (
        <FormField label="On which day of the month" helperText="1 to 28">
          <Input
            type="number"
            min={1}
            max={28}
            value={form.day}
            onChange={(e) => setForm({ ...form, day: e.target.value })}
            className="w-24"
          />
        </FormField>
      )}
      <GrowthField form={form} setForm={setForm} />
    </>
  );
}
