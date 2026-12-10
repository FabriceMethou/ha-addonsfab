import { formatDate } from "../../lib/utils";
import { Card, Switch } from "../shadcn";
import { useSaveSetting, useSettings } from "./shared";

/** The daily refresh of investment prices, on or off. */
export default function PriceRefreshCard() {
  const { data: settings } = useSettings();
  const save = useSaveSetting();
  return (
    <>
      {/* Daily price refresh */}
      <Card className="p-5 rounded-xl border border-border bg-card/70">
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-lg font-semibold text-foreground"><label htmlFor="auto-prices">
              Refresh investment prices every day
            </label></h2>
            <p className="text-sm text-foreground-muted">
              Fetches a price once a day and keeps it in the price history behind
              past values. This sends the symbols of your holdings to Yahoo
              Finance. Turned off, prices only change when you update them.
              {settings?.last_price_refresh &&
                ` Last refresh: ${formatDate(settings.last_price_refresh)}.`}
            </p>
          </div>
          <Switch
            id="auto-prices"
            checked={!!settings?.auto_refresh_prices}
            onChange={(checked) =>
              save.mutate({
                key: "auto_refresh_prices",
                value: checked,
              })
            }
          />
        </div>
      </Card>
    </>
  );
}
