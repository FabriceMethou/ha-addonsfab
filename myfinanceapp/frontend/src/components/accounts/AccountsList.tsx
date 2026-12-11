import { formatDate } from "../../lib/utils";
import { Link } from "react-router-dom";
import { Card, Button, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../shadcn";
import { Plus, Edit2, Trash2, Wallet, CheckCircle, Coins, RefreshCw, ChevronDown, ChevronUp } from "lucide-react";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { accountsAPI, envelopesAPI } from "../../services/api";
import { useToast } from "../../contexts/ToastContext";
import { formatCurrency } from "../../lib/utils";
import { useIsMobile } from "../../hooks/useBreakpoint";
import { StatementValueDialog, statementNote, type StatementTarget } from "../StatementValueDialog";

/** The accounts, with their balance, goals and actions. */
export default function AccountsList({
  accountsData,
  onAdd,
  onEdit,
  onValidate,
  onDelete,
}: {
  accountsData: any[] | undefined;
  onAdd: () => void;
  onEdit: (account: any) => void;
  onValidate: (account: any) => void;
  onDelete: (account: any) => void;
}) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const isMobile = useIsMobile();
  const [expandedAccount, setExpandedAccount] = useState<number | null>(null);
  // A gold savings plan or similar: its value comes from the provider.
  const [statementTarget, setStatementTarget] =
    useState<StatementTarget | null>(null);
  const takesStatement = (account: any) =>
    account.account_type === "investment" && !account.has_holdings;
  const openStatement = (account: any) =>
    setStatementTarget({
      name: account.name,
      currency: account.currency,
      value: account.statement_value,
      date: account.statement_date,
      hint: 'The value your provider shows, e.g. Geiger\'s "Aktueller Rückkaufswert"',
      save: (value, date) => accountsAPI.setStatement(account.id, value, date),
    });
  const accountStatementNote = (account: any) =>
    account.statement_date
      ? statementNote({
          statement_date: account.statement_date,
          paid_since_statement: account.balance - account.statement_value,
          currency: account.currency,
        })
      : null;
  // What savings goals set aside on each account (2.42.0).
  const { data: goalAllocations } = useQuery({
    queryKey: ["envelope-allocations"],
    queryFn: async () =>
      (await envelopesAPI.getAllocationsByAccount()).data.accounts,
  });
  const goalNote = (account: any) => {
    const a = goalAllocations?.find((x: any) => x.account_id === account.id);
    if (!a || a.allocated <= 0.005) return null;
    return { reserved: a.allocated, free: a.available };
  };
  const recalculateBalancesMutation = useMutation({
    mutationFn: () => accountsAPI.recalculateBalances(),
    onSuccess: (response) => {
      queryClient.invalidateQueries({ queryKey: ["accounts"] });
      queryClient.invalidateQueries({ queryKey: ["accounts-summary"] });
      const { accounts_updated, transactions_processed } = response.data;
      toast.success(
        `Recalculated ${accounts_updated} account balance${accounts_updated !== 1 ? "s" : ""} from ${transactions_processed} transaction${transactions_processed !== 1 ? "s" : ""}.`,
      );
    },
    onError: (error: any) => {
      console.error("Failed to recalculate balances:", error);
      const errorMessage =
        error.response?.data?.detail || error.message || "Unknown error";
      toast.error(`Failed to recalculate balances: ${errorMessage}`);
    },
  });

  return (
    <>
      <div className="p-6">
        <div className="flex justify-end gap-2 mb-4">
          <Button
            variant="outline"
            onClick={() => recalculateBalancesMutation.mutate()}
            disabled={recalculateBalancesMutation.isPending}
          >
            <RefreshCw
              className={`w-4 h-4 mr-2 ${recalculateBalancesMutation.isPending ? "animate-spin" : ""}`}
            />
            {recalculateBalancesMutation.isPending
              ? "Recalculating…"
              : "Recalculate balances"}
          </Button>
          <Button
            onClick={onAdd}
          >
            <Plus className="w-4 h-4 mr-2" />
            Add account
          </Button>
        </div>

        {accountsData && accountsData.length > 0 ? (
          isMobile ? (
            /* Mobile: Card-based view */
            <div className="space-y-2">
              {accountsData.map((account: any) => {
                const isExpanded = expandedAccount === account.id;
                return (
                  <Card
                    key={account.id}
                    className={`rounded-xl overflow-hidden border border-border bg-card/50 backdrop-blur-sm transition-[color,background-color,border-color,box-shadow] ${isExpanded ? "ring-2 ring-primary/50" : ""}`}
                  >
                    <div
                      className="p-4 cursor-pointer hover:bg-surface-hover transition-colors"
                      onClick={() =>
                        setExpandedAccount(isExpanded ? null : account.id)
                      }
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <p className="font-medium text-foreground truncate">
                            {account.name || "-"}
                          </p>
                          <p className="text-xs text-foreground-muted">
                            {[account.bank_name, account.owner_name].filter(Boolean).join(" · ")}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 flex-shrink-0">
                          <span className={`font-semibold tabular-nums ${account.balance < 0 ? "text-error" : "text-foreground"}`}>
                            {formatCurrency(
                              account.balance,
                              account.currency,
                            )}
                          </span>
                          {isExpanded ? (
                            <ChevronUp className="w-4 h-4 text-foreground-muted" />
                          ) : (
                            <ChevronDown className="w-4 h-4 text-foreground-muted" />
                          )}
                        </div>
                      </div>
                    </div>
                    {isExpanded && (
                      <div className="border-t border-border px-4 py-3">
                        <div className="grid grid-cols-2 gap-3 mb-3">
                          <div>
                            <p className="text-xs text-foreground-muted">
                              Type
                            </p>
                            <p className="text-sm text-foreground">
                              {account.account_type ? account.account_type.charAt(0).toUpperCase() + account.account_type.slice(1) : "-"}
                            </p>
                          </div>
                          <div>
                            <p className="text-xs text-foreground-muted">
                              Currency
                            </p>
                            <p className="text-sm font-medium">
                              {account.currency}
                            </p>
                          </div>
                          <div>
                            <p className="text-xs text-foreground-muted">
                              Opened
                            </p>
                            <p className="text-sm">
                              {account.opening_date
                                ? formatDate(account.opening_date)
                                : "-"}
                            </p>
                          </div>
                          <div>
                            <p className="text-xs text-foreground-muted">
                              Last checked
                            </p>
                            <p className="text-sm">
                              {account.last_verified
                                ? formatDate(account.last_verified)
                                : "Never"}
                            </p>
                          </div>
                        </div>
                        {accountStatementNote(account) && (
                          <p className="text-xs text-foreground-muted mb-3">
                            {accountStatementNote(account)}
                          </p>
                        )}
                        <div className="flex gap-1 pt-2 border-t border-border">
                          {takesStatement(account) && (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => openStatement(account)}
                            >
                              <Coins className="w-4 h-4 mr-1 text-foreground-muted" />{" "}
                              Update value
                            </Button>
                          )}
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => onValidate(account)}
                          >
                            <CheckCircle className="w-4 h-4 mr-1 text-success" />{" "}
                            Check balance
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => onEdit(account)}
                          >
                            <Edit2 className="w-4 h-4 mr-1" /> Edit
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => onDelete(account)}
                          >
                            <Trash2 className="w-4 h-4 mr-1" />{" "}
                            Delete
                          </Button>
                        </div>
                      </div>
                    )}
                  </Card>
                );
              })}
            </div>
          ) : (
            /* Desktop: Table view */
            <div className="rounded-lg border border-border overflow-hidden">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Account</TableHead>
                    <TableHead>Bank</TableHead>
                    <TableHead>Owner</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead className="text-right">Balance</TableHead>
                    <TableHead>Currency</TableHead>
                    <TableHead>Opened</TableHead>
                    <TableHead title="The last balance check that agreed with your bank">Last checked</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {accountsData.map((account: any) => (
                    <TableRow key={account.id}>
                      <TableCell className="font-medium">
                        {account.name || "-"}
                      </TableCell>
                      <TableCell>{account.bank_name}</TableCell>
                      <TableCell>{account.owner_name}</TableCell>
                      <TableCell>
                        <span className="text-foreground-muted">
                          {account.account_type ? account.account_type.charAt(0).toUpperCase() + account.account_type.slice(1) : "-"}
                        </span>
                      </TableCell>
                      <TableCell className={`text-right font-semibold tabular-nums ${account.balance < 0 ? "text-error" : ""}`}>
                        {formatCurrency(account.balance, account.currency)}
                        {accountStatementNote(account) && (
                          <span className="block text-xs font-normal text-foreground-muted">
                            {accountStatementNote(account)}
                          </span>
                        )}
                        {goalNote(account) && (
                          <Link
                            to="/envelopes"
                            className="block text-xs font-normal text-foreground-muted hover:underline"
                            title="Money set aside for savings goals"
                          >
                            {formatCurrency(
                              goalNote(account)!.reserved,
                              account.currency,
                            )}{" "}
                            for goals ·{" "}
                            <span
                              className={
                                goalNote(account)!.free < 0
                                  ? "text-error"
                                  : "text-success"
                              }
                            >
                              {formatCurrency(
                                goalNote(account)!.free,
                                account.currency,
                              )}{" "}
                              free
                            </span>
                          </Link>
                        )}
                      </TableCell>
                      <TableCell>{account.currency}</TableCell>
                      <TableCell>
                        {account.opening_date
                          ? formatDate(account.opening_date)
                          : "-"}
                      </TableCell>
                      <TableCell>
                        {account.last_verified
                          ? formatDate(account.last_verified)
                          : "Never"}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex gap-1 justify-end">
                          {takesStatement(account) && (
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => openStatement(account)}
                              title="Update value from your statement"
                              aria-label={`Update ${account.name}'s value from your statement`}
                            >
                              <Coins className="w-4 h-4 text-foreground-muted" />
                            </Button>
                          )}
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => onValidate(account)}
                            title="Check the balance against a statement"
                            aria-label={`Check ${account.name}'s balance against a statement`}
                          >
                            <CheckCircle className="w-4 h-4 text-foreground-muted" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => onEdit(account)}
                            title="Edit"
                            aria-label={`Edit ${account.name}`}
                          >
                            <Edit2 className="w-4 h-4 text-foreground-muted" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => onDelete(account)}
                            title="Delete"
                            aria-label={`Delete ${account.name}`}
                            className="text-foreground-muted hover:text-error"
                          >
                            <Trash2 className="w-4 h-4" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )
        ) : (
          <div className="rounded-lg border border-border p-12">
            <div className="flex flex-col items-center justify-center text-foreground-muted">
              <Wallet className="h-12 w-12 mb-2 opacity-50" />
              <p>No accounts found</p>
              <Button
                onClick={onAdd}
                className="mt-4"
                size="sm"
              >
                <Plus className="w-4 h-4 mr-2" />
                Add Your First Account
              </Button>
            </div>
          </div>
        )}
      </div>
      <StatementValueDialog target={statementTarget} onClose={() => setStatementTarget(null)} />
    </>
  );
}
