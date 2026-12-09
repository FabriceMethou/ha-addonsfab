import { format } from "date-fns";
import { formatCurrency as formatCurrencyUtil } from "../../lib/utils";
import { Button, Tabs, TabsList, TabsTrigger } from "../shadcn";
import { X } from "lucide-react";

const FLOW_TITLES: Record<string, string> = {
  income: "Counted as income in Monthly Income",
  expense: "Counted as expenses in Monthly Expenses",
  savings: "Behind Monthly Savings: income − expenses",
  invested: "Counted in Monthly Invested",
  investment_transfers: "Sent towards investments, not counted in Monthly Invested",
  loan_repaid: "Paid back on loans: not spending, what you owe went down",
};

export default function FlowBanner({
  flow,
  startDate,
  endDate,
  count,
  totalAmount,
  totalIncome,
  totalExpense,
  currency,
  investedCard,
  onFlowChange,
  onClear,
}: {
  flow: string;
  startDate: string;
  endDate: string;
  count?: number;
  totalAmount?: number;
  totalIncome?: number;
  totalExpense?: number;
  currency: string;
  investedCard?: {
    total_invested: number;
    buy_count: number;
    transfer_count: number;
    unlinked_buy_count: number;
  };
  onFlowChange: (flow: string) => void;
  onClear: () => void;
}) {
  const period =
    startDate && endDate && startDate.slice(0, 7) === endDate.slice(0, 7)
      ? format(new Date(`${startDate}T00:00:00`), "MMMM yyyy")
      : [startDate, endDate].filter(Boolean).join(" – ");
  const money = (amount: number) => formatCurrencyUtil(amount, currency);
  const transactions = count === undefined ? "…" : `${count} transaction${count !== 1 ? "s" : ""}`;

  let detail: string;
  if (flow === "invested") {
    detail = investedCard
      ? `${investedCard.buy_count} buy${investedCard.buy_count !== 1 ? "s" : ""} (fees and tax included)` +
        ` + ${investedCard.transfer_count} transfer${investedCard.transfer_count !== 1 ? "s" : ""} into accounts without holdings` +
        ` · ${money(investedCard.total_invested)}` +
        (investedCard.unlinked_buy_count
          ? ` · ${investedCard.unlinked_buy_count} counted but not listed here (no cash transaction)`
          : "")
      : "…";
  } else if (totalAmount === undefined) {
    detail = transactions;
  } else if (flow === "savings" && totalIncome !== undefined && totalExpense !== undefined) {
    detail = `${transactions} · ${money(totalIncome)} − ${money(totalExpense)} = ${money(totalAmount)}`;
  } else if (flow === "income") {
    detail = `${transactions} · ${money(totalAmount)}`;
  } else if (flow === "expense") {
    // Spending is negative in the ledger. Signed, so a month with more refunded
    // than spent reads the same here as on the card that links to this page.
    detail = `${transactions} · ${money(0 - totalAmount)}`;
  } else {
    detail = `${transactions} · ${money(Math.abs(totalAmount))}`;
  }

  const investmentView = flow === "invested" || flow === "investment_transfers";

  return (
    <div className="flex flex-col sm:flex-row sm:items-center gap-3 p-4 rounded-lg bg-primary/10 border border-primary/20">
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium text-foreground">
          {FLOW_TITLES[flow] ?? flow}
          {period && <span className="text-foreground-muted">, {period}</span>}
        </p>
        <p className="text-xs text-foreground-muted mt-0.5">{detail}</p>
      </div>
      {investmentView && (
        <Tabs value={flow} onValueChange={(value) => onFlowChange(String(value))}>
          <TabsList>
            <TabsTrigger value="invested">Counted</TabsTrigger>
            <TabsTrigger value="investment_transfers">Transfers not counted</TabsTrigger>
          </TabsList>
        </Tabs>
      )}
      <Button variant="ghost" size="sm" onClick={onClear} aria-label="Clear this filter">
        <X className="w-4 h-4" />
      </Button>
    </div>
  );
}
