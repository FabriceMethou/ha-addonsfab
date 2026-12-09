import { Button, Input, Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "../shadcn";
import { reciprocalRate } from "../../lib/money";

/** Moved out of the page unchanged; every prop is the page's own. */
export default function CurrencyDialog(props: any) {
  const { autoRates, createCurrencyMutation, currencyDialog, currencyForm, editingCurrency, handleSubmitCurrency, resetCurrencyForm, setCurrencyDialog, setCurrencyForm, setEditingCurrency, updateCurrencyMutation } = props;
  return (
    <>
      {/* Add/Edit Currency Dialog */}
      <Dialog
        open={currencyDialog}
        onOpenChange={() => {
          setCurrencyDialog(false);
          setEditingCurrency(null);
          resetCurrencyForm();
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {editingCurrency ? "Edit Currency" : "Add Currency"}
            </DialogTitle>
            <DialogDescription>
              {editingCurrency
                ? "Update the currency details."
                : "Add a new currency to your available options."}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="currency-code"
                  className="text-sm font-medium text-foreground mb-2 block"
                >
                  Currency Code
                </label>
                <Input
                  id="currency-code"
                  value={currencyForm.code}
                  onChange={(e) =>
                    setCurrencyForm({
                      ...currencyForm,
                      code: e.target.value.toUpperCase(),
                    })
                  }
                  placeholder="e.g., USD, GBP"
                  disabled={!!editingCurrency}
                  maxLength={3}
                />
                <p className="text-xs text-foreground-muted mt-1">
                  3-letter ISO code
                </p>
              </div>
              <div>
                <label
                  htmlFor="currency-symbol"
                  className="text-sm font-medium text-foreground mb-2 block"
                >
                  Symbol
                </label>
                <Input
                  id="currency-symbol"
                  value={currencyForm.symbol}
                  onChange={(e) =>
                    setCurrencyForm({ ...currencyForm, symbol: e.target.value })
                  }
                  placeholder="e.g., $, £, kr"
                />
                <p className="text-xs text-foreground-muted mt-1">
                  Currency symbol (optional)
                </p>
              </div>
            </div>
            <div>
              <label
                htmlFor="currency-name"
                className="text-sm font-medium text-foreground mb-2 block"
              >
                Currency Name
              </label>
              <Input
                id="currency-name"
                value={currencyForm.name}
                onChange={(e) =>
                  setCurrencyForm({ ...currencyForm, name: e.target.value })
                }
                placeholder="e.g., US Dollar, British Pound"
              />
            </div>
            <div>
              <label
                htmlFor="currency-exchange-rate"
                className="text-sm font-medium text-foreground mb-2 block"
              >
                Exchange Rate to EUR
              </label>
              <Input
                id="currency-exchange-rate"
                type="number"
                value={currencyForm.exchange_rate_to_eur}
                onChange={(e) =>
                  setCurrencyForm({
                    ...currencyForm,
                    exchange_rate_to_eur: e.target.value,
                  })
                }
                step="0.0001"
                min="0"
              />
              <p className="text-xs text-foreground-muted mt-1">
                How many EUR equals 1 unit of this currency (e.g., 0.134 means 1
                DKK = 0.134 EUR)
              </p>
              {editingCurrency?.rate_source === "ecb" && autoRates && (
                <p className="text-xs text-warning mt-1">
                  This rate comes from the European Central Bank: the next daily
                  update replaces what you type.
                </p>
              )}
            </div>
            <div className="p-4 rounded-lg bg-primary/10 border border-primary/20">
              <p className="text-xs text-foreground">
                <strong>Example:</strong> If 1 € = 7.5 DKK, then 1 DKK = 0.134
                EUR
                <br />
                So the exchange rate should be:{" "}
                {currencyForm.exchange_rate_to_eur !== ""
                  ? `1 € = ${reciprocalRate(parseFloat(currencyForm.exchange_rate_to_eur || "1"))} ${currencyForm.code || "XXX"}`
                  : "Enter rate to see conversion"}
              </p>
            </div>
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setCurrencyDialog(false);
                setEditingCurrency(null);
                resetCurrencyForm();
              }}
            >
              Cancel
            </Button>
            <Button
              onClick={handleSubmitCurrency}
              disabled={
                createCurrencyMutation.isPending ||
                updateCurrencyMutation.isPending
              }
            >
              {editingCurrency ? "Update" : "Add"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
