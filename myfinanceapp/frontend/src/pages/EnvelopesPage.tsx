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
import { useMutation, useQuery } from "@tanstack/react-query";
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
  envelopesAPI,
} from "../services/api";
import { useToast } from "../contexts/ToastContext";
import { formatCurrency } from "../lib/utils";
import { type Goal, type Entry, errorText, useAllocations, useRefreshGoals } from "../components/goals/shared";
import { GoalCard } from "../components/goals/GoalCard";
import GoalDialog from "../components/goals/GoalDialog";
import EntryDialog from "../components/goals/EntryDialog";
import MoveDialog from "../components/goals/MoveDialog";
import { useAccounts, useOwners } from "../hooks/useLists";
import ConfirmDialog from "../components/ConfirmDialog";

export default function EnvelopesPage() {
  const toast = useToast();
  const transactionDialog = useTransactionDialog();
  const [showClosed, setShowClosed] = useState(false);
  const [goalDialog, setGoalDialog] = useState<{ goal: Goal | null } | null>(
    null,
  );
  const [entryDialog, setEntryDialog] = useState<{
    goal: Goal;
    mode: "in" | "out" | "edit";
    entry?: Entry;
  } | null>(null);
  const [closeConfirm, setCloseConfirm] = useState<Goal | null>(null);
  const [deleteGoalConfirm, setDeleteGoalConfirm] = useState<Goal | null>(null);
  const [moveDialog, setMoveDialog] = useState<Goal | null>(null);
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
  const { data: accounts } = useAccounts();
  const { data: owners } = useOwners();

  const { data: allocations } = useAllocations();

  const refresh = useRefreshGoals();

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
  const deleteEntry = useMutation({
    mutationFn: (id: number) => envelopesAPI.deleteTransaction(id),
    onSuccess: () => {
      refresh();
      setDeleteEntryConfirm(null);
      toast.success("Entry deleted");
    },
    onError: (e: any) => toast.error(`Could not delete: ${errorText(e)}`),
  });

  const ownerName = (id: number | null) =>
    owners?.find((o: any) => o.id === id)?.name;
  const accountName = (id: number | null) =>
    accounts?.find((a: any) => a.id === id)?.name;

  const openNewGoal = () => setGoalDialog({ goal: null });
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
  const openEntry = (goal: Goal, mode: "in" | "out", entry?: Entry) =>
    setEntryDialog({ goal, mode: entry ? "edit" : mode, entry });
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
              onEdit={() => setGoalDialog({ goal })}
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
              onMove={() => setMoveDialog(goal)}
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

      <GoalDialog goal={goalDialog?.goal} onClose={() => setGoalDialog(null)} />
      <EntryDialog entryDialog={entryDialog} onClose={() => setEntryDialog(null)} />
      <MoveDialog moveDialog={moveDialog} onClose={() => setMoveDialog(null)} />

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

      <ConfirmDialog
        open={!!deleteGoalConfirm}
        onClose={() => setDeleteGoalConfirm(null)}
        title={`Delete "${deleteGoalConfirm?.name}" for good?`}
        description="The goal and everything noted in it are deleted. Your accounts and transactions do not change. This cannot be undone."
        confirmLabel="Delete for good"
        onConfirm={() => deleteGoalConfirm && deleteGoal.mutate(deleteGoalConfirm.id)}
        pending={deleteGoal.isPending}
        size="sm"
      />
      <ConfirmDialog
        open={!!deleteEntryConfirm}
        onClose={() => setDeleteEntryConfirm(null)}
        title="Delete this entry?"
        description={deleteEntryConfirm &&
          `${formatCurrency(deleteEntryConfirm.entry.amount, deleteEntryConfirm.goal.currency)} on ${format(
            parseISO(deleteEntryConfirm.entry.date),
            "d MMMM yyyy",
          )}. The goal's amount follows. Your accounts and transactions do not change.`}
        onConfirm={() => deleteEntryConfirm && deleteEntry.mutate(deleteEntryConfirm.entry.id)}
        pending={deleteEntry.isPending}
        size="sm"
      />
    </div>
  );
}
