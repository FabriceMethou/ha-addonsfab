// Set a price by hand.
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
} from "../shadcn";
import type { InvestmentsState } from "./useInvestments";
import { StatementValueDialog } from "../StatementValueDialog";
import { investmentsAPI } from "../../services/api";

export default function ManualPriceDialog({ inv }: { inv: InvestmentsState }) {
  const {
    manualPriceDialog,
    setManualPriceDialog,
    manualPriceHolding,
    setManualPriceHolding,
    manualPrice,
    setManualPrice,
    updateManualPriceMutation,
  } = inv;

  // A fonds euros has no unit price: its value comes from the statement.
  if (manualPriceHolding?.investment_type === "bond") {
    const closeStatement = () => {
      setManualPriceDialog(false);
      setManualPriceHolding(null);
    };
    return (
      <StatementValueDialog
        target={
          manualPriceDialog
            ? {
                name: manualPriceHolding.name,
                currency: manualPriceHolding.currency || "EUR",
                value: manualPriceHolding.statement_value,
                date: manualPriceHolding.statement_date,
                hint: "The amount of this line on your advisor's statement",
                save: (value, date) =>
                  investmentsAPI.setHoldingStatement(
                    manualPriceHolding.id,
                    value,
                    date,
                  ),
              }
            : null
        }
        onClose={closeStatement}
      />
    );
  }

  return (
    <>
      {/* Manual Price Update Dialog */}
      <Dialog open={manualPriceDialog} onOpenChange={setManualPriceDialog}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>Set Manual Price</DialogTitle>
            <DialogDescription>
              Update the current price for {manualPriceHolding?.symbol} (
              {manualPriceHolding?.name})
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="manualPrice">
                Current Price ({manualPriceHolding?.currency || "EUR"})
              </Label>
              <Input
                id="manualPrice"
                type="number"
                step="0.01"
                min="0"
                value={manualPrice}
                onChange={(e) => setManualPrice(e.target.value)}
                placeholder="Enter price"
                autoFocus
              />
              <p className="text-xs text-foreground-muted">
                Use this for crypto, or a fund Yahoo has no price for (copy the
                unit value from your statement).
              </p>
            </div>
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setManualPriceDialog(false);
                setManualPrice("");
                setManualPriceHolding(null);
              }}
            >
              Cancel
            </Button>
            <Button
              onClick={() => {
                if (manualPriceHolding && manualPrice) {
                  updateManualPriceMutation.mutate({
                    holding_id: manualPriceHolding.id,
                    price: parseFloat(manualPrice),
                  });
                }
              }}
              disabled={
                !manualPrice ||
                parseFloat(manualPrice) <= 0 ||
                updateManualPriceMutation.isPending
              }
            >
              {updateManualPriceMutation.isPending ? (
                <Spinner size="sm" />
              ) : (
                "Update Price"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
