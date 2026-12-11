// The fields of a trade, shown by the add-transaction dialog in its
// "Investment trade" mode (TransactionDialog.tsx).
import {
  Input,
  Label,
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
    editingTransaction,
  } = inv;
  const accountHoldings = (holdingsData || []).filter(
    (holding: any) => String(holding.account_id) === transactionForm.account_id,
  );
  // A fonds euros has no units: a payment is "1 unit at the amount paid".
  const isSavings =
    accountHoldings.find(
      (holding: any) => String(holding.id) === transactionForm.holding_id,
    )?.investment_type === "bond";

  // An account fee belongs to the account, not to a share or fund.
  const isFee = transactionForm.transaction_type === "fee";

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
              <SelectValue placeholder="Choose the account" />
            </SelectTrigger>
            <SelectContent>
              <AccountOptions accounts={investmentAccounts} />
            </SelectContent>
          </Select>
          <p className="text-xs text-foreground-muted">
            The broker account (PEA, securities account…) the trade happens in.
          </p>
        </div>
        {!isFee && (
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
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label htmlFor="tx-type">Type</Label>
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
                  ...(value === "fee" ? { holding_id: "" } : {}),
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
                {/* A fee is a line of its own: a trade being changed stays a trade. */}
                {!editingTransaction && <SelectItem value="fee">Account fee</SelectItem>}
              </SelectContent>
            </Select>
          )}
          {!isSavings && (
            <p className="text-xs text-foreground-muted">
              {isFee
                ? "A fee the account charges on its own (custody, yearly management). Fees on a purchase or sale go with that trade."
                : "Buy, sell, a dividend paid to you, or a fee the account charges on its own."}
            </p>
          )}
        </div>
        <div className="space-y-2">
          <Label htmlFor="txDate">Date</Label>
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

      {transactionForm.transaction_type !== "dividend" && !isFee && !isSavings && (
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
          {isFee
            ? "Fee charged"
            : isSavings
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
      {!isFee && (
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
      )}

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
