import { Card, Badge, Progress, Accordion, AccordionItem, AccordionTrigger, AccordionContent } from "../shadcn";
import DebtPayments from "../DebtPayments";

/** Moved out of the page unchanged; every prop is the page's own. */
export default function ClosedDebts(props: any) {
  const { formatCurrency, inactiveDebts, showInactive } = props;
  return (
    <>
      {showInactive && inactiveDebts && inactiveDebts.length > 0 && (
        <>
          <h2 className="text-lg font-semibold text-foreground mt-8">
            Closed/Paid Off Debts
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {inactiveDebts.map((debt: any) => {
              const progress =
                debt.original_amount > 0
                  ? ((debt.original_amount - debt.current_balance) /
                      debt.original_amount) *
                    100
                  : 0;

              return (
                <Card
                  key={debt.id}
                  className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm opacity-70"
                >
                  <div className="flex justify-between items-start mb-4">
                    <div className="flex-1">
                      <h3 className="text-lg font-semibold text-foreground">
                        {debt.creditor}
                      </h3>
                      {debt.notes && (
                        <p className="text-sm text-foreground-muted mt-1">
                          {debt.notes}
                        </p>
                      )}
                    </div>
                    <Badge
                      variant={
                        debt.current_balance <= 0 ? "success" : "outline"
                      }
                      size="sm"
                    >
                      {debt.current_balance <= 0 ? "PAID OFF" : "INACTIVE"}
                    </Badge>
                  </div>

                  <div className="grid grid-cols-2 gap-4 mb-4">
                    <div>
                      <span className="text-xs text-foreground-muted">
                        Final Balance
                      </span>
                      <p className="text-lg font-bold text-foreground">
                        {formatCurrency(debt.current_balance, debt.currency)}
                      </p>
                    </div>
                    <div>
                      <span className="text-xs text-foreground-muted">
                        Original Amount
                      </span>
                      <p className="text-lg font-bold text-foreground">
                        {formatCurrency(debt.original_amount, debt.currency)}
                      </p>
                    </div>
                  </div>
                  {/* Money received from it ("Loan received" lines) */}
                  <p className="text-xs text-foreground-muted mb-4">
                    Received: {formatCurrency(debt.received || 0, debt.currency)} of{" "}
                    {formatCurrency(debt.original_amount, debt.currency)}
                    {!(debt.received > 0) &&
                      " — record it with Add transaction › Loan received"}
                  </p>

                  <div className="mb-4">
                    <div className="flex justify-between mb-1">
                      <span className="text-xs text-foreground-muted">
                        Progress
                      </span>
                      <span className="text-xs font-semibold">
                        {progress.toFixed(1)}%
                      </span>
                    </div>
                    <Progress
                      value={Math.min(progress, 100)}
                      variant="success"
                      className="h-2"
                    />
                  </div>

                  {/* Payment History Accordion */}
                  <Accordion className="mt-4">
                    <AccordionItem className="border-0 bg-transparent">
                      <AccordionTrigger className="px-0 py-2 hover:bg-transparent">
                        <span className="text-sm text-foreground-muted">
                          Payment History
                        </span>
                      </AccordionTrigger>
                      <AccordionContent className="px-0">
                        <DebtPayments
                          debtId={debt.id}
                          currency={debt.currency}
                        />
                      </AccordionContent>
                    </AccordionItem>
                  </Accordion>
                </Card>
              );
            })}
          </div>
        </>
      )}
    </>
  );
}
