import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, FormField, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../shadcn";
import { AccountOptions } from "../AccountOptions";
import { formatCurrency } from "../../lib/utils";

/** Moved out of the page unchanged; every prop is the page's own. */
export default function EntryDialog(props: any) {
  const { accountsIn, entryDialog, entryForm, freeHint, saveEntry, setEntryDialog, setEntryForm, submitEntry } = props;
  return (
    <>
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
    </>
  );
}
