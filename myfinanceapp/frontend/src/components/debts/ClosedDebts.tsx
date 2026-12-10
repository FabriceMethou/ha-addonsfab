import { Card, Accordion, AccordionItem, AccordionTrigger, AccordionContent } from "../shadcn";
import DebtPayments from "../DebtPayments";
import { formatCurrency } from "../../lib/utils";

/** Loans that are paid off or closed, shown when the toggle is on. */
export default function ClosedDebts({ inactiveDebts, showInactive }: { inactiveDebts: any[]; showInactive: boolean }) {
  if (!showInactive || !inactiveDebts?.length) return null;
  return (
    <section aria-labelledby="closed-debts">
      <h2 id="closed-debts" className="text-lg font-semibold text-foreground mb-3">
        Closed debts
      </h2>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {inactiveDebts.map((debt: any) => (
          <Card
            key={debt.id}
            className="p-5 rounded-xl border border-border bg-card/70"
          >
            <div className="mb-4">
              <h3 className="text-base font-semibold text-foreground">
                {debt.creditor}
              </h3>
              <p className="text-xs text-foreground-muted mt-1">
                {debt.current_balance <= 0 ? "Paid off" : "Closed"}
              </p>
              {debt.notes && (
                <p className="text-sm text-foreground-muted mt-1">{debt.notes}</p>
              )}
            </div>

            <div className="grid grid-cols-2 gap-4 mb-4">
              <div>
                <p className="text-xs text-foreground-muted">Left when closed</p>
                <p className="text-lg font-semibold tabular-nums text-foreground">
                  {formatCurrency(debt.current_balance, debt.currency)}
                </p>
              </div>
              <div>
                <p className="text-xs text-foreground-muted">Borrowed</p>
                <p className="text-lg font-semibold tabular-nums text-foreground">
                  {formatCurrency(debt.original_amount, debt.currency)}
                </p>
              </div>
            </div>
            {/* Money received from it ("Loan received" lines) */}
            <p className="text-xs text-foreground-muted tabular-nums">
              Received {formatCurrency(debt.received || 0, debt.currency)} of{" "}
              {formatCurrency(debt.original_amount, debt.currency)}
            </p>

            <Accordion className="mt-4">
              <AccordionItem className="border-0 bg-transparent">
                <AccordionTrigger className="px-0 py-2 hover:bg-transparent">
                  <span className="text-sm text-foreground-muted">Payment history</span>
                </AccordionTrigger>
                <AccordionContent className="px-0">
                  <DebtPayments debtId={debt.id} currency={debt.currency} />
                </AccordionContent>
              </AccordionItem>
            </Accordion>
          </Card>
        ))}
      </div>
    </section>
  );
}
