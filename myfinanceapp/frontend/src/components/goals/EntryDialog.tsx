import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, FormField, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../shadcn";
import { AccountOptions } from "../AccountOptions";
import { formatCurrency } from "../../lib/utils";
import { useEffect, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { envelopesAPI } from "../../services/api";
import { useToast } from "../../contexts/ToastContext";
import { errorText, today, useAccountsIn, useFreeHint, useRefreshGoals, type Entry, type Goal } from "./shared";

export interface EntryTarget {
  goal: Goal;
  mode: "in" | "out" | "edit";
  entry?: Entry;
}

/** The window that puts money aside for a goal, takes some out, or corrects
 * an entry. `entryDialog`: null while closed. */
export default function EntryDialog({
  entryDialog,
  onClose,
}: {
  entryDialog: EntryTarget | null;
  onClose: () => void;
}) {
  const toast = useToast();
  const refresh = useRefreshGoals();
  const accountsIn = useAccountsIn();
  const freeHint = useFreeHint();
  const [entryForm, setEntryForm] = useState({
    amount: "",
    account_id: "",
    date: today(),
    description: "",
  });
  // Each opening starts from the entry being corrected, or this month's plan.
  useEffect(() => {
    if (!entryDialog) return;
    const { goal, mode, entry } = entryDialog;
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
  }, [entryDialog]);

  const saveEntry = useMutation({
    mutationFn: (args: { id?: number; data: Record<string, unknown> }) =>
      args.id
        ? envelopesAPI.updateTransaction(args.id, args.data)
        : envelopesAPI.addTransaction(args.data),
    onSuccess: (response: any) => {
      refresh();
      onClose();
      const warning = response?.data?.warning;
      if (warning) toast.warning(warning);
      else toast.success("Saved");
    },
    onError: (e: any) => toast.error(`Could not save: ${errorText(e)}`),
  });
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

  return (
    <>
      {/* Put aside / take out / correct an entry */}
      <Dialog
        open={!!entryDialog}
        onOpenChange={(o) => !o && onClose()}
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
            <Button variant="outline" onClick={onClose}>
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
    </>
  );
}
