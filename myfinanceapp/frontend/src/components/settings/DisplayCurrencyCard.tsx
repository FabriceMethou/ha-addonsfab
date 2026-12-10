import { useEffect, useState } from "react";
import { Card, Button, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../shadcn";
import { useToast } from "../../contexts/ToastContext";
import { useAllCurrencies, useSaveSetting, useSettings } from "./shared";

/** The currency every total is shown in. */
export default function DisplayCurrencyCard() {
  const toast = useToast();
  const { data: settings } = useSettings();
  const { data: currenciesData = [] } = useAllCurrencies();
  const save = useSaveSetting("Failed to update display currency");
  const [displayCurrency, setDisplayCurrency] = useState("EUR");
  useEffect(() => {
    if (settings?.display_currency) setDisplayCurrency(settings.display_currency);
  }, [settings]);
  return (
    <Card className="p-5 rounded-xl border border-border bg-card/70">
      <h2 className="text-lg font-semibold text-foreground mb-1">Display currency</h2>
      <p className="text-sm text-foreground-muted mb-4">
        Totals on the dashboard and in reports are converted to this currency.
      </p>
      <div className="flex items-end gap-3">
        <div className="flex-1 max-w-sm">
          <label htmlFor="display-currency" className="text-sm font-medium text-foreground mb-2 block">
            Currency
          </label>
          <Select value={displayCurrency || undefined} onValueChange={setDisplayCurrency}>
            <SelectTrigger id="display-currency">
              <SelectValue placeholder="Choose the currency" />
            </SelectTrigger>
            <SelectContent>
              {currenciesData
                .filter((c: any) => c.is_active)
                .map((currency: any) => (
                  <SelectItem key={currency.code} value={currency.code}>
                    {currency.code} - {currency.name}
                    {currency.symbol ? ` (${currency.symbol})` : ""}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
        </div>
        <Button
          onClick={() =>
            save.mutate(
              { key: "display_currency", value: displayCurrency },
              { onSuccess: () => toast.success("Display currency updated successfully!") },
            )
          }
          disabled={
            save.isPending ||
            displayCurrency === settings?.display_currency
          }
        >
          {save.isPending ? "Saving…" : "Save"}
        </Button>
      </div>
    </Card>
  );
}
