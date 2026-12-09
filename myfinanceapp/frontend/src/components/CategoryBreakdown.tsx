// Where the money went, by category, for the Reports page: a list from the
// largest to the smallest with a thin bar each (DESIGN.md: a share is a list
// with bars, the largest takes the accent). A row opens to its subcategories.
import { useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";

export interface CategorySlice {
  name: string;
  value: number;
  subcategories?: { name: string; value: number }[];
}

interface CategoryBreakdownProps {
  slices: CategorySlice[];
  /** Formats an amount (usually a currency formatter) */
  formatValue: (value: number) => string;
  /** Called when a category's name is clicked */
  onSelect?: (selection: { category: string }) => void;
  /** Message shown when there is nothing to list */
  emptyMessage?: string;
}

const share = (part: number, whole: number) =>
  whole > 0 ? `${((part / whole) * 100).toFixed(1)}%` : "";

export default function CategoryBreakdown({
  slices,
  formatValue,
  onSelect,
  emptyMessage = "Nothing spent in this period",
}: CategoryBreakdownProps) {
  const [open, setOpen] = useState<string | null>(null);
  const rows = slices.filter((s) => s.value > 0).sort((a, b) => b.value - a.value);
  const total = rows.reduce((sum, s) => sum + s.value, 0);

  if (!rows.length) {
    return <p className="py-8 text-center text-foreground-muted">{emptyMessage}</p>;
  }

  return (
    <ul className="divide-y divide-border">
      {rows.map((row, i) => {
        const subs = (row.subcategories ?? []).filter((s) => s.value > 0).sort((a, b) => b.value - a.value);
        const isOpen = open === row.name;
        return (
          <li key={row.name} className="py-2">
            <div className="flex items-center gap-2">
              {subs.length > 0 ? (
                <button
                  type="button"
                  onClick={() => setOpen(isOpen ? null : row.name)}
                  aria-expanded={isOpen}
                  aria-label={`${isOpen ? "Hide" : "Show"} the subcategories of ${row.name}`}
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md text-foreground-muted hover:bg-surface-hover"
                >
                  {isOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                </button>
              ) : (
                <span className="w-10 shrink-0" />
              )}
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-4">
                  {onSelect ? (
                    <button
                      type="button"
                      onClick={() => onSelect({ category: row.name })}
                      title="See its lines"
                      className="truncate text-left text-foreground hover:underline"
                    >
                      {row.name}
                    </button>
                  ) : (
                    <span className="truncate text-foreground">{row.name}</span>
                  )}
                  <span className="shrink-0 tabular-nums text-foreground">
                    {formatValue(row.value)}
                    <span className="ml-2 inline-block w-14 text-right text-sm text-foreground-muted">
                      {share(row.value, total)}
                    </span>
                  </span>
                </div>
                <div className="mt-1 h-1.5 rounded-full bg-border">
                  <div
                    className={`h-full rounded-full ${i === 0 ? "bg-primary" : "bg-foreground-subtle/50"}`}
                    style={{ width: `${total > 0 ? (row.value / total) * 100 : 0}%` }}
                  />
                </div>
              </div>
            </div>
            {isOpen && (
              <ul className="mt-2 space-y-1 pl-12 text-sm">
                {subs.map((sub) => (
                  <li key={sub.name} className="flex items-baseline justify-between gap-4">
                    <span className="truncate text-foreground-muted">{sub.name}</span>
                    <span className="shrink-0 tabular-nums text-foreground">
                      {formatValue(sub.value)}
                      <span className="ml-2 inline-block w-14 text-right text-foreground-muted">
                        {share(sub.value, row.value)}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </li>
        );
      })}
    </ul>
  );
}
