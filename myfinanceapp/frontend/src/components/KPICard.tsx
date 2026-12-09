import { TrendingUp, TrendingDown } from "lucide-react";
import Card from "./shadcn/Card";
import Spinner from "./shadcn/Spinner";

interface KPICardProps {
  title: string;
  value: string;
  change?: number;
  changeLabel?: string;
  /** A line under the value. */
  subtitle?: string;
  // shortcut: icon and iconColor are no longer drawn (2.54.0, DESIGN.md: a
  // figure, not a tile and a glow); drop them from each page in its review.
  icon?: React.ReactNode;
  iconColor?: string;
  loading?: boolean;
  /** The figure's colour, by the money rule (DESIGN.md); plain by default. */
  valueClassName?: string;
  /** If true, renders with primary-card styling (brighter, colored top border) */
  primary?: boolean;
  /** Extra tailwind classes */
  className?: string;
  /** Makes the whole card a button, e.g. to open what the figure is made of */
  onClick?: () => void;
  /** What the click does, shown on hover and read by screen readers */
  actionLabel?: string;
}

export default function KPICard({
  title,
  value,
  change,
  changeLabel,
  subtitle,
  loading,
  valueClassName = "text-foreground",
  primary = false,
  className = "",
  onClick,
  actionLabel,
}: KPICardProps) {
  const isPositive = change !== undefined && change > 0;
  const isNegative = change !== undefined && change < 0;

  const card = (
    <Card
      className={`p-4 sm:p-5 rounded-xl border bg-card/70 backdrop-blur-sm ${
        primary ? "border-t-2 border-border shadow-md" : "border-border"
      } ${onClick ? "h-full hover:border-primary/40" : ""} ${className}`}
    >
      <div>
        <div>
          <div className="flex items-start justify-between gap-2">
            <p className="text-sm text-foreground-muted mb-1">{title}</p>
            {change !== undefined && (
              <span
                className={`flex items-center gap-1 text-xs font-medium tabular-nums ${
                  isPositive ? "text-success" : isNegative ? "text-error" : "text-foreground-muted"
                }`}
              >
                {isPositive && <TrendingUp className="w-3 h-3" />}
                {isNegative && <TrendingDown className="w-3 h-3" />}
                {change > 0 ? "+" : ""}
                {change.toFixed(1)}%
              </span>
            )}
          </div>
          {loading ? (
            <div className="h-6 sm:h-8 flex items-center">
              <Spinner className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
          ) : (
            <p className={`text-xl sm:text-2xl font-semibold tabular-nums truncate ${valueClassName}`}>
              {value}
            </p>
          )}
          {subtitle && (
            <p className="text-xs text-foreground-muted mt-1 truncate" title={subtitle}>
              {subtitle}
            </p>
          )}
          {changeLabel && (
            <p className="text-xs text-foreground-muted mt-1">
              {changeLabel}
            </p>
          )}
        </div>
      </div>
    </Card>
  );

  if (!onClick) return card;

  return (
    <button
      type="button"
      onClick={onClick}
      title={actionLabel}
      className="block w-full h-full text-left rounded-xl cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      {card}
      {actionLabel && <span className="sr-only">{actionLabel}</span>}
    </button>
  );
}
