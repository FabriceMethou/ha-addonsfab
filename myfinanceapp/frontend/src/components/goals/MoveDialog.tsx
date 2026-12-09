import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, FormField, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../shadcn";
import { AccountOptions } from "../AccountOptions";
import { formatCurrency } from "../../lib/utils";

/** Moved out of the page unchanged; every prop is the page's own. */
export default function MoveDialog(props: any) {
  const { accountsIn, freeHint, moveDialog, moveForm, moveMoney, setMoveDialog, setMoveForm } = props;
  return (
    <>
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
    </>
  );
}
