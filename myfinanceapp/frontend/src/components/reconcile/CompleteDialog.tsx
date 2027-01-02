import { Button, Input, Label, Spinner, Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "../shadcn";
import { Check } from "lucide-react";
import type { Action, ReconciliationData } from "./shared";

interface Props {
  completeDialog: boolean;
  setCompleteDialog: (open: boolean) => void;
  completeMutation: Action;
  typedBalance: string;
  setTypedBalance: (value: string) => void;
  reconciliationData: ReconciliationData | null;
  addedCsvIndices: Set<number>;
  ignoredCsvIndices: Set<number>;
  ignoredSystemIds: Set<number>;
  flaggedSystemIds: Set<number>;
  linkedPairs: Map<number, number>;
  formatCurrency: (amount: number) => string;
  formatDay: (day: string) => string;
}

/** "Mark as checked": what the comparison found, before it is stamped. */
export default function CompleteDialog({ addedCsvIndices, completeDialog, completeMutation, flaggedSystemIds, formatCurrency, formatDay, ignoredCsvIndices, ignoredSystemIds, linkedPairs, reconciliationData, setCompleteDialog, setTypedBalance, typedBalance }: Props) {
  const askBalance = !!reconciliationData && reconciliationData.csv_ending_balance === null;
  return (
    <>
      <Dialog open={completeDialog} onOpenChange={setCompleteDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Mark as checked</DialogTitle>
            <DialogDescription>
              {reconciliationData?.balance_check
                ? reconciliationData.balance_check.agrees
                  ? `The account is marked as right on ${formatDay(reconciliationData.balance_check.date)}. The next import starts the day after.`
                  : `The balances still differ by ${formatCurrency(reconciliationData.balance_check.difference)} on ${formatDay(reconciliationData.balance_check.date)}. Saved as "not matching", the next import starts again after your last good check.`
                : 'This file does not give the account\'s balance: type it to check that the app agrees.'}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
              <div>
                <span className="text-foreground-muted">Matched:</span>
                <span className="ml-2 font-medium">{reconciliationData?.summary.matched || 0}</span>
              </div>
              <div>
                <span className="text-foreground-muted">Linked:</span>
                <span className="ml-2 font-medium text-info">{linkedPairs.size}</span>
              </div>
              <div>
                <span className="text-foreground-muted">Added:</span>
                <span className="ml-2 font-medium text-success">{addedCsvIndices.size}</span>
              </div>
              <div>
                <span className="text-foreground-muted">Flagged:</span>
                <span className="ml-2 font-medium text-warning">{flaggedSystemIds.size}</span>
              </div>
              <div>
                <span className="text-foreground-muted">Ignored:</span>
                <span className="ml-2 font-medium">{ignoredCsvIndices.size + ignoredSystemIds.size}</span>
              </div>
            </div>

            {askBalance && (
              <div className="space-y-2">
                <Label htmlFor="bank-balance">
                  Balance at your bank{reconciliationData.period ? ` on ${formatDay(reconciliationData.period.end)}` : ''}
                </Label>
                <Input
                  id="bank-balance"
                  type="number"
                  step="0.01"
                  placeholder="e.g. 1250.00"
                  value={typedBalance}
                  onChange={(e) => setTypedBalance(e.target.value)}
                />
                <p className="text-xs text-foreground-muted">You find it in your bank's app or on its website</p>
              </div>
            )}

            {reconciliationData?.csv_ending_balance !== null && (
              <div className="p-3 bg-surface rounded-lg">
                <div className="text-sm text-foreground-muted mb-1">Statement balance</div>
                <div className="text-lg font-bold">{formatCurrency(reconciliationData?.csv_ending_balance || 0)}</div>
              </div>
            )}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setCompleteDialog(false)}>
              Cancel
            </Button>
            <Button onClick={() => completeMutation.mutate()} disabled={completeMutation.isPending || (askBalance && !typedBalance.trim())}>
              {completeMutation.isPending ? (
                <>
                  <Spinner className="w-4 h-4 mr-2" /> Saving...
                </>
              ) : (
                <>
                  <Check className="w-4 h-4 mr-2" /> Mark as checked
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
