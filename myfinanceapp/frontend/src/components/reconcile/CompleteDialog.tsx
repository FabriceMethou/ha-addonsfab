import { Button, Spinner, Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "../shadcn";
import { Check } from "lucide-react";
import type { Action, ReconciliationData } from "./shared";

interface Props {
  completeDialog: boolean;
  setCompleteDialog: (open: boolean) => void;
  completeMutation: Action;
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
export default function CompleteDialog({ addedCsvIndices, completeDialog, completeMutation, flaggedSystemIds, formatCurrency, formatDay, ignoredCsvIndices, ignoredSystemIds, linkedPairs, reconciliationData, setCompleteDialog }: Props) {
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
                : 'The statement and its result are recorded on the account.'}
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
            <Button onClick={() => completeMutation.mutate()} disabled={completeMutation.isPending}>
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
