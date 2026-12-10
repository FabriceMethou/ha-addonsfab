import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { transactionsAPI, debtsAPI } from "../../services/api";
import { useToast } from "../../contexts/ToastContext";
import { formatCurrency as formatCurrencyUtil } from "../../lib/utils";
import { Button, Label, Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../shadcn";
import { RefundSplit, refundSplitReady, type RefundPart } from "../Refunds";

/** Money that came in and was filed as income (older versions had no
 * refunds) becomes a refund of the expense, or expenses, it pays back: it then
 * lowers those expenses instead of counting as income. */
export function TurnIntoRefundDialog({
  transaction,
  onClose,
}: {
  transaction: any;
  onClose: () => void;
}) {
  const [parts, setParts] = useState<RefundPart[]>([]);
  const [openedFor, setOpenedFor] = useState<any>(null);
  const queryClient = useQueryClient();
  const toast = useToast();
  if (transaction !== openedFor) {
    setOpenedFor(transaction);
    setParts(transaction ? [{ expense: null, amount: String(transaction.amount) }] : []);
  }
  const total = transaction?.amount || 0;
  const mutation = useMutation({
    mutationFn: () =>
      transactionsAPI.makeRefund(
        transaction.id,
        parts.length === 1
          ? { expense_id: parts[0].expense!.id }
          : {
              parts: parts.map((p) => ({
                expense_id: p.expense!.id,
                amount: parseFloat(p.amount),
              })),
            },
      ),
    onSuccess: (response) => {
      queryClient.invalidateQueries();
      toast.success(response.data.message);
      onClose();
    },
    onError: (error: any) =>
      toast.error(`Could not change it: ${error.response?.data?.detail || error.message}`),
  });

  return (
    <Dialog open={!!transaction} onOpenChange={(open) => !open && onClose()}>
      <DialogContent size="md" className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Turn into a refund</DialogTitle>
          <DialogDescription>
            {transaction &&
              `${formatCurrencyUtil(total, transaction.account_currency || "EUR")} from ${transaction.destinataire || "—"}. Choose the expense it pays back, or several (several months paid back at once): it will lower them instead of counting as income.`}
          </DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 py-4">
          {transaction && (
            <RefundSplit
              key={transaction.id}
              total={total}
              currency={transaction.account_currency || "EUR"}
              parts={parts}
              onChange={setParts}
              startWith={transaction.destinataire || ""}
            />
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={() => mutation.mutate()}
            disabled={!refundSplitReady(parts, total)}
            loading={mutation.isPending}
          >
            Make it a refund
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Money that came in and was filed as income, when it was a loan: it stops
 * counting as income and shows as received on the loan. */
export function TurnIntoLoanReceivedDialog({
  transaction,
  onClose,
}: {
  transaction: any;
  onClose: () => void;
}) {
  const [debtId, setDebtId] = useState("");
  const queryClient = useQueryClient();
  const toast = useToast();
  const { data: debts = [] } = useQuery({
    queryKey: ["debts"],
    queryFn: async () => (await debtsAPI.getAll()).data.debts,
    enabled: !!transaction,
  });
  const mutation = useMutation({
    mutationFn: () => debtsAPI.makeLoanReceived(Number(debtId), transaction.id),
    onSuccess: () => {
      queryClient.invalidateQueries();
      toast.success("It is now money received from the loan");
      setDebtId("");
      onClose();
    },
    onError: (error: any) =>
      toast.error(`Could not change it: ${error.response?.data?.detail || error.message}`),
  });

  return (
    <Dialog open={!!transaction} onOpenChange={(open) => !open && onClose()}>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>Turn into: Loan received</DialogTitle>
          <DialogDescription>
            {transaction &&
              `${formatCurrencyUtil(transaction.amount, transaction.account_currency || "EUR")} from ${transaction.destinataire || "—"} was money lent to you: it shows as received on the loan, and counts as neither income nor spending. ${transaction.destinataire ? `${transaction.destinataire} stays its recipient.` : ""}`}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2 py-4">
          <Label htmlFor="loan-received-debt">Loan</Label>
          <Select value={debtId} onValueChange={setDebtId}>
            <SelectTrigger id="loan-received-debt">
              <SelectValue placeholder="Choose the loan" />
            </SelectTrigger>
            <SelectContent>
              {debts.map((d: any) => (
                <SelectItem key={d.id} value={String(d.id)}>
                  {d.creditor}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {debts.length === 0 && (
            <p className="text-xs text-foreground-muted">
              Create the loan on the Debts page first.
            </p>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={() => mutation.mutate()}
            disabled={!debtId}
            loading={mutation.isPending}
          >
            Turn into loan received
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
