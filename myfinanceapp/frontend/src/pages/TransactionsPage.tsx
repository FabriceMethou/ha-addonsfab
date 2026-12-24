import { occasionLabel } from "../lib/occasions";
import { Fragment, useState, useEffect, useMemo } from "react";
import PageHeader from "../components/PageHeader";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  transactionsAPI,
  categoriesAPI,
  investmentsAPI,
} from "../services/api";
import { format } from "date-fns";
import { useToast } from "../contexts/ToastContext";
import { formatCurrency as formatCurrencyUtil } from "../lib/utils";
import { subtractMoney } from "../lib/money";
import {
  Card,
  Button,
  Badge,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  TransactionsSkeleton,
} from "../components/shadcn";
import {
  Plus,
  Filter,
  Download,
  ChevronDown,
  ChevronUp,
  ChevronLeft,
  ChevronRight,
  Receipt,
  ChevronsLeft,
  ChevronsRight,
} from "lucide-react";
import {
  REFUND_CATEGORY,
} from "../components/Refunds";
import { useTransactionDialog } from "../components/TransactionDialog";
import StatCard from "../components/transactions/StatCard";
import FlowBanner from "../components/transactions/FlowBanner";
import LineDetails, { LINKED_ROWS } from "../components/transactions/LineDetails";
import TransactionFilters from "../components/transactions/TransactionFilters";
import SelectionBar, { canRecategorize } from "../components/transactions/SelectionBar";
import { TurnIntoRefundDialog, TurnIntoLoanReceivedDialog } from "../components/transactions/TurnIntoDialogs";
import { formatCurrency, formatTransactionDate } from "../components/transactions/format";
import ConfirmDialog from "../components/ConfirmDialog";
import { filterParams, useTransactionFilters } from "../components/transactions/useTransactionFilters";
import { exportTransactionsCsv } from "../components/transactions/exportCsv";



/** New look: the header above a day's lines. */
function dayLabel(date: string): string {
  const day = new Date(`${date.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(day.getTime())) return date;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const days = Math.round((today.getTime() - day.getTime()) / 86400000);
  const sameYear = day.getFullYear() === today.getFullYear();
  const label = format(day, sameYear ? "EEE d MMM" : "EEE d MMM yyyy");
  if (days === 0) return `Today · ${label}`;
  if (days === 1) return `Yesterday · ${label}`;
  return label;
}

export default function TransactionsPage() {
  const toast = useToast();
  const [deleteConfirm, setDeleteConfirm] = useState<any>(null);
  // Money that came in, filed as income, becoming a refund of an expense or
  // money received from a loan.
  const [turningIntoRefund, setTurningIntoRefund] = useState<any>(null);
  const [turningIntoLoan, setTurningIntoLoan] = useState<any>(null);
  // Lines ticked for "Change category".
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [expandedRow, setExpandedRow] = useState<number | null>(null);
  // The expense whose "Record refund" dialog is open.

  // Pagination
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);


  const { openAdd, openEdit } = useTransactionDialog();

  // The receiving row of a transfer is edited through its sending row, where
  // the transfer was entered: editing it on its own turned the transfer round.
  const asEntered = async (transaction: any, open: (t: any) => void) => {
    if (transaction.transfer_side !== "receiving") {
      open(transaction);
      return;
    }
    try {
      const response = await transactionsAPI.getById(
        transaction.linked_transfer_id,
      );
      open(response.data);
    } catch (error: any) {
      toast.error(
        `Could not open the transfer: ${error.response?.data?.detail || error.message}`,
      );
    }
  };

  const editTransaction = (transaction: any) => asEntered(transaction, openEdit);

  // A line on its own, or a transfer: a trade, loan payment or refund belongs
  // to something else, as does what the app files by itself.
  const canAddAgain = (t: any) =>
    (!t.origin || t.origin === "transfer") &&
    !!categoriesData &&
    !categoriesData.some((c: any) =>
      c.subtypes?.some((s: any) => s.app_owned && s.id === t.subtype_id),
    );
  const addAgain = (transaction: any) =>
    asEntered(transaction, (line) =>
      openAdd({
        copyOf: line,
        closeOnSave: true,
        description: `Filled in from your line of ${formatTransactionDate(line.date || line.transaction_date)}. Change what is different, then add it.`,
      }),
    );

  // The shared window, already on this expense.
  const recordRefund = (expense: any) =>
    openAdd({
      preset: {
        account_id: String(expense.account_id),
        type_id: REFUND_CATEGORY,
        subtype_id: "refund",
        recipient: expense.destinataire || "",
      },
      refundOf: {
        ...expense,
        currency: expense.account_currency,
        remaining: Math.max(
          0,
          Math.abs(expense.amount) - (expense.refunded_amount || 0),
        ),
      },
      closeOnSave: true,
    });

  const queryClient = useQueryClient();

  const { data: categoriesData } = useQuery({
    queryKey: ["categories-hierarchy"],
    queryFn: async () => {
      const response = await categoriesAPI.getHierarchy();
      return response.data.categories;
    },
    staleTime: 30 * 60 * 1000,
  });

  const {
    pending: filters,
    setPending: setPendingFilters,
    applied: appliedFilters,
    search,
    setSearch,
    showFilters,
    setShowFilters,
    fromReports,
    tradesOf,
    hasUnappliedChanges,
    apply: applyFilters,
    clear: clearFilters,
    setFlow,
  } = useTransactionFilters(categoriesData);

  // Reset to page 1 when filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [appliedFilters, pageSize]);
  useEffect(() => setSelected(new Set()), [appliedFilters, currentPage, pageSize]);

  const { data: transactionsResponse, isLoading: transactionsLoading } =
    useQuery({
      queryKey: ["transactions", appliedFilters, currentPage, pageSize],
      queryFn: async () => {
        const params = {
          ...filterParams(appliedFilters),
          limit: pageSize,
          offset: (currentPage - 1) * pageSize,
        };

        const response = await transactionsAPI.getAll(params);
        const transactions = response.data.transactions;
        const total =
          response.data.total ?? response.data.count ?? transactions.length;

        return { transactions, total };
      },
      placeholderData: (prev) => prev,
    });

  // Totals for the whole filtered set — deliberately NOT derived from the
  // current page, and converted to the display currency server-side.
  const { data: summaryData, isLoading: summaryLoading } = useQuery({
    queryKey: ["transactions-summary", "filtered", appliedFilters],
    queryFn: async () => {
      const response = await transactionsAPI.getSummary(
        filterParams(appliedFilters),
      );
      return response.data;
    },
    placeholderData: (prev) => prev,
  });

  const transactionsData = transactionsResponse?.transactions;

  // Monthly Invested adds up investment buys, not ledger rows: its figure and
  // the buys without a cash transaction come from the card's own endpoint.
  const { data: investedCard } = useQuery({
    queryKey: [
      "investments-monthly-banner",
      appliedFilters.start_date,
      appliedFilters.end_date,
    ],
    queryFn: async () => {
      const response = await investmentsAPI.getMonthly({
        start_date: appliedFilters.start_date || undefined,
        end_date: appliedFilters.end_date || undefined,
      });
      return response.data;
    },
    enabled: appliedFilters.flow === "invested",
  });

  const deleteMutation = useMutation({
    // A trade's row deletes the whole trade: its cash row, gain row and holding.
    mutationFn: (row: any) =>
      row.origin === "trade" && row.trade_id
        ? investmentsAPI.deleteTransaction(row.trade_id)
        : transactionsAPI.delete(row.id),
    onMutate: () => {
      // Close UI elements immediately for better UX
      setDeleteConfirm(null);
      setExpandedRow(null);
    },
    onError: (error: any) =>
      toast.error(`Failed to delete transaction: ${error.response?.data?.detail || error.message}`),
    onSuccess: () => {
      toast.success("Transaction deleted successfully!");
    },
    onSettled: () => {
      // Always refetch after error or success to ensure data consistency
      queryClient.invalidateQueries({ queryKey: ["transactions"] });
      queryClient.invalidateQueries({ queryKey: ["accounts-summary"] });
      queryClient.invalidateQueries({ queryKey: ["transactions-summary"] });
      queryClient.invalidateQueries({ queryKey: ["spending-prediction"] });
      // A trade also moves the holding, its account and net worth.
      queryClient.invalidateQueries({ queryKey: ["investments-holdings"] });
      queryClient.invalidateQueries({ queryKey: ["investments-summary"] });
      queryClient.invalidateQueries({ queryKey: ["accounts"] });
    },
  });

  const hasActiveFilters =
    Object.values(appliedFilters).some((v) => v) ||
    Object.values(filters).some((v) => v);
  // The search has its own box: not counted on the Filters button.
  const filterCount = Object.entries(filters).filter(([key, v]) => v && key !== "search").length;



  const exportToCSV = () => {
    if (!transactionsData?.length) toast.warning("No transactions to export");
    else exportTransactionsCsv(transactionsData);
  };

  // Summary statistics for every transaction matching the current filters,
  // already converted to the display currency by the backend.
  const { totalIncome, totalExpenses, netChange, summaryCurrency } =
    useMemo(() => {
      const inc = summaryData?.total_income ?? 0;
      const exp = summaryData?.total_expense ?? 0;
      return {
        totalIncome: inc,
        totalExpenses: exp,
        netChange: subtractMoney(inc, exp),
        summaryCurrency: summaryData?.currency ?? "EUR",
      };
    }, [summaryData]);

  // Pagination logic — server-side, total from API
  const totalTransactions = transactionsResponse?.total || 0;
  const totalPages = Math.ceil(totalTransactions / pageSize);
  const paginatedTransactions = transactionsData || [];

  const toggleExpandRow = (id: number) => {
    setExpandedRow(expandedRow === id ? null : id);
  };

  if (transactionsLoading) {
    return <TransactionsSkeleton />;
  }

  return (
    <div className="space-y-6">
      {/* Header: the answer first (DESIGN.md), then the two tools */}
      <PageHeader
        title="Transactions"
        description={
          transactionsLoading
            ? undefined
            : `${totalTransactions.toLocaleString()} ${totalTransactions === 1 ? "line" : "lines"}${
                Object.values(appliedFilters).some((v) => v) 
                  ? ` matching your ${appliedFilters.search ? "search" : "filters"}`
                  : ", all time"
              }`
        }
        actions={
          <>
            <Button
              variant="outline"
              onClick={() => setShowFilters(!showFilters)}
              aria-expanded={showFilters}
              className={showFilters ? "bg-surface-hover" : ""}
            >
              <Filter className="w-4 h-4 mr-2" />
              Filters
              {filterCount > 0 && ` (${filterCount})`}
            </Button>
            <Button
              variant="outline"
              onClick={exportToCSV}
              disabled={!transactionsData || transactionsData.length === 0}
              aria-label="Export to CSV"
            >
              <Download className="w-4 h-4 sm:mr-2" />
              <span className="hidden sm:inline">Export CSV</span>
            </Button>
          </>
        }
      />

      <Input
        type="search"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Search a shop, a note or an amount"
        aria-label="Search a shop, a note or an amount"
      />

      {/* The money of the lines shown: all of them, or the filtered ones */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-4">
        <StatCard
          title="Money in"
          value={formatCurrency(totalIncome, summaryCurrency)}
          valueClassName={totalIncome > 0 ? "text-success" : "text-foreground-muted"}
          loading={summaryLoading}
        />
        <StatCard
          title="Money out"
          value={formatCurrency(totalExpenses, summaryCurrency)}
          valueClassName={totalExpenses > 0 ? "text-foreground" : "text-foreground-muted"}
          loading={summaryLoading}
        />
        <div className="col-span-2 sm:col-span-1">
          <StatCard
            title="Net"
            // Signed on purpose: a negative net change must not read as a gain
            value={formatCurrencyUtil(netChange, summaryCurrency)}
            valueClassName={
              netChange > 0 ? "text-success" : netChange < 0 ? "text-error" : "text-foreground-muted"
            }
            loading={summaryLoading}
          />
        </div>
      </div>

      {/* Opened from a dashboard card: say what the list is and what it adds up to */}
      {appliedFilters.flow && (
        <FlowBanner
          flow={appliedFilters.flow}
          startDate={appliedFilters.start_date}
          endDate={appliedFilters.end_date}
          count={transactionsResponse?.total}
          totalAmount={summaryData?.total_amount}
          totalIncome={summaryData?.total_income}
          totalExpense={summaryData?.total_expense}
          currency={summaryData?.currency ?? "EUR"}
          investedCard={investedCard}
          onFlowChange={setFlow}
          onClear={clearFilters}
        />
      )}

      {/* Filters Section */}
      {showFilters && (
        <TransactionFilters
          fromReports={fromReports}
          tradesOf={tradesOf}
          pendingFilters={filters}
          setPendingFilters={setPendingFilters}
          categoriesData={categoriesData}
          hasActiveFilters={hasActiveFilters}
          hasUnappliedChanges={hasUnappliedChanges}
          applyFilters={applyFilters}
          clearFilters={clearFilters}
        />
      )}

      {totalTransactions > 0 && (
        <p className="text-sm text-foreground-muted tabular-nums">
          {(currentPage - 1) * pageSize + 1}–{Math.min(currentPage * pageSize, totalTransactions)} of{" "}
          {totalTransactions.toLocaleString()}
        </p>
      )}

      {/* Change the category of several lines at once */}
      <SelectionBar
        selected={selected}
        selectable={paginatedTransactions.filter(canRecategorize)}
        categories={categoriesData || []}
        onSelect={setSelected}
      />

      {/* Transactions List */}
      <div className="tx-list">
        {paginatedTransactions.map((transaction: any, index: number) => {
          // A header above the first line of each day.
          const dayHeader =
            index === 0 || paginatedTransactions[index - 1].date !== transaction.date
              ? dayLabel(transaction.date)
              : null;
          const isTransfer = transaction.category === "transfer";
          const isIncome = transaction.amount >= 0;
          const isExpanded = expandedRow === transaction.id;
          const amountDisplay = formatCurrency(
            transaction.amount,
            transaction.account_currency || "EUR",
          );

          // Ordinary spending stays plain; only money in is green.
          const amountColor = isTransfer ? "text-foreground-muted" : isIncome ? "text-success" : "text-foreground";
          const amountSign = isIncome ? "+" : "-";

          // Build transfer direction label
          const transferLabel =
            isTransfer && transaction.transfer_account_name
              ? isIncome
                ? `From ${transaction.transfer_account_name}`
                : `To ${transaction.transfer_account_name}`
              : null;

          return (
            <Fragment key={transaction.id}>
            {dayHeader && <div className="tx-day">{dayHeader}</div>}
            <Card
              className={`tx-row overflow-hidden border border-border bg-card/50 backdrop-blur-sm transition-[color,background-color,border-color,box-shadow] ${isExpanded ? "ring-2 ring-primary/50" : ""}`}
            >
              {/* Collapsed View - Click to Expand */}
              <div
                className="p-4 cursor-pointer hover:bg-surface-hover transition-colors"
                onClick={() => toggleExpandRow(transaction.id)}
              >
                <div className="flex items-center justify-between gap-4">
                  <input
                    type="checkbox"
                    className="h-4 w-4 flex-shrink-0 accent-primary"
                    aria-label="Select this line"
                    checked={selected.has(transaction.id)}
                    disabled={!canRecategorize(transaction)}
                    title={
                      canRecategorize(transaction)
                        ? "Select, to change the category of several lines at once"
                        : "A trade, loan payment or refund keeps its category"
                    }
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) => {
                      const next = new Set(selected);
                      if (e.target.checked) next.add(transaction.id);
                      else next.delete(transaction.id);
                      setSelected(next);
                    }}
                  />
                  <div className="truncate flex-1 min-w-0">
                    <span className="text-foreground">
                      {transaction.destinataire ||
                        transaction.description ||
                        "-"}
                    </span>
                    <span className="ml-2 text-sm text-foreground-muted">
                      {transaction.type_name}
                    </span>
                    {transferLabel && (
                      <span className={`ml-2 text-xs ${amountColor}`}>
                        {transferLabel}
                      </span>
                    )}
                    {transaction.refund_of && (
                      <Badge variant="info" size="sm" className="ml-2">
                        Refund
                      </Badge>
                    )}
                    {occasionLabel(transaction.occasion) && (
                      <Badge variant="secondary" size="sm" className="ml-2">
                        {occasionLabel(transaction.occasion)}
                      </Badge>
                    )}
                    {LINKED_ROWS[transaction.origin] && (
                      <Badge variant="info" size="sm" className="ml-2">
                        {LINKED_ROWS[transaction.origin].badge}
                      </Badge>
                    )}
                    {transaction.origin === "trade" && (
                      <Badge variant="info" size="sm" className="ml-2">
                        Trade
                      </Badge>
                    )}
                    {transaction.refunded_amount > 0 && (
                      <Badge variant="success" size="sm" className="ml-2">
                        {transaction.refunded_amount >= Math.abs(transaction.amount) - 0.005
                          ? "Fully refunded"
                          : `Refunded ${formatCurrency(
                              transaction.refunded_amount,
                              transaction.account_currency || "EUR",
                            )}`}
                      </Badge>
                    )}
                  </div>
                  <div className="flex items-center gap-3 flex-shrink-0">
                    <span className={`font-semibold tabular-nums ${amountColor}`}>
                      {amountSign}
                      {amountDisplay}
                    </span>
                    {isExpanded ? (
                      <ChevronUp className="w-5 h-5 text-foreground-muted" />
                    ) : (
                      <ChevronDown className="w-5 h-5 text-foreground-muted" />
                    )}
                  </div>
                </div>
              </div>

              {/* Expanded View */}
              {isExpanded && (
                <LineDetails
                  transaction={transaction}
                  amountColor={amountColor}
                  amountDisplay={amountDisplay}
                  amountSign={amountSign}
                  isIncome={isIncome}
                  isTransfer={isTransfer}
                  onEdit={editTransaction}
                  onAddAgain={canAddAgain(transaction) ? addAgain : undefined}
                  onDelete={setDeleteConfirm}
                  onTurnIntoRefund={setTurningIntoRefund}
                  onTurnIntoLoan={setTurningIntoLoan}
                  onRecordRefund={recordRefund}
                />
              )}
            </Card>
            </Fragment>
          );
        })}

        {paginatedTransactions.length === 0 && (
          <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
            <div className="flex flex-col items-center justify-center min-h-[300px]">
              <Receipt className="h-10 w-10 text-foreground-muted mb-4" />
              <h2 className="text-lg font-semibold text-foreground mb-2">
                No lines found
              </h2>
              <p className="text-sm text-foreground-muted mb-6">
                {appliedFilters.search
                  ? `No shop, note or amount matches "${appliedFilters.search}"${filterCount > 0 ? " with your filters" : ""}.`
                  : hasActiveFilters
                    ? "No line matches these filters. Change them, or clear them."
                    : "Add your first line, or import a bank statement."}
              </p>
              {appliedFilters.search && (
                <Button variant="outline" onClick={clearFilters}>
                  {filterCount > 0 ? "Clear the search and filters" : "Clear the search"}
                </Button>
              )}
              {!hasActiveFilters && (
                <Button
                  onClick={() => openAdd()}
                >
                  <Plus className="w-4 h-4 mr-2" />
                  Add transaction
                </Button>
              )}
            </div>
          </Card>
        )}
      </div>

      {/* Pages, and how many lines a page shows */}
      {totalTransactions > 25 && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 whitespace-nowrap">
            <span className="text-sm text-foreground-muted">Show</span>
            <Select
              value={pageSize.toString()}
              onValueChange={(value) => setPageSize(parseInt(value))}
            >
              <SelectTrigger className="w-20" aria-label="Lines per page">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="25">25</SelectItem>
                <SelectItem value="50">50</SelectItem>
                <SelectItem value="100">100</SelectItem>
              </SelectContent>
            </Select>
            <span className="text-sm text-foreground-muted">per page</span>
          </div>
          {totalPages > 1 && (
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                onClick={() => setCurrentPage(1)}
                disabled={currentPage === 1}
                aria-label="First page"
              >
                <ChevronsLeft className="w-4 h-4" />
              </Button>
              <Button
                variant="outline"
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                disabled={currentPage === 1}
                aria-label="Previous page"
              >
                <ChevronLeft className="w-4 h-4" />
              </Button>
              <span className="text-sm text-foreground-muted tabular-nums px-1 whitespace-nowrap">
                Page {currentPage} of {totalPages}
              </span>
              <Button
                variant="outline"
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                disabled={currentPage >= totalPages}
                aria-label="Next page"
              >
                <ChevronRight className="w-4 h-4" />
              </Button>
              <Button
                variant="outline"
                onClick={() => setCurrentPage(totalPages)}
                disabled={currentPage >= totalPages}
                aria-label="Last page"
              >
                <ChevronsRight className="w-4 h-4" />
              </Button>
            </div>
          )}
        </div>
      )}

      {/* Record a refund of an expense */}
      <ConfirmDialog
        open={!!deleteConfirm}
        onClose={() => setDeleteConfirm(null)}
        title={deleteConfirm?.origin === "trade" ? "Delete this trade?" : "Delete this transaction?"}
        description={deleteConfirm &&
          `${formatTransactionDate(deleteConfirm.date)} · ${formatCurrency(deleteConfirm.amount, deleteConfirm.account_currency)} · ${deleteConfirm.description || "-"}.${
            deleteConfirm.origin === "trade"
              ? " This deletes the whole investment trade: its money movement, and the units it added to or took from the holding."
              : ""
          }`}
        onConfirm={() => deleteMutation.mutate(deleteConfirm)}
        pending={deleteMutation.isPending}
        size="sm"
      />
      <TurnIntoRefundDialog
        transaction={turningIntoRefund}
        onClose={() => setTurningIntoRefund(null)}
      />
      <TurnIntoLoanReceivedDialog
        transaction={turningIntoLoan}
        onClose={() => setTurningIntoLoan(null)}
      />
    </div>
  );
}

