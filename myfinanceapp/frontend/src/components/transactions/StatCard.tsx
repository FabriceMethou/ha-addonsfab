import { Card, Spinner } from "../shadcn";

/** A figure above the list: its label and the amount, nothing else. */
export default function StatCard({
  title,
  value,
  valueClassName = "text-foreground",
  loading,
}: {
  title: string;
  value: string;
  /** The money colour (DESIGN.md): green for money in, red for a loss. */
  valueClassName?: string;
  loading?: boolean;
}) {
  return (
    <Card className="p-4 sm:p-5 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
      <p className="text-sm text-foreground-muted">{title}</p>
      {loading ? (
        <div className="h-8 flex items-center">
          <Spinner className="w-5 h-5" />
        </div>
      ) : (
        <p className={`mt-1 text-xl sm:text-2xl font-semibold tabular-nums truncate ${valueClassName}`}>
          {value}
        </p>
      )}
    </Card>
  );
}
