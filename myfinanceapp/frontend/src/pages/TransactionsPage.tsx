import { Fragment, useState, useEffect, useMemo } from "react";
import { useLocation } from "react-router-dom";
import PageHeader from "../components/PageHeader";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  transactionsAPI,
  accountsAPI,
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
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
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
  Wallet,
  ArrowUpCircle,
  ArrowDownCircle,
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
  const location = useLocation();
  const [deleteConfirm, setDeleteConfirm] = useState<any>(null);
  // Money that came in, filed as income, becoming a refund of an expense or
  // money received from a loan.
  const [turningIntoRefund, setTurningIntoRefund] = useState<any>(null);
  const [turningIntoLoan, setTurningIntoLoan] = useState<any>(null);
  // Lines ticked for "Change category".
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [showFilters, setShowFilters] = useState(false);
  const [expandedRow, setExpandedRow] = useState<number | null>(null);
  // The expense whose "Record refund" dialog is open.

  // Pagination
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  // Pending filters (what user is currently editing)
  const [pendingFilters, setPendingFilters] = useState({
    account_id: "",
    owner_id: "",
    category_id: "",
    subcategory_id: "",
    start_date: "",
    end_date: "",
    recipient: "",
    tags: "",
    flow: "",
    // "all": investment trades only; a holding id: that holding's trades.
    trades: "",
  });

  // Applied filters (what's actually used for the query)
  const [appliedFilters, setAppliedFilters] = useState({
    account_id: "",
    owner_id: "",
    category_id: "",
    subcategory_id: "",
    start_date: "",
    end_date: "",
    recipient: "",
    tags: "",
    flow: "",
    // "all": investment trades only; a holding id: that holding's trades.
    trades: "",
  });

  const [fromReports, setFromReports] = useState(false);
  // The holding whose trades are shown, when opened from "See its trades".
  const [tradesOf, setTradesOf] = useState("");
  const [pendingCategoryName, setPendingCategoryName] = useState<{
    category: string;
    subcategory?: string;
  } | null>(null);

  // Check if pending filters differ from applied filters
  const hasUnappliedChanges =
    JSON.stringify(pendingFilters) !== JSON.stringify(appliedFilters);

  // Apply filters when button is clicked
  const applyFilters = () => {
    setAppliedFilters({ ...pendingFilters });
  };

  // For backward compatibility with existing code
  const filters = pendingFilters;
  const debouncedFilters = appliedFilters;

  const { openAdd, openEdit } = useTransactionDialog();

  // The receiving row of a transfer is edited through its sending row, where
  // the transfer was entered: editing it on its own turned the transfer round.
  const editTransaction = async (transaction: any) => {
    if (transaction.transfer_side !== "receiving") {
      openEdit(transaction);
      return;
    }
    try {
      const response = await transactionsAPI.getById(
        transaction.linked_transfer_id,
      );
      openEdit(response.data);
    } catch (error: any) {
      toast.error(
        `Could not open the transfer: ${error.response?.data?.detail || error.message}`,
      );
    }
  };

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

  // Reset to page 1 when filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [debouncedFilters, pageSize]);
  useEffect(() => setSelected(new Set()), [debouncedFilters, currentPage, pageSize]);

  // Pre-apply filters when navigated from Reports page
  useEffect(() => {
    const state = location.state as any;
    if (state?.presetFilters) {
      const preset = state.presetFilters;
      const newFilters = {
        account_id: "",
        owner_id: "",
        category_id: "",
        subcategory_id: "",
        start_date: preset.start_date || "",
        end_date: preset.end_date || "",
        recipient: preset.recipient || "",
        tags: "",
        flow: preset.flow || "",
        trades: preset.holding_id ? String(preset.holding_id) : "",
      };
      if (preset.holding_id) setTradesOf(preset.holding_name || "this holding");
      setPendingFilters(newFilters);
      setAppliedFilters(newFilters);
      // A dashboard card's banner explains the filter; keep the list in view.
      setShowFilters(!preset.flow);
      // The Recipients page and the dashboard cards explain their own preset.
      setFromReports(!preset.recipient && !preset.flow && !preset.holding_id);
      if (preset.category_name) {
        setPendingCategoryName({
          category: preset.category_name,
          subcategory: preset.subcategory_name,
        });
      }
      // Clear state so back-navigation doesn't re-apply
      window.history.replaceState({}, document.title);
    }
    // Mount-only on purpose: this consumes the preset handed over by the
    // Reports page exactly once, then erases it from history.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Translate the UI filters into API query params. Shared by the paginated
  // list and the summary so both always describe the same set of transactions.
  const buildFilterParams = (f: typeof appliedFilters) => {
    const params: any = {};
    if (f.start_date) params.start_date = f.start_date;
    if (f.end_date) params.end_date = f.end_date;
    if (f.account_id) params.account_id = f.account_id;
    if (f.owner_id) params.owner_id = f.owner_id;
    if (f.category_id) params.type_id = f.category_id;
    if (f.subcategory_id) params.subtype_id = f.subcategory_id;
    if (f.recipient) params.recipient = f.recipient;
    if (f.tags) params.tags = f.tags;
    if (f.flow) params.flow = f.flow;
    if (f.trades === "all") params.trades_only = true;
    else if (f.trades) params.holding_id = f.trades;
    return params;
  };

  const { data: transactionsResponse, isLoading: transactionsLoading } =
    useQuery({
      queryKey: ["transactions", debouncedFilters, currentPage, pageSize],
      queryFn: async () => {
        const params = {
          ...buildFilterParams(debouncedFilters),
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
    queryKey: ["transactions-summary", "filtered", debouncedFilters],
    queryFn: async () => {
      const response = await transactionsAPI.getSummary(
        buildFilterParams(debouncedFilters),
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
      debouncedFilters.start_date,
      debouncedFilters.end_date,
    ],
    queryFn: async () => {
      const response = await investmentsAPI.getMonthly({
        start_date: debouncedFilters.start_date || undefined,
        end_date: debouncedFilters.end_date || undefined,
      });
      return response.data;
    },
    enabled: debouncedFilters.flow === "invested",
  });

  const setFlow = (flow: string) => {
    setPendingFilters((f) => ({ ...f, flow }));
    setAppliedFilters((f) => ({ ...f, flow }));
  };

  const { data: accountsData } = useQuery({
    queryKey: ["accounts"],
    queryFn: async () => {
      const response = await accountsAPI.getAll();
      return response.data.accounts;
    },
    staleTime: 30 * 60 * 1000,
  });

  const { data: ownersData } = useQuery({
    queryKey: ["owners"],
    queryFn: async () => {
      const response = await accountsAPI.getOwners();
      return response.data.owners;
    },
    staleTime: 30 * 60 * 1000,
  });

  const { data: categoriesData } = useQuery({
    queryKey: ["categories-hierarchy"],
    queryFn: async () => {
      const response = await categoriesAPI.getHierarchy();
      return response.data.categories;
    },
    staleTime: 30 * 60 * 1000,
  });

  // Resolve category/subcategory names → IDs once categories are loaded
  // (set by navigation from Reports)
  useEffect(() => {
    if (!pendingCategoryName || !categoriesData) return;
    const cat = categoriesData.find(
      (c: any) => c.name === pendingCategoryName.category,
    );
    if (cat) {
      const sub = pendingCategoryName.subcategory
        ? cat.subtypes?.find(
            (s: any) => s.name === pendingCategoryName.subcategory,
          )
        : undefined;
      const resolved = {
        category_id: cat.id.toString(),
        subcategory_id: sub ? sub.id.toString() : "",
      };
      setPendingFilters((prev) => ({ ...prev, ...resolved }));
      setAppliedFilters((prev) => ({ ...prev, ...resolved }));
    }
    setPendingCategoryName(null);
  }, [pendingCategoryName, categoriesData]);

  const { data: tagsData } = useQuery({
    queryKey: ["tags"],
    queryFn: async () => {
      const response = await transactionsAPI.getAllTags();
      return response.data.tags;
    },
    staleTime: 30 * 60 * 1000,
  });

  const { data: recipientsData } = useQuery({
    queryKey: ["recipients"],
    queryFn: async () => {
      const response = await transactionsAPI.getAllRecipients();
      return response.data.recipients;
    },
    staleTime: 30 * 60 * 1000,
  });

  const deleteMutation = useMutation({
    // A trade's row deletes the whole trade: its cash row, gain row and holding.
    mutationFn: (row: any) =>
      row.origin === "trade" && row.trade_id
        ? investmentsAPI.deleteTransaction(row.trade_id)
        : transactionsAPI.delete(row.id),
    onMutate: async (deleted: any) => {
      // Cancel any outgoing refetches
      await queryClient.cancelQueries({
        queryKey: ["transactions", debouncedFilters],
      });

      // Snapshot the previous value
      const previousTransactions = queryClient.getQueryData([
        "transactions",
        debouncedFilters,
      ]);

      // Optimistically remove from the list
      queryClient.setQueryData(
        ["transactions", debouncedFilters],
        (old: any[] | undefined) => {
          if (!old) return old;
          return old.filter((t: any) => t.id !== deleted.id);
        },
      );

      // Close UI elements immediately for better UX
      setDeleteConfirm(null);
      setExpandedRow(null);

      // Return context with the previous value
      return { previousTransactions };
    },
    onError: (error: any, _deleted, context) => {
      // Rollback to previous state on error
      if (context?.previousTransactions) {
        queryClient.setQueryData(
          ["transactions", debouncedFilters],
          context.previousTransactions,
        );
      }
      console.error("Failed to delete transaction:", error);
      const errorMessage =
        error.response?.data?.detail || error.message || "Unknown error";
      toast.error(`Failed to delete transaction: ${errorMessage}`);
    },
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

  const clearFilters = () => {
    const emptyFilters = {
      account_id: "",
      owner_id: "",
      category_id: "",
      subcategory_id: "",
      start_date: "",
      end_date: "",
      recipient: "",
      tags: "",
      flow: "",
      trades: "",
    };
    setPendingFilters(emptyFilters);
    setAppliedFilters(emptyFilters);
    setFromReports(false);
  };

  const hasActiveFilters =
    Object.values(appliedFilters).some((v) => v) ||
    Object.values(pendingFilters).some((v) => v);



  const exportToCSV = () => {
    if (!transactionsData || transactionsData.length === 0) {
      toast.warning("No transactions to export");
      return;
    }

    const headers = [
      "ID",
      "Date",
      "Account",
      "Amount",
      "Currency",
      "Category",
      "Subcategory",
      "Description",
      "Recipient",
      "Tags",
    ];
    const rows = transactionsData.map((t: any) => [
      t.id,
      t.date || "",
      t.account_name || "",
      t.amount,
      t.account_currency || "EUR",
      t.type_name || "",
      t.subtype_name || "",
      t.description || "",
      t.destinataire || "",
      t.tags || "",
    ]);

    const csvContent = [
      headers.join(","),
      ...rows.map((row: any[]) =>
        row
          .map((field: any) => {
            const stringField = String(field);
            if (
              stringField.includes(",") ||
              stringField.includes('"') ||
              stringField.includes("\n")
            ) {
              return `"${stringField.replace(/"/g, '""')}"`;
            }
            return stringField;
          })
          .join(","),
      ),
    ].join("\n");

    const dataBlob = new Blob([csvContent], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(dataBlob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `transactions_${format(new Date(), "yyyy-MM-dd_HHmmss")}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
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
      {/* Header */}
      <PageHeader
        title="Transactions"
        description="All your financial transactions"
        accentColor="border-l-rose-500"
      />

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-6">
        <StatCard
          title="Total Transactions"
          value={totalTransactions.toString()}
          icon={<Receipt size={24} className="text-blue-500" />}
          iconColor="bg-blue-500"
          loading={transactionsLoading}
        />
        <StatCard
          title="Total Income"
          value={formatCurrency(totalIncome, summaryCurrency)}
          icon={<ArrowUpCircle size={24} className="text-emerald-500" />}
          iconColor="bg-emerald-500"
          loading={summaryLoading}
        />
        <StatCard
          title="Total Expenses"
          value={formatCurrency(totalExpenses, summaryCurrency)}
          icon={<ArrowDownCircle size={24} className="text-rose-500" />}
          iconColor="bg-rose-500"
          loading={summaryLoading}
        />
        <StatCard
          title="Net Change"
          // Signed on purpose: a negative net change must not read as a gain
          value={formatCurrencyUtil(netChange, summaryCurrency)}
          icon={
            <Wallet
              size={24}
              className={netChange >= 0 ? "text-emerald-500" : "text-rose-500"}
            />
          }
          iconColor={netChange >= 0 ? "bg-emerald-500" : "bg-rose-500"}
          loading={summaryLoading}
        />
      </div>

      {/* Action Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-end gap-2">
        <Button
          variant={showFilters ? "default" : "outline"}
          onClick={() => setShowFilters(!showFilters)}
        >
          <Filter className="w-4 h-4 mr-2" />
          Filters{" "}
          {hasActiveFilters &&
            `(${Object.values(filters).filter((v) => v).length})`}
        </Button>
        <Button
          variant="outline"
          onClick={exportToCSV}
          disabled={!transactionsData || transactionsData.length === 0}
        >
          <Download className="w-4 h-4 mr-2" />
          Export CSV
        </Button>
        <Button
          onClick={() => openAdd()}
        >
          <Plus className="w-4 h-4 mr-2" />
          Add Transaction
        </Button>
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
          pendingFilters={pendingFilters}
          setPendingFilters={setPendingFilters}
          accountsData={accountsData}
          categoriesData={categoriesData}
          ownersData={ownersData}
          recipientsData={recipientsData}
          tagsData={tagsData}
          hasActiveFilters={hasActiveFilters}
          hasUnappliedChanges={hasUnappliedChanges}
          applyFilters={applyFilters}
          clearFilters={clearFilters}
          totalTransactions={totalTransactions}
        />
      )}

      {/* Pagination Controls - Top */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <span className="text-sm text-foreground-muted">Show</span>
          <Select
            value={pageSize.toString()}
            onValueChange={(value) => setPageSize(parseInt(value))}
          >
            <SelectTrigger className="w-20">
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
        <div className="flex items-center gap-2">
          <span className="text-sm text-foreground-muted">
            {(currentPage - 1) * pageSize + 1}-
            {Math.min(currentPage * pageSize, totalTransactions)} of{" "}
            {totalTransactions}
          </span>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
            disabled={currentPage === 1}
          >
            <ChevronLeft className="w-4 h-4" />
          </Button>
          <span className="text-sm font-medium px-2">
            Page {currentPage} of {totalPages || 1}
          </span>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
            disabled={currentPage >= totalPages}
          >
            <ChevronRight className="w-4 h-4" />
          </Button>
        </div>
      </div>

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
                  <Badge variant="outline" size="sm" className="flex-shrink-0">
                    {transaction.type_name}
                  </Badge>
                  <div className="truncate flex-1 min-w-0">
                    <span className="text-foreground">
                      {transaction.destinataire ||
                        transaction.description ||
                        "-"}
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
                    <span className={`font-bold tabular-nums ${amountColor}`}>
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
              <Receipt className="h-20 w-20 text-foreground-muted mb-4" />
              <h2 className="text-xl font-semibold text-foreground-muted mb-2">
                No Transactions Found
              </h2>
              <p className="text-sm text-foreground-muted mb-6">
                {hasActiveFilters
                  ? "Try adjusting your filters"
                  : "Start by adding your first transaction"}
              </p>
              {!hasActiveFilters && (
                <Button
                  onClick={() => openAdd()}
                >
                  <Plus className="w-4 h-4 mr-2" />
                  Add Transaction
                </Button>
              )}
            </div>
          </Card>
        )}
      </div>

      {/* Pagination Controls - Bottom */}
      {totalPages > 1 && (
        <div className="flex justify-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setCurrentPage(1)}
            disabled={currentPage === 1}
          >
            First
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
            disabled={currentPage === 1}
          >
            <ChevronLeft className="w-4 h-4" />
            Previous
          </Button>
          <span className="flex items-center px-4 text-sm text-foreground-muted">
            Page {currentPage} of {totalPages}
          </span>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
            disabled={currentPage >= totalPages}
          >
            Next
            <ChevronRight className="w-4 h-4" />
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setCurrentPage(totalPages)}
            disabled={currentPage >= totalPages}
          >
            Last
          </Button>
        </div>
      )}

      {/* Record a refund of an expense */}
      {/* Delete Confirmation Dialog */}
      <Dialog
        open={!!deleteConfirm}
        onOpenChange={() => setDeleteConfirm(null)}
      >
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>Confirm Delete</DialogTitle>
            <DialogDescription className="sr-only">
              Confirm deletion of this transaction from your records.
            </DialogDescription>
          </DialogHeader>
          <div className="py-4">
            <p className="text-foreground-muted mb-4">
              {deleteConfirm?.origin === "trade"
                ? "This deletes the whole investment trade: its money movement, and the units it added to or took from the holding."
                : "Are you sure you want to delete this transaction?"}
            </p>
            {deleteConfirm && (
              <div className="p-4 rounded-lg bg-surface">
                <p className="text-sm">
                  <strong>Date:</strong>{" "}
                  {formatTransactionDate(deleteConfirm.date)}
                </p>
                <p className="text-sm">
                  <strong>Amount:</strong>{" "}
                  {formatCurrency(
                    deleteConfirm.amount,
                    deleteConfirm.account_currency,
                  )}
                </p>
                <p className="text-sm">
                  <strong>Description:</strong>{" "}
                  {deleteConfirm.description || "-"}
                </p>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteConfirm(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => deleteMutation.mutate(deleteConfirm)}
              loading={deleteMutation.isPending}
            >
              {deleteMutation.isPending ? "Deleting..." : "Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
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

