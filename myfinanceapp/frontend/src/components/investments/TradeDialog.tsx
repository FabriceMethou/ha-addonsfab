// Record or edit a trade.
import {
  Button,
  Input,
  Label,
  Spinner,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogFooter,
  DialogTitle,
  DialogDescription,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../shadcn";
import { AccountOptions } from "../AccountOptions";
import type { InvestmentsState } from "./useInvestments";

/** The trade form's fields: shared by this dialog and the add-transaction dialog. */
export function TradeFields({ inv }: { inv: InvestmentsState }) {
  const {
    transactionForm,
    setTransactionForm,
    investmentAccounts,
    holdingsData,
  } = inv;
  const accountHoldings = (holdingsData || []).filter(
    (holding: any) => String(holding.account_id) === transactionForm.account_id,
  );
  // A fonds euros has no units: a payment is "1 unit at the amount paid".
  const isSavings =
    accountHoldings.find(
      (holding: any) => String(holding.id) === transactionForm.holding_id,
    )?.investment_type === "bond";

  return (
    <div className="space-y-4 py-4">
      {/* Two steps: the investment account, then what is bought or sold in it */}
      {investmentAccounts && investmentAccounts.length === 0 && (
        <p className="rounded-lg border border-warning bg-warning/10 p-3 text-sm text-foreground">
          There is no investment account yet. Create one on the Accounts page,
          with the type "Investment", then come back here.
        </p>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label htmlFor="tx-account">Investment account</Label>
          <Select
            value={transactionForm.account_id}
            onValueChange={(value) =>
              setTransactionForm({
                ...transactionForm,
                account_id: value,
                holding_id: "",
              })
            }
          >
            <SelectTrigger id="tx-account">
              <SelectValue placeholder="Select the investment account" />
            </SelectTrigger>
            <SelectContent>
              <AccountOptions accounts={investmentAccounts} />
            </SelectContent>
          </Select>
          <p className="text-xs text-foreground-muted">
            The broker account (PEA, securities account…) the trade happens in.
          </p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="tx-holding">Security</Label>
          <Select
            value={transactionForm.holding_id}
            onValueChange={(value) => {
              const savings =
                accountHoldings.find((h: any) => String(h.id) === value)
                  ?.investment_type === "bond";
              setTransactionForm({
                ...transactionForm,
                holding_id: value,
                ...(savings ? { transaction_type: "buy", quantity: "1" } : {}),
              });
            }}
            disabled={
              !transactionForm.account_id || accountHoldings.length === 0
            }
          >
            <SelectTrigger id="tx-holding">
              <SelectValue
                placeholder={
                  !transactionForm.account_id
                    ? "Choose the account first"
                    : accountHoldings.length === 0
                      ? "Nothing held in this account"
                      : "Select the share or fund"
                }
              />
            </SelectTrigger>
            <SelectContent>
              {accountHoldings.map((holding: any) => (
                <SelectItem key={holding.id} value={String(holding.id)}>
                  <span className="font-medium">{holding.name}</span>
                  <span className="text-foreground-muted">
                    {" "}
                    — {holding.symbol}
                    {holding.quantity != null &&
                      ` · ${Number(holding.quantity)} held`}
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="text-xs text-foreground-muted">
            {transactionForm.account_id && accountHoldings.length === 0
              ? "Add the share or fund to this account on the Investments page first."
              : "The share, ETF or fund bought, sold or paying the dividend."}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label htmlFor="tx-type">Transaction Type</Label>
          {isSavings ? (
            <p id="tx-type" className="py-2 text-sm">
              Payment into it
            </p>
          ) : (
            <Select
              value={transactionForm.transaction_type}
              onValueChange={(value) =>
                setTransactionForm({
                  ...transactionForm,
                  transaction_type: value,
                })
              }
            >
              <SelectTrigger id="tx-type">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="buy">Buy</SelectItem>
                <SelectItem value="sell">Sell</SelectItem>
                <SelectItem value="dividend">Dividend</SelectItem>
              </SelectContent>
            </Select>
          )}
        </div>
        <div className="space-y-2">
          <Label htmlFor="txDate">Transaction Date</Label>
          <Input
            id="txDate"
            type="date"
            value={transactionForm.transaction_date}
            onChange={(e) =>
              setTransactionForm({
                ...transactionForm,
                transaction_date: e.target.value,
              })
            }
          />
        </div>
      </div>

      {transactionForm.transaction_type !== "dividend" && !isSavings && (
        <div className="space-y-2">
          <Label htmlFor="txQuantity">Quantity</Label>
          <Input
            id="txQuantity"
            type="number"
            step="any"
            value={transactionForm.quantity}
            onChange={(e) =>
              setTransactionForm({
                ...transactionForm,
                quantity: e.target.value,
              })
            }
          />
        </div>
      )}

      <div className="space-y-2">
        <Label htmlFor="txPrice">
          {isSavings
            ? "Amount paid"
            : transactionForm.transaction_type === "dividend"
              ? "Amount received (net of tax)"
              : "Price per Unit"}
        </Label>
        <Input
          id="txPrice"
          type="number"
          step="0.01"
          value={transactionForm.price}
          onChange={(e) =>
            setTransactionForm({
              ...transactionForm,
              price: e.target.value,
            })
          }
        />
      </div>

      {/* A dividend is entered net: the amount is what reached the
          account, the tax is only recorded. It has no fees. */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {transactionForm.transaction_type !== "dividend" && (
          <div className="space-y-2">
            <Label htmlFor="txFees">Fees (Optional)</Label>
            <Input
              id="txFees"
              type="number"
              step="0.01"
              value={transactionForm.fees}
              onChange={(e) =>
                setTransactionForm({
                  ...transactionForm,
                  fees: e.target.value,
                })
              }
              placeholder="0.00"
            />
          </div>
        )}
        {!isSavings && (
          <div className="space-y-2">
            <Label htmlFor="txTax">
              {transactionForm.transaction_type === "dividend"
                ? "Tax withheld (Optional)"
                : "Tax (Optional)"}
            </Label>
            <Input
              id="txTax"
              type="number"
              step="0.01"
              value={transactionForm.tax}
              onChange={(e) =>
                setTransactionForm({
                  ...transactionForm,
                  tax: e.target.value,
                })
              }
              placeholder="0.00"
            />
            {transactionForm.transaction_type === "dividend" && (
              <p className="text-xs text-foreground-muted">
                Already deducted from the amount above; recorded for your tax
                overview only.
              </p>
            )}
          </div>
        )}
      </div>

      <div className="space-y-2">
        <Label htmlFor="txNotes">Notes (Optional)</Label>
        <Input
          id="txNotes"
          value={transactionForm.notes}
          onChange={(e) =>
            setTransactionForm({
              ...transactionForm,
              notes: e.target.value,
            })
          }
        />
      </div>
    </div>
  );
}

export default function TradeDialog({ inv }: { inv: InvestmentsState }) {
  const {
    transactionDialog,
    setTransactionDialog,
    editingTransaction,
    setEditingTransaction,
    createTransactionMutation,
    updateTransactionMutation,
    resetTransactionForm,
    handleSubmitTransaction,
  } = inv;

  return (
    <>
      {/* Add/Edit Transaction Dialog */}
      <Dialog
        open={transactionDialog}
        onOpenChange={(open) => {
          setTransactionDialog(open);
          if (!open) {
            setEditingTransaction(null);
            resetTransactionForm();
          }
        }}
      >
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>
              {editingTransaction ? "Edit trade" : "Record trade"}
            </DialogTitle>
            <DialogDescription>
              {editingTransaction
                ? "Update the transaction details."
                : "Add multiple transactions in a row. The holding and date will be preserved for quick entry."}
            </DialogDescription>
          </DialogHeader>

          <TradeFields inv={inv} />

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setTransactionDialog(false);
                resetTransactionForm();
              }}
            >
              Close
            </Button>
            <Button
              onClick={handleSubmitTransaction}
              disabled={
                createTransactionMutation.isPending ||
                updateTransactionMutation.isPending
              }
            >
              {createTransactionMutation.isPending ||
              updateTransactionMutation.isPending ? (
                <>
                  <Spinner size="sm" className="mr-2" />
                  {editingTransaction ? "Updating..." : "Adding..."}
                </>
              ) : editingTransaction ? (
                "Update trade"
              ) : (
                "Record trade"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
