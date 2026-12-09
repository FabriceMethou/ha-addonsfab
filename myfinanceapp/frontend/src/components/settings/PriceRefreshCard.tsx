import { formatDate } from "../../lib/utils";
import { Card, Switch } from "../shadcn";

/** Moved out of the page unchanged; every prop is the page's own. */
export default function PriceRefreshCard(props: any) {
  const { settings, updateDebugSettingMutation } = props;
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
              {(settings as any)?.last_price_refresh &&
                ` Last refresh: ${formatDate((settings as any).last_price_refresh)}.`}
            </p>
          </div>
          <Switch
            id="auto-prices"
            checked={!!(settings as any)?.auto_refresh_prices}
            onChange={(checked) =>
              updateDebugSettingMutation.mutate({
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
