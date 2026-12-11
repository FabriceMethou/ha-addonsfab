// Add or edit a holding.
import { useEffect, useState } from "react";
import { Plus } from "lucide-react";
import { AccountOptions } from "../AccountOptions";
import { Button, Input, Label, Spinner, Dialog, DialogContent, DialogHeader, DialogFooter, DialogTitle, DialogDescription, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../shadcn";
import type { InvestmentsState } from "./useInvestments";
import { matchesSecuritySearch } from "./shared";
import { useTransactionDialog } from "../TransactionDialog";

export default function HoldingDialog({ inv }: { inv: InvestmentsState }) {
  const {
    holdingDialog,
    setHoldingDialog,
    setSecurityDialog,
    editingHolding,
    holdingForm,
    setHoldingForm,
    securitiesData,
    investmentAccounts,
    accountsError,
    accountsLoading,
    createHoldingMutation,
    updateHoldingMutation,
    quantityFromTrades,
    ownQuantity,
    handleSubmitHolding,
  } = inv;
  const { openAdd } = useTransactionDialog();
  // Find a security by name, symbol or ISIN before choosing it.
  const [find, setFind] = useState("");
  useEffect(() => setFind(""), [holdingDialog]);
  const found = (securitiesData || []).filter(
    (security: any) =>
      matchesSecuritySearch(security, find) || String(security.id) === holdingForm.security_id,
  );
  const searching = find.trim() !== "";
  const matches = found.filter((security: any) => matchesSecuritySearch(security, find));

  return (
    <>
      {/* Add/Edit Holding Dialog */}
      <Dialog open={holdingDialog} onOpenChange={setHoldingDialog}>
        <DialogContent size="lg">
          <DialogHeader>
            <DialogTitle>
              {editingHolding ? "Edit holding" : "Add a holding"}
            </DialogTitle>
            <DialogDescription>
              {editingHolding
                ? "Update your investment holding details."
                : "Add a new investment to your portfolio by selecting from your securities list."}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="holding-security">Security</Label>
              <Input
                type="search"
                value={find}
                onChange={(e) => {
                  setFind(e.target.value);
                  // One security only: choose it.
                  const hits = (securitiesData || []).filter((security: any) =>
                    matchesSecuritySearch(security, e.target.value),
                  );
                  if (e.target.value.trim() && hits.length === 1)
                    setHoldingForm({ ...holdingForm, security_id: String(hits[0].id) });
                }}
                placeholder="Search by name, symbol or ISIN"
                aria-label="Search the securities by name, symbol or ISIN"
              />
              {searching && (
                <p className="text-xs text-foreground-muted">
                  {matches.length === 0
                    ? `No security matches "${find}" yet: add it with "Add New Security" below.`
                    : matches.length === 1
                      ? `Already in your list: ${matches[0].name}${matches[0].isin ? ` (${matches[0].isin})` : ""}. It is chosen below.`
                      : `${matches.length} securities match: choose one below.`}
                </p>
              )}
              <Select
                value={holdingForm.security_id}
                onValueChange={(value) =>
                  setHoldingForm({ ...holdingForm, security_id: value })
                }
              >
                <SelectTrigger id="holding-security">
                  <SelectValue placeholder="Choose the security" />
                </SelectTrigger>
                <SelectContent>
                  {found.map((security: any) => (
                    <SelectItem
                      key={security.id}
                      value={security.id.toString()}
                    >
                      {security.symbol} - {security.name} (
                      {security.investment_type})
                      {security.isin && (
                        <span className="text-foreground-muted"> · {security.isin}</span>
                      )}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <div className="flex justify-end">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setHoldingDialog(false);
                    setSecurityDialog(true);
                  }}
                >
                  <Plus className="h-4 w-4 mr-2" />
                  Add New Security
                </Button>
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="holding-account">Account</Label>
              <Select
                value={holdingForm.account_id}
                onValueChange={(value) =>
                  setHoldingForm({ ...holdingForm, account_id: value })
                }
              >
                <SelectTrigger id="holding-account">
                  <SelectValue placeholder="Choose the account" />
                </SelectTrigger>
                <SelectContent>
                  <AccountOptions accounts={investmentAccounts} />
                </SelectContent>
              </Select>
              {accountsLoading ? (
                <p className="text-sm text-info mt-2">
                  Loading investment accounts...
                </p>
              ) : accountsError ? (
                <div className="text-sm text-error mt-2 p-2 bg-error/10 rounded">
                  <p className="font-medium">Failed to load accounts</p>
                  <p className="text-xs mt-1">
                    {accountsError.message.includes("Network Error")
                      ? "Network error - cannot connect to server"
                      : accountsError.message.includes("401")
                        ? "Authentication failed - please log in again"
                        : accountsError.message || "Unknown error"}
                  </p>
                  <p className="text-xs mt-1">
                    Error code:{" "}
                    {(accountsError as any)?.response?.status || "N/A"}
                  </p>
                </div>
              ) : !investmentAccounts || investmentAccounts.length === 0 ? (
                <p className="text-sm text-warning mt-2">
                  No investment accounts found. Please create an investment
                  account first.
                </p>
              ) : null}
            </div>

            {!editingHolding ? (
              <p className="text-sm text-foreground-muted rounded-lg border border-border bg-surface px-3 py-2">
                Once it is added, the trade form opens to record its first
                purchase: how many units, at what price.
              </p>
            ) : quantityFromTrades ? (
              <p className="text-sm text-foreground-muted rounded-lg border border-border bg-surface px-3 py-2">
                Quantity and cost come from this holding's{" "}
                {editingHolding.transaction_count} trade
                {editingHolding.transaction_count !== 1 ? "s" : ""}: add or
                edit a trade to change them.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="quantity">Quantity</Label>
                  <Input
                    id="quantity"
                    type="number"
                    step="any"
                    value={holdingForm.quantity}
                    onChange={(e) =>
                      setHoldingForm({ ...holdingForm, quantity: e.target.value })
                    }
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="purchasePrice">Purchase price</Label>
                  <Input
                    id="purchasePrice"
                    type="number"
                    step="0.01"
                    value={holdingForm.purchase_price}
                    onChange={(e) =>
                      setHoldingForm({
                        ...holdingForm,
                        purchase_price: e.target.value,
                      })
                    }
                  />
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {ownQuantity && (
                <div className="space-y-2">
                  <Label htmlFor="purchaseDate">Purchase date</Label>
                  <Input
                    id="purchaseDate"
                    type="date"
                    value={holdingForm.purchase_date}
                    onChange={(e) =>
                      setHoldingForm({
                        ...holdingForm,
                        purchase_date: e.target.value,
                      })
                    }
                  />
                </div>
              )}
              <div className="space-y-2">
                <Label htmlFor="holdingNotes">Notes (Optional)</Label>
                <Input
                  id="holdingNotes"
                  value={holdingForm.notes}
                  onChange={(e) =>
                    setHoldingForm({ ...holdingForm, notes: e.target.value })
                  }
                />
              </div>
            </div>
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setHoldingDialog(false)}
              disabled={
                createHoldingMutation.isPending ||
                updateHoldingMutation.isPending
              }
            >
              Cancel
            </Button>
            <Button
              onClick={() =>
                handleSubmitHolding((holdingId, accountId) =>
                  // Every trade is made from the transaction form.
                  openAdd({
                    trade: {
                      account_id: String(accountId),
                      holding_id: String(holdingId),
                    },
                    closeOnSave: true,
                    description: "Record the first purchase of this holding.",
                  }),
                )
              }
              disabled={
                createHoldingMutation.isPending ||
                updateHoldingMutation.isPending
              }
            >
              {createHoldingMutation.isPending ||
              updateHoldingMutation.isPending ? (
                <>
                  <Spinner size="sm" className="mr-2" />
                  {editingHolding ? "Updating..." : "Adding..."}
                </>
              ) : editingHolding ? (
                "Update"
              ) : (
                "Add"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
