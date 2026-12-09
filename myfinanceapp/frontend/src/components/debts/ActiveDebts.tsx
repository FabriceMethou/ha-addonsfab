import { Plus, Pencil, Trash2, CreditCard, Wallet, ExternalLink, Calendar } from "lucide-react";
import { Button, Card, Badge, Progress, Accordion, AccordionItem, AccordionTrigger, AccordionContent } from "../shadcn";
import DebtPayments from "../DebtPayments";
import { format, parseISO } from "date-fns";

/** Moved out of the page unchanged; every prop is the page's own. */
export default function ActiveDebts(props: any) {
  const { resetDebtForm, resetPaymentForm, accountsData, activeDebts, calculatePayoffTimeline, defaultPaymentValues, formatCurrency, getStatusBadgeVariant, handleEdit, navigate, setDebtDialog, setDeleteConfirm, setEditingDebt, setPaymentDialog, setScheduleDialog, setSelectedDebt, showInactive } = props;
  return (
    <>
      {activeDebts && activeDebts.length > 0 ? (
        <>
          <h2 className="text-lg font-semibold text-foreground">
            Active Debts
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {activeDebts.map((debt: any) => {
              const progress =
                debt.original_amount > 0
                  ? ((debt.original_amount - debt.current_balance) /
                      debt.original_amount) *
                    100
                  : 0;

              return (
                <Card
                  key={debt.id}
                  className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm"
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
                    <div className="flex items-center gap-2">
                      <Badge
                        variant={getStatusBadgeVariant(debt.status)}
                        size="sm"
                      >
                        {debt.status.replace("_", " ")}
                      </Badge>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleEdit(debt)}
                      >
                        <Pencil className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setDeleteConfirm(debt)}
                        className="text-error hover:text-error"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-4 mb-4">
                    <div>
                      <span className="text-xs text-foreground-muted">
                        Current Balance
                      </span>
                      <p className="text-lg font-bold text-error">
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

                  {/* Linked Account */}
                  {debt.account_id &&
                    (() => {
                      const linkedAccount = accountsData?.find(
                        (a: any) => a.id === debt.account_id,
                      );
                      if (linkedAccount) {
                        return (
                          <div className="mb-4 p-2 rounded-lg bg-surface flex items-center justify-between">
                            <span className="text-xs text-foreground-muted">
                              Linked Account:
                            </span>
                            <button
                              onClick={() => navigate("/accounts")}
                              className="flex items-center gap-1 text-sm font-medium text-primary hover:underline"
                            >
                              {linkedAccount.bank_name} -{" "}
                              {linkedAccount.account_type}
                              <ExternalLink className="h-3 w-3" />
                            </button>
                          </div>
                        );
                      }
                      return null;
                    })()}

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
                      variant={
                        progress >= 75
                          ? "success"
                          : progress >= 50
                            ? "info"
                            : "warning"
                      }
                      className="h-2"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-4 mb-4">
                    {debt.interest_rate > 0 && (
                      <div>
                        <span className="text-xs text-foreground-muted">
                          Interest Rate
                        </span>
                        <p className="text-sm font-semibold">
                          {debt.interest_rate}%
                        </p>
                      </div>
                    )}
                    {debt.minimum_payment > 0 && (
                      <div>
                        <span className="text-xs text-foreground-muted">
                          Min. Payment
                        </span>
                        <p className="text-sm font-semibold">
                          {formatCurrency(debt.minimum_payment, debt.currency)}
                        </p>
                      </div>
                    )}
                    {debt.due_date && (
                      <div>
                        <span className="text-xs text-foreground-muted">
                          Due Date
                        </span>
                        <p className="text-sm font-semibold">
                          {format(parseISO(debt.due_date), "MMM dd, yyyy")}
                        </p>
                      </div>
                    )}
                  </div>

                  {/* Payoff Timeline */}
                  {(() => {
                    const timeline = calculatePayoffTimeline(debt);
                    if (timeline.months && timeline.payoffDate) {
                      const years = Math.floor(timeline.months / 12);
                      const remainingMonths = timeline.months % 12;
                      const timeDisplay =
                        years > 0
                          ? `${years}y ${remainingMonths}m`
                          : `${remainingMonths} months`;

                      return (
                        <div className="mb-4 p-3 rounded-lg bg-surface border-l-4 border-info">
                          <div className="grid grid-cols-2 gap-4">
                            <div>
                              <span className="text-xs text-foreground-muted">
                                Payments Left
                              </span>
                              <p className="text-lg font-bold text-info">
                                {timeline.months}{" "}
                                {timeline.months === 1 ? "payment" : "payments"}
                              </p>
                              <p className="text-xs text-foreground-muted mt-0.5">
                                ({timeDisplay})
                              </p>
                            </div>
                            <div>
                              <span className="text-xs text-foreground-muted">
                                Final Payment
                              </span>
                              <p className="text-lg font-bold text-success">
                                {format(timeline.payoffDate, "MMM dd, yyyy")}
                              </p>
                              <p className="text-xs text-foreground-muted mt-0.5">
                                {format(timeline.payoffDate, "EEEE")}
                              </p>
                            </div>
                            {timeline.totalInterest > 0 && (
                              <div className="col-span-2 pt-2 border-t border-border">
                                <span className="text-xs text-foreground-muted">
                                  Total Interest to Pay:
                                </span>
                                <span className="text-xs font-semibold text-warning ml-2">
                                  {formatCurrency(
                                    timeline.totalInterest,
                                    debt.currency,
                                  )}
                                </span>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    }
                    return null;
                  })()}

                  <div className="flex justify-end gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setSelectedDebt(debt);
                        setScheduleDialog(true);
                      }}
                    >
                      <Calendar className="h-4 w-4 mr-2" />
                      View Schedule
                    </Button>
                    <Button
                      size="sm"
                      onClick={() => {
                        setSelectedDebt(debt);
                        resetPaymentForm(defaultPaymentValues);
                        setPaymentDialog(true);
                      }}
                      disabled={debt.status === "paid_off"}
                    >
                      <Wallet className="h-4 w-4 mr-2" />
                      Add Payment
                    </Button>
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
      ) : (
        !showInactive && (
          <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
            <div className="flex flex-col items-center justify-center min-h-[300px]">
              <CreditCard className="h-20 w-20 text-foreground-muted mb-4 opacity-50" />
              <h2 className="text-xl font-semibold text-foreground-muted mb-2">
                No Active Debts
              </h2>
              <p className="text-sm text-foreground-muted mb-6">
                Add your first debt to start tracking payments
              </p>
              <Button
                onClick={() => {
                  setEditingDebt(null);
                  resetDebtForm();
                  setDebtDialog(true);
                }}
              >
                <Plus className="h-4 w-4 mr-2" />
                Add Debt
              </Button>
            </div>
          </Card>
        )
      )}
    </>
  );
}
