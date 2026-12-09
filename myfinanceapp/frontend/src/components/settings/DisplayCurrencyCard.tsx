import { Card, Button } from "../shadcn";
import { Save, Euro } from "lucide-react";

/** Moved out of the page unchanged; every prop is the page's own. */
export default function DisplayCurrencyCard(props: any) {
  const { currenciesData, displayCurrency, setDisplayCurrency, settings, updateDisplayCurrencyMutation } = props;
  return (
    <>
      {/* Display Currency Preference */}
      <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
        <div className="flex items-center gap-2 mb-4">
          <Euro className="w-5 h-5 text-primary" />
          <h2 className="text-lg font-semibold text-foreground">
            Display Currency
          </h2>
        </div>
        <div className="border-t border-border pt-4">
          <p className="text-sm text-foreground-muted mb-4">
            Select the currency to use for displaying all amounts in the
            dashboard and reports. All amounts will be automatically converted
            from their original currency to your selected display currency.
          </p>
          <div className="flex items-center gap-4">
            <div className="flex-1">
              <label
                htmlFor="display-currency"
                className="text-sm font-medium text-foreground mb-2 block"
              >
                Display Currency
              </label>
              <select
                id="display-currency"
                value={displayCurrency}
                onChange={(e) => setDisplayCurrency(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-surface border border-border text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
              >
                {currenciesData
                  .filter((c: any) => c.is_active)
                  .map((currency: any) => (
                    <option
                      key={currency.code}
                      value={currency.code}
                      className="bg-surface text-foreground"
                    >
                      {currency.code} - {currency.name}{" "}
                      {currency.symbol ? `(${currency.symbol})` : ""}
                    </option>
                  ))}
              </select>
            </div>
            <div className="pt-7">
              <Button
                onClick={() =>
                  updateDisplayCurrencyMutation.mutate(displayCurrency)
                }
                disabled={
                  updateDisplayCurrencyMutation.isPending ||
                  displayCurrency === (settings as any)?.display_currency
                }
              >
                <Save className="w-4 h-4 mr-2" />
                {updateDisplayCurrencyMutation.isPending ? "Saving..." : "Save"}
              </Button>
            </div>
          </div>
        </div>
      </Card>
    </>
  );
}
