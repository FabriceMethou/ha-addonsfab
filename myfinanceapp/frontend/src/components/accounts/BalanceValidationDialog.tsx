import { formatDate } from "../../lib/utils";
import { Button, Badge, Input, Label, Textarea, Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../shadcn";
import { History } from "lucide-react";

/** Moved out of the page unchanged; every prop is the page's own. */
export default function BalanceValidationDialog(props: any) {
  const { createValidationMutation, formatBalanceInput, formatCurrency, handleSaveValidation, setValidationDialog, setValidationForm, validatingAccount, validationDialog, validationForm, validationHistory } = props;
  return (
    <>
      {/* Balance Validation Dialog */}
      <Dialog open={validationDialog} onOpenChange={setValidationDialog}>
        <DialogContent size="xl">
          <DialogHeader>
            <DialogTitle
              className="truncate pr-8"
              title={`Validate Account Balance: ${validatingAccount?.name ? `${validatingAccount.name} (${validatingAccount.bank_name})` : `${validatingAccount?.bank_name} - ${validatingAccount?.account_type}`}`}
            >
              Validate Account Balance:{" "}
              {validatingAccount?.name
                ? `${validatingAccount.name} (${validatingAccount.bank_name})`
                : `${validatingAccount?.bank_name} - ${validatingAccount?.account_type}`}
            </DialogTitle>
            <DialogDescription>
              Compare the system balance with your actual account balance to
              identify discrepancies.
            </DialogDescription>
          </DialogHeader>
          <div className="py-4 space-y-4 max-h-[60vh] overflow-y-auto">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="p-4 rounded-lg bg-info/10 border border-info/20 min-w-0">
                <p className="text-sm text-foreground-muted mb-1">
                  System Balance:
                </p>
                <p className="text-xl font-bold text-foreground truncate">
                  {validatingAccount &&
                    formatCurrency(
                      validatingAccount.balance,
                      validatingAccount.currency,
                    )}
                </p>
              </div>
              <div className="space-y-1.5 min-w-0">
                <Label htmlFor="validation-actual-balance">
                  Actual Balance (from bank statement)
                </Label>
                <Input
                  id="validation-actual-balance"
                  type="number"
                  step={
                    validatingAccount?.account_type === "investment"
                      ? "any"
                      : "0.01"
                  }
                  value={validationForm.actual_balance}
                  onChange={(e) =>
                    setValidationForm({
                      ...validationForm,
                      actual_balance: e.target.value,
                    })
                  }
                  onBlur={() => {
                    if (!validationForm.actual_balance) return;
                    const isInvestment =
                      validatingAccount?.account_type === "investment";
                    const formatted = formatBalanceInput(
                      validationForm.actual_balance,
                      isInvestment,
                    );
                    setValidationForm({
                      ...validationForm,
                      actual_balance: formatted,
                    });
                  }}
                  className="w-full"
                />
                {validatingAccount?.account_type !== "investment" && (
                  <p className="text-xs text-foreground-muted mt-1">
                    Limited to 2 decimal places
                  </p>
                )}
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="validation-notes">Notes (optional)</Label>
              <Textarea
                id="validation-notes"
                value={validationForm.notes}
                onChange={(e) =>
                  setValidationForm({
                    ...validationForm,
                    notes: e.target.value,
                  })
                }
                placeholder="Add any notes about this validation..."
                rows={3}
              />
            </div>

            {validationHistory.length > 0 && (
              <div>
                <div className="flex items-center gap-2 mb-3">
                  <History className="w-4 h-4" />
                  <span className="font-semibold">Recent validations</span>
                </div>
                <div className="rounded-lg border border-border overflow-hidden [&>div]:mx-0 [&>div]:px-0">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Date</TableHead>
                        <TableHead className="text-right">System</TableHead>
                        <TableHead className="text-right">Actual</TableHead>
                        <TableHead className="text-right">Difference</TableHead>
                        <TableHead>Status</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {validationHistory.map((val: any) => (
                        <TableRow key={val.id}>
                          <TableCell>
                            {formatDate(val.validation_date)}
                          </TableCell>
                          <TableCell className="text-right">
                            {formatCurrency(
                              val.system_balance,
                              validatingAccount?.currency,
                            )}
                          </TableCell>
                          <TableCell className="text-right">
                            {formatCurrency(
                              val.actual_balance,
                              validatingAccount?.currency,
                            )}
                          </TableCell>
                          <TableCell
                            className={`text-right ${val.is_match ? "text-success" : "text-error"}`}
                          >
                            {val.difference >= 0 ? "+" : ""}
                            {formatCurrency(
                              val.difference,
                              validatingAccount?.currency,
                            )}
                          </TableCell>
                          <TableCell>
                            <Badge
                              variant={val.is_match ? "success" : "error"}
                              size="sm"
                            >
                              {val.is_match ? "Match" : "Mismatch"}
                            </Badge>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setValidationDialog(false)}
            >
              Cancel
            </Button>
            <Button
              variant="success"
              onClick={handleSaveValidation}
              loading={createValidationMutation.isPending}
              disabled={!validationForm.actual_balance}
            >
              Save validation
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
