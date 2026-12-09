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
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import {
  AlertTriangle,
  PiggyBank,
  Plus,
} from "lucide-react";
import {
  Button,
  Card,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EnvelopesSkeleton,
} from "../components/shadcn";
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
import { type Goal, type Entry, today, errorText, emptyGoalForm, type GoalForm } from "../components/goals/shared";
import { GoalCard } from "../components/goals/GoalCard";
import GoalDialog from "../components/goals/GoalDialog";
import EntryDialog from "../components/goals/EntryDialog";
import MoveDialog from "../components/goals/MoveDialog";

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

      <GoalDialog
        accountsIn={accountsIn}
        currencies={currencies}
        displayCurrency={displayCurrency}
        goalDialog={goalDialog}
        goalForm={goalForm}
        goalFormError={goalFormError}
        investmentAccounts={investmentAccounts}
        noTarget={noTarget}
        owners={owners}
        saveGoal={saveGoal}
        setGoalDialog={setGoalDialog}
        setGoalForm={setGoalForm}
        submitGoal={submitGoal}
      />

      <EntryDialog
        accountsIn={accountsIn}
        entryDialog={entryDialog}
        entryForm={entryForm}
        freeHint={freeHint}
        saveEntry={saveEntry}
        setEntryDialog={setEntryDialog}
        setEntryForm={setEntryForm}
        submitEntry={submitEntry}
      />

      <MoveDialog
        accountsIn={accountsIn}
        freeHint={freeHint}
        moveDialog={moveDialog}
        moveForm={moveForm}
        moveMoney={moveMoney}
        setMoveDialog={setMoveDialog}
        setMoveForm={setMoveForm}
      />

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
