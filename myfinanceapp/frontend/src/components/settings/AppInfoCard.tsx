import { Card } from "../shadcn";
import { version } from "../../../package.json";

/** Which version is running: the same number as the add-on's. */
export default function AppInfoCard() {
  return (
    <Card className="p-5 rounded-xl border border-border bg-card/70">
      <h2 className="text-lg font-semibold text-foreground mb-1">About</h2>
      <p className="text-sm text-foreground-muted">
        MyFinance <span className="tabular-nums text-foreground">{version}</span>, on SQLite
      </p>
    </Card>
  );
}
