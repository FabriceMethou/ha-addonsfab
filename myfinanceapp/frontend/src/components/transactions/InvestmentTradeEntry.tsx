import type { AddTransactionOptions } from "../TransactionDialog";
import { useEffect, useRef, useState } from "react";
import { Button, DialogFooter } from "../shadcn";
import { useInvestments } from "../investments/useInvestments";
import { TradeFields } from "../investments/TradeDialog";


/** The "Investment trade" mode: the Investments page's trade form, in place.
 * With `tradeId` it edits that trade (opened from its row on the Transactions
 * page); with `preset` it starts on a holding. */
export default function InvestmentTradeEntry({
  onClose,
  tradeId,
  preset,
  closeOnSave,
  onSaved,
}: {
  onClose: () => void;
  tradeId?: number;
  preset?: AddTransactionOptions["trade"];
  closeOnSave?: boolean;
  onSaved?: AddTransactionOptions["onSaved"];
}) {
  const inv = useInvestments();
  const {
    createTransactionMutation,
    updateTransactionMutation,
    handleSubmitTransaction,
    handleEditTransaction,
    setTransactionForm,
    transactionForm,
    transactionsData,
    holdingsData,
  } = inv;
  const [started, setStarted] = useState(false);

  // Load the trade (or the preset holding) once the holdings are known.
  useEffect(() => {
    if (started || !holdingsData) return;
    if (tradeId) {
      const trade = transactionsData?.find((t: any) => t.id === tradeId);
      if (!trade) return;
      handleEditTransaction(trade);
    } else if (preset) {
      const holding = holdingsData.find(
        (h: any) => String(h.id) === preset.holding_id,
      );
      setTransactionForm((form: any) => ({
        ...form,
        account_id: preset.account_id,
        holding_id: preset.holding_id,
        ...(holding?.investment_type === "bond"
          ? { transaction_type: "buy", quantity: "1" }
          : {}),
        // A phone payment's trade: what was read from it.
        ...(preset.transaction_type ? { transaction_type: preset.transaction_type } : {}),
        ...(preset.quantity ? { quantity: preset.quantity } : {}),
        ...(preset.price ? { price: preset.price } : {}),
        ...(preset.transaction_date ? { transaction_date: preset.transaction_date } : {}),
      }));
    }
    setStarted(true);
  }, [
    started,
    tradeId,
    preset,
    holdingsData,
    transactionsData,
    handleEditTransaction,
    setTransactionForm,
  ]);

  // An edit closes once saved; so does a first purchase.
  useEffect(() => {
    if (updateTransactionMutation.isSuccess) onClose();
  }, [updateTransactionMutation.isSuccess, onClose]);
  // Saved: told once (a phone payment marks itself done), then closed.
  const told = useRef(false);
  useEffect(() => {
    if (!createTransactionMutation.isSuccess || told.current) return;
    told.current = true;
    onSaved?.({ transaction_id: (createTransactionMutation.data as any)?.data?.transaction_id });
  }, [createTransactionMutation.isSuccess, createTransactionMutation.data, onSaved]);
  useEffect(() => {
    if (closeOnSave && createTransactionMutation.isSuccess) onClose();
  }, [closeOnSave, createTransactionMutation.isSuccess, onClose]);

  const isFee = transactionForm.transaction_type === "fee";
  const ready = isFee
    ? !!transactionForm.account_id && parseFloat(transactionForm.price) > 0
    : !!transactionForm.holding_id &&
    parseFloat(transactionForm.price) > 0 &&
    (transactionForm.transaction_type === "dividend" ||
      parseFloat(transactionForm.quantity) > 0);
  if (tradeId && !started) {
    return (
      <p className="py-6 text-sm text-foreground-muted">Loading the trade…</p>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      <TradeFields inv={inv} />
      <DialogFooter sticky>
        <Button type="button" variant="outline" onClick={onClose}>
          Close
        </Button>
        <Button
          type="button"
          onClick={handleSubmitTransaction}
          disabled={!ready}
          loading={
            createTransactionMutation.isPending ||
            updateTransactionMutation.isPending
          }
        >
          {tradeId ? "Update trade" : isFee ? "Record fee" : "Record trade"}
        </Button>
      </DialogFooter>
    </div>
  );
}
