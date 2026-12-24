import { TransactionNote } from "../NoteEditor";
import { occasionLabel } from "../../lib/occasions";
import { Link } from "react-router-dom";
import { WorkCost } from "../WorkCost";
import { Button, Badge } from "../shadcn";
import { CopyPlus, Edit2, Trash2, RotateCcw, Landmark } from "lucide-react";
import { expenseLabel } from "../Refunds";
import { formatCurrency, formatTransactionDate } from "./format";

// Rows written by a loan payment change only from their own page: the server
// refuses the rest, because the two would stop matching. A trade's rows are
// edited and deleted here, as the whole trade (trade_id).
export const LINKED_ROWS: Record<
  string,
  { badge: string; text: string; link: string; page: string }
> = {
  loan_payment: {
    badge: "Loan payment",
    text: "Part of a loan payment.",
    link: "Correct it under Debts › Payment History",
    page: "/debts",
  },
};

/** A line opened in the list: every detail, and what can be done with it. */
export default function LineDetails({
  transaction, amountColor, amountDisplay, amountSign, isIncome, isTransfer,
  onEdit, onAddAgain, onDelete, onTurnIntoRefund, onTurnIntoLoan, onRecordRefund,
}: {
  transaction: any;
  amountColor: string;
  amountDisplay: string;
  amountSign: string;
  isIncome: boolean;
  isTransfer: boolean;
  onEdit: (t: any) => void;
  /** Not given for a line that cannot be added again. */
  onAddAgain?: (t: any) => void;
  onDelete: (t: any) => void;
  onTurnIntoRefund: (t: any) => void;
  onTurnIntoLoan: (t: any) => void;
  onRecordRefund: (t: any) => void;
}) {
  return (
        <div className="border-t border-border px-4 py-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-4">
            <div>
              <p className="text-xs text-foreground-muted mb-1">Date</p>
              <p className="text-sm font-medium text-foreground">
                {formatTransactionDate(transaction.date)}
              </p>
            </div>
            <div>
              <p className="text-xs text-foreground-muted mb-1">
                Amount
              </p>
              <p className={`text-sm font-semibold tabular-nums ${amountColor}`}>
                {amountSign}
                {amountDisplay}
              </p>
              {transaction.category === "expense" && transaction.amount < 0 && (
                <WorkCost
                  amount={transaction.amount}
                  currency={transaction.account_currency}
                  ownerId={transaction.effective_owner_id}
                  className="block text-xs text-foreground-muted mt-0.5"
                />
              )}
            </div>
            <div>
              <p className="text-xs text-foreground-muted mb-1">
                Account
              </p>
              <p className="text-sm font-medium text-foreground">
                {transaction.account_name} - {transaction.bank_name}
              </p>
            </div>
            <div>
              <p className="text-xs text-foreground-muted mb-1">
                Category
              </p>
              <div className="flex gap-1 flex-wrap">
                <Badge variant="default" size="sm">
                  {transaction.type_name}
                </Badge>
                {transaction.subtype_name && (
                  <Badge variant="outline" size="sm">
                    {transaction.subtype_name}
                  </Badge>
                )}
              </div>
            </div>
            {transaction.destinataire && (
              <div>
                <p className="text-xs text-foreground-muted mb-1">
                  Recipient
                </p>
                <p className="text-sm font-medium text-foreground">
                  {transaction.destinataire}
                </p>
              </div>
            )}
            <div className="sm:col-span-2">
              <p className="text-xs text-foreground-muted mb-1">Note</p>
              <TransactionNote transaction={transaction} className="font-medium" />
            </div>
            {occasionLabel(transaction.occasion) && (
              <div>
                <p className="text-xs text-foreground-muted mb-1">What it was for</p>
                <Badge variant="secondary" size="sm">{occasionLabel(transaction.occasion)}</Badge>
              </div>
            )}
            {transaction.transfer_account_name && (
              <>
                <div>
                  <p className="text-xs text-foreground-muted mb-1">
                    {isTransfer && isIncome
                      ? "Transfer From"
                      : "Transfer To"}
                  </p>
                  <p className="text-sm font-medium text-foreground">
                    {transaction.transfer_account_name} -{" "}
                    {transaction.transfer_bank_name || ""}
                  </p>
                </div>
                {transaction.transfer_amount && (
                  <div>
                    <p className="text-xs text-foreground-muted mb-1">
                      Transfer Amount
                    </p>
                    <p className="text-sm font-medium text-foreground">
                      {formatCurrency(
                        transaction.transfer_amount,
                        transaction.transfer_currency || "EUR",
                      )}
                    </p>
                  </div>
                )}
              </>
            )}
            {transaction.due_date && (
              <div>
                <p className="text-xs text-foreground-muted mb-1">
                  Due Date
                </p>
                <p className="text-sm font-medium text-foreground">
                  {formatTransactionDate(transaction.due_date)}
                </p>
              </div>
            )}
            {transaction.tags && (
              <div className="sm:col-span-2">
                <p className="text-xs text-foreground-muted mb-1">
                  Tags
                </p>
                <div className="flex gap-1 flex-wrap">
                  {transaction.tags
                    .split(",")
                    .map((tag: string, idx: number) => (
                      <Badge key={idx} variant="info" size="sm">
                        {tag.trim()}
                      </Badge>
                    ))}
                </div>
              </div>
            )}
          </div>

          {/* Refund link, either side */}
          {transaction.refund_of && (
            <p className="text-sm text-foreground-muted mb-3">
              Refund of:{" "}
              <span className="text-foreground">
                {expenseLabel(transaction.refund_of)}
              </span>
            </p>
          )}
          {transaction.refunded_amount > 0 && (
            <p className="text-sm text-foreground-muted mb-3">
              Refunded{" "}
              <span className="text-foreground">
                {formatCurrency(
                  transaction.refunded_amount,
                  transaction.account_currency || "EUR",
                )}
              </span>{" "}
              of{" "}
              {formatCurrency(
                transaction.amount,
                transaction.account_currency || "EUR",
              )}{" "}
              ({transaction.refund_count} refund
              {transaction.refund_count !== 1 ? "s" : ""})
            </p>
          )}

          {/* Actions */}
          {LINKED_ROWS[transaction.origin] ? (
            <p className="pt-3 border-t border-border text-sm text-foreground-muted">
              {LINKED_ROWS[transaction.origin].text}{" "}
              <Link
                to={LINKED_ROWS[transaction.origin].page}
                className="text-primary underline"
              >
                {LINKED_ROWS[transaction.origin].link}
              </Link>
            </p>
          ) : (
          <div className="flex flex-wrap gap-2 pt-3 border-t border-border">
            <Button
              size="sm"
              variant="outline"
              onClick={() => onEdit(transaction)}
              title={
                transaction.transfer_side === "receiving"
                  ? `Opens the transfer as entered from ${transaction.transfer_account_name}`
                  : undefined
              }
            >
              <Edit2 className="w-4 h-4 mr-2" />
              {transaction.transfer_side === "receiving"
                ? "Edit transfer"
                : transaction.origin === "trade"
                  ? "Edit trade"
                  : "Edit"}
            </Button>
            {onAddAgain && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => onAddAgain(transaction)}
                title="A new line like this one, dated today"
              >
                <CopyPlus className="w-4 h-4 mr-2" />
                Add again
              </Button>
            )}
            <Button
              size="sm"
              variant="outline"
              className="text-error border-error hover:bg-error/10"
              onClick={() => onDelete(transaction)}
            >
              <Trash2 className="w-4 h-4 mr-2" />
              Delete
            </Button>
            {transaction.category === "income" &&
              transaction.amount > 0 &&
              !transaction.refund_of &&
              !transaction.origin && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => onTurnIntoRefund(transaction)}
                  title="Money paid back on an expense, filed as income: make it a refund of that expense"
                >
                  <RotateCcw className="w-4 h-4 mr-2" />
                  Turn into a refund
                </Button>
              )}
            {/* Any ordinary money coming in, whatever its category (2.67.0):
                the server takes the same ones. */}
            {transaction.amount > 0 &&
              !transaction.refund_of &&
              !transaction.origin &&
              !String(transaction.subtype_name || "").endsWith("(received)") && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => onTurnIntoLoan(transaction)}
                  title="Money lent to you: make it money received from the loan. Its recipient stays"
                >
                  <Landmark className="w-4 h-4 mr-2" />
                  Turn into: Loan received
                </Button>
              )}
            {transaction.category === "expense" &&
              transaction.amount < 0 &&
              !transaction.refund_of &&
              (transaction.refunded_amount || 0) <
                Math.abs(transaction.amount) - 0.005 && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => onRecordRefund(transaction)}
                >
                  <RotateCcw className="w-4 h-4 mr-2" />
                  Record refund
                </Button>
              )}
          </div>
          )}
        </div>
  );
}
