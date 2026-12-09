// Debts: helpers the page and its parts share.
import { useQuery } from "@tanstack/react-query";
import { Card, Spinner, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../shadcn";
import { debtsAPI } from "../../services/api";
import { formatCurrency as formatCurrencyUtil, formatDate } from "../../lib/utils";

// The loan's schedule, payment by payment
export function AmortizationSchedule({
  debtId,
  currency = "EUR",
}: {
  debtId: number | undefined;
  currency?: string;
}) {
  const {
    data: scheduleData,
    isLoading,
    error,
  } = useQuery({
    queryKey: ["debt-schedule", debtId],
    queryFn: async () => {
      if (!debtId) return null;
      const response = await debtsAPI.getSchedule(debtId);
      return response.data.schedule;
    },
    enabled: !!debtId,
  });

  const formatCurrency = (amount: number) => {
    return formatCurrencyUtil(amount, currency);
  };

  if (isLoading) {
    return (
      <div className="flex justify-center p-8">
        <Spinner />
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-4 rounded-lg bg-error/10 text-error border border-error/20">
        <p className="text-sm">
          Failed to load amortization schedule. Please try again.
        </p>
      </div>
    );
  }

  if (!scheduleData || scheduleData.length === 0) {
    return (
      <p className="text-sm text-foreground-muted text-center py-8">
        No payment schedule available
      </p>
    );
  }

  // Calculate totals
  const totalPayment = scheduleData.reduce(
    (sum: number, item: any) => sum + item.payment,
    0,
  );
  const totalPrincipal = scheduleData.reduce(
    (sum: number, item: any) => sum + item.principal,
    0,
  );
  const totalInterest = scheduleData.reduce(
    (sum: number, item: any) => sum + item.interest,
    0,
  );

  return (
    <div className="space-y-4">
      {/* Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card className="p-4 rounded-lg border border-border bg-card/50">
          <span className="text-xs text-foreground-muted">All payments</span>
          <p className="text-lg font-semibold tabular-nums text-foreground mt-1">
            {formatCurrency(totalPayment)}
          </p>
        </Card>
        <Card className="p-4 rounded-lg border border-border bg-card/50">
          <span className="text-xs text-foreground-muted">Paying back the loan</span>
          <p className="text-lg font-semibold tabular-nums text-foreground mt-1">
            {formatCurrency(totalPrincipal)}
          </p>
        </Card>
        <Card className="p-4 rounded-lg border border-border bg-card/50">
          <span className="text-xs text-foreground-muted">Interest</span>
          <p className="text-lg font-semibold tabular-nums text-foreground mt-1">
            {formatCurrency(totalInterest)}
          </p>
        </Card>
      </div>

      {/* Schedule Table */}
      <div className="rounded-lg border border-border overflow-hidden max-h-[500px] overflow-y-auto">
        <Table>
          <TableHeader className="sticky top-0 bg-surface z-10">
            <TableRow>
              <TableHead className="text-center">#</TableHead>
              <TableHead>Date</TableHead>
              <TableHead className="text-right">Payment</TableHead>
              <TableHead className="text-right">Principal</TableHead>
              <TableHead className="text-right">Interest</TableHead>
              <TableHead className="text-right">Balance</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {scheduleData.map((item: any) => (
              <TableRow key={item.payment_number}>
                <TableCell className="text-center text-sm text-foreground-muted">
                  {item.payment_number}
                </TableCell>
                <TableCell className="text-sm">
                  {formatDate(item.date)}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {formatCurrency(item.payment)}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {formatCurrency(item.principal)}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {formatCurrency(item.interest)}
                </TableCell>
                <TableCell className="text-right font-medium tabular-nums">
                  {formatCurrency(item.balance)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
