import { Button, Input, Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "../shadcn";
import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { reciprocalRate } from "../../lib/money";
import { currenciesAPI } from "../../services/api";
import { useToast } from "../../contexts/ToastContext";
import { rateText, useRateStatus } from "./shared";

const emptyForm = { code: "", name: "", symbol: "", exchange_rate_to_eur: "1.0" };

/** The window that adds a currency or edits one. `editingCurrency`:
 * undefined while closed, null to add one, else the one to edit. */
export default function CurrencyDialog({
  editingCurrency,
  onClose,
}: {
  editingCurrency: any | null | undefined;
  onClose: () => void;
}) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const { data: rateStatus } = useRateStatus();
  const autoRates = rateStatus?.auto_refresh !== false;
  const [currencyForm, setCurrencyForm] = useState(emptyForm);
  // Each opening starts from the currency being edited, or an empty form.
  useEffect(() => {
    if (editingCurrency === undefined) return;
    setCurrencyForm(
      editingCurrency
        ? {
            code: editingCurrency.code,
            name: editingCurrency.name,
            symbol: editingCurrency.symbol || "",
            // An ECB rate is stored inverted (1 / 10.685): show it readably.
            exchange_rate_to_eur: rateText(editingCurrency.exchange_rate_to_eur),
          }
        : emptyForm,
    );
  }, [editingCurrency]);

  const saved = (message: string) => {
    queryClient.invalidateQueries({ queryKey: ["currencies"] });
    toast.success(message);
    onClose();
  };
  const createCurrencyMutation = useMutation({
    mutationFn: (data: any) => currenciesAPI.create(data),
    onSuccess: () => saved("Currency added successfully!"),
    onError: (error: any) => toast.error(error.response?.data?.detail || "Failed to add currency"),
  });
  const updateCurrencyMutation = useMutation({
    mutationFn: ({ code, data }: any) => currenciesAPI.update(code, data),
    onSuccess: () => saved("Currency updated successfully!"),
    onError: (error: any) => toast.error(error.response?.data?.detail || "Failed to update currency"),
  });

  const handleSubmitCurrency = () => {
    if (!currencyForm.code || !currencyForm.name || !currencyForm.exchange_rate_to_eur) {
      toast.error("Code, Name, and Exchange Rate are required");
      return;
    }
    const data: Record<string, unknown> = {
      code: currencyForm.code.toUpperCase(),
      name: currencyForm.name,
      symbol: currencyForm.symbol,
      exchange_rate_to_eur: parseFloat(currencyForm.exchange_rate_to_eur),
    };
    if (editingCurrency) {
      // Only a rate that was changed is sent: an unchanged one would be
      // recorded as typed by hand, in place of the ECB's.
      if (currencyForm.exchange_rate_to_eur === rateText(editingCurrency.exchange_rate_to_eur)) {
        delete data.exchange_rate_to_eur;
      }
      updateCurrencyMutation.mutate({ code: editingCurrency.code, data });
    } else {
      createCurrencyMutation.mutate(data);
    }
  };

  return (
    <>
      {/* Add/Edit Currency Dialog */}
      <Dialog
        open={editingCurrency !== undefined}
        onOpenChange={(open) => !open && onClose()}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {editingCurrency ? "Edit currency" : "Add a currency"}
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
                  Code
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
                  placeholder="USD, GBP"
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
                  placeholder="$, £, kr"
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
                Name
              </label>
              <Input
                id="currency-name"
                value={currencyForm.name}
                onChange={(e) =>
                  setCurrencyForm({ ...currencyForm, name: e.target.value })
                }
                placeholder="US dollar"
              />
            </div>
            <div>
              <label
                htmlFor="currency-exchange-rate"
                className="text-sm font-medium text-foreground mb-2 block"
              >
                Rate to EUR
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
              onClick={onClose}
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
              {editingCurrency ? "Save" : "Add currency"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
