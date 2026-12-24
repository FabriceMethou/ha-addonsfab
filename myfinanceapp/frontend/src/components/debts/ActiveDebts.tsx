import { Pencil, Trash2, CreditCard, ExternalLink } from "lucide-react";
import { Button, Card, Progress, Accordion, AccordionItem, AccordionTrigger, AccordionContent } from "../shadcn";
import EmptyState from "../EmptyState";
import DebtPayments from "../DebtPayments";
import { format } from "date-fns";
import { formatDate } from "../../lib/utils";
import { parseISO } from "date-fns";
import { useNavigate } from "react-router-dom";
import { formatCurrency } from "../../lib/utils";
import { useAccounts } from "../../hooks/useLists";

/** "3 years 2 months", "5 months": how long until the last payment. */
function duration(months: number) {
  const y = Math.floor(months / 12);
  const m = months % 12;
  const part = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
  if (y === 0) return part(m, "month");
  return m === 0 ? part(y, "year") : `${part(y, "year")} ${part(m, "month")}`;
}

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-foreground-muted">{label}</dt>
      <dd className="text-sm font-medium text-foreground tabular-nums">{children}</dd>
    </div>
  );
}

// When each loan ends comes from its schedule on the server.
const calculatePayoffTimeline = (debt: any) =>
  debt.payoff
    ? {
        months: debt.payoff.months as number,
        payoffDate: parseISO(debt.payoff.payoff_date),
        totalInterest: debt.payoff.total_interest as number,
      }
    : { months: null, payoffDate: null, totalInterest: 0 };

/** The loans still being paid, one card each. */
export default function ActiveDebts({
  activeDebts,
  showInactive,
  onAdd,
  onEdit,
  onDelete,
  onPay,
  onSchedule,
}: {
  activeDebts: any[];
  showInactive: boolean;
  onAdd: () => void;
  onEdit: (debt: any) => void;
  onDelete: (debt: any) => void;
  onPay: (debt: any) => void;
  onSchedule: (debt: any) => void;
}) {
  const navigate = useNavigate();
  const { data: accountsData } = useAccounts();
  return (
    <>
      {activeDebts && activeDebts.length > 0 ? (
        <section aria-labelledby="active-debts">
          <h2 id="active-debts" className="text-lg font-semibold text-foreground mb-3">
            Loans being paid
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {activeDebts.map((debt: any) => {
              const progress =
                debt.original_amount > 0
                  ? ((debt.original_amount - debt.current_balance) /
                      debt.original_amount) *
                    100
                  : 0;
              const linkedAccount = debt.account_id
                ? accountsData?.find((a: any) => a.id === debt.account_id)
                : undefined;
              const timeline = calculatePayoffTimeline(debt);

              return (
                <Card
                  key={debt.id}
                  className="p-5 rounded-xl border border-border bg-card/70"
                >
                  <div className="flex justify-between items-start gap-2 mb-4">
                    <div className="flex-1 min-w-0">
                      <h3 className="text-base font-semibold text-foreground">
                        {debt.creditor}
                      </h3>
                      {debt.notes && (
                        <p className="text-sm text-foreground-muted mt-1">
                          {debt.notes}
                        </p>
                      )}
                      {debt.status !== "active" && (
                        <p className="text-xs text-foreground-muted mt-1">
                          {debt.status === "paid_off" ? "Paid off" : debt.status === "defaulted" ? "Defaulted" : debt.status.replace("_", " ")}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center -mr-2 -mt-2">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-10 w-10"
                        aria-label={`Edit ${debt.creditor}`}
                        onClick={() => onEdit(debt)}
                      >
                        <Pencil className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-10 w-10 text-foreground-muted hover:text-error"
                        aria-label={`Delete ${debt.creditor}`}
                        onClick={() => onDelete(debt)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-4 mb-4">
                    <div>
                      <p className="text-xs text-foreground-muted">Still owed</p>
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

                  <div className="mb-4">
                    <Progress value={Math.min(progress, 100)} className="h-2" />
                    <p className="text-xs text-foreground-muted mt-1 tabular-nums">
                      {progress.toFixed(1)}% paid off
                    </p>
                  </div>

                  {/* Money received from it ("Loan received" lines) */}
                  <p className="text-xs text-foreground-muted mb-4 tabular-nums">
                    Received {formatCurrency(debt.received || 0, debt.currency)} of{" "}
                    {formatCurrency(debt.original_amount, debt.currency)}
                    {!(debt.received > 0) &&
                      ". Record it with Add transaction › Loan received"}
                  </p>

                  <dl className="grid grid-cols-2 gap-4 mb-4">
                    {linkedAccount && (
                      <div className="col-span-2">
                        <dt className="text-xs text-foreground-muted">Paid from</dt>
                        <dd>
                          <button
                            onClick={() => navigate("/accounts")}
                            className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
                          >
                            {linkedAccount.name}
                            {linkedAccount.bank_name && ` - ${linkedAccount.bank_name}`}
                            <ExternalLink className="h-3 w-3" aria-hidden />
                          </button>
                        </dd>
                      </div>
                    )}
                    {debt.interest_rate > 0 && (
                      <Detail label="Interest rate">{debt.interest_rate}%</Detail>
                    )}
                    {debt.minimum_payment > 0 && (
                      <Detail label="Monthly payment">
                        {formatCurrency(debt.minimum_payment, debt.currency)}
                      </Detail>
                    )}
                    {debt.due_date && (
                      <Detail label="Next due">{formatDate(debt.due_date)}</Detail>
                    )}
                    {timeline.months != null && timeline.months > 0 && timeline.payoffDate && (
                      <>
                        <Detail label="Payments left">
                          {timeline.months} ({duration(timeline.months)})
                        </Detail>
                        <Detail label="Last payment">
                          {format(timeline.payoffDate, "d MMM yyyy")}
                        </Detail>
                        {timeline.totalInterest > 0 && (
                          <Detail label="Interest still to pay">
                            {formatCurrency(timeline.totalInterest, debt.currency)}
                          </Detail>
                        )}
                      </>
                    )}
                  </dl>

                  <div className="flex justify-end gap-2">
                    <Button
                      variant="outline"
                      onClick={() => onSchedule(debt)}
                    >
                      View schedule
                    </Button>
                    <Button
                      onClick={() => onPay(debt)}
                      disabled={debt.status === "paid_off"}
                    >
                      Add payment
                    </Button>
                  </div>

                  <Accordion className="mt-4">
                    <AccordionItem className="border-0 bg-transparent">
                      <AccordionTrigger className="px-0 py-2 hover:bg-transparent">
                        <span className="text-sm text-foreground-muted">
                          Payment history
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
        </section>
      ) : (
        !showInactive && (
          <Card className="rounded-xl border border-border bg-card/70">
            <EmptyState
              icon={CreditCard}
              title="No loans to pay"
              description="Add a loan to follow what is left to pay and when it ends"
              action={{
                label: "Add debt",
                onClick: () => onAdd(),
              }}
            />
          </Card>
        )
      )}
    </>
  );
}
