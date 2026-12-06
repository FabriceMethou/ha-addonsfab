import { useState, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AccountOptions } from "../components/AccountOptions";
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import { formatCurrency as formatCurrencyUtil } from '../lib/utils';
import { useToast } from '../contexts/ToastContext';
import { useIsMobile } from '../hooks/useBreakpoint';
import ColumnMappingDialog, {
  type CsvInspection,
} from '../components/ColumnMappingDialog';
import {
  accountsAPI,
  reconciliationAPI,
  settingsAPI,
  transactionsAPI,
} from '../services/api';
import {
  Card,
  Button,
  Badge,
  Input,
  Label,
  Spinner,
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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../components/shadcn';
import {
  Upload,
  FileSpreadsheet,
  CheckCircle,
  XCircle,
  AlertTriangle,
  Plus,
  Flag,
  EyeOff,
  ArrowRight,
  Check,
  X,
  ChevronDown,
  ChevronUp,
  Link2,
  Trash2,
  Pencil,
} from 'lucide-react';
import { useTransactionDialog } from '../components/TransactionDialog';

// Types for reconciliation data
interface CSVTransaction {
  date: string;
  original_date: string;
  type: string;
  amount: number;
  balance: number | null;
  description: string;
  suggested_recipient: string | null;
  // Read from a PDF statement: what the line is, and for a trade its security.
  kind?: string;
  isin?: string | null;
  quantity?: number | null;
  security?: string | null;
  holding_id?: number;
  investment_account_id?: number;
}

/** Why a line is left over, when the server can tell. */
interface BankHint {
  kind: 'cancels_out' | 'amount_differs' | 'ipo' | 'trade_cost' | 'savings_pot';
  count?: number;
  missing?: number;
  with_index?: number;
  net?: number;
  system_id?: number;
  difference?: number;
}

interface AppHint {
  kind: 'duplicate' | 'amount_differs' | 'trade_cost';
  trade_id?: number;
  csv_indices?: number[];
  missing?: number;
  suggest?: 'fees' | 'tax' | null;
  reason?: 'savings_plan' | 'order_fee' | null;
  other_id?: number;
  other_date?: string;
  csv_index?: number;
  bank_amount?: number;
  difference?: number;
}

interface BalanceCheck {
  start: { date: string; statement: number; app: number; difference: number };
  date: string;
  statement: number;
  app: number;
  difference: number;
  agrees: boolean;
  last_agreed: string | null;
}

interface SharesLine {
  isin: string;
  name: string;
  holding_id: number | null;
  account_name: string | null;
  statement_shares: number;
  statement_trades: number;
  app_shares: number;
  app_trades: number;
  difference: number;
}

interface SystemTransaction {
  id: number;
  transaction_date: string;
  amount: number;
  type_name: string;
  subtype_name: string;
  destinataire: string | null;
  description: string | null;
  tags: string | null;
}

interface MatchedTransaction {
  csv_index: number;
  system_id: number;
  date_mismatch: boolean;
  csv_date: string;
  system_date: string;
  days_difference: number;
}

interface MatchDetail {
  csv_index: number;
  csv_date: string;
  csv_amount: number;
  csv_description: string;
  system_id: number;
  system_date: string | null;
  system_amount: number | null;
  system_destinataire: string | null;
  date_mismatch: boolean;
  days_difference: number;
  // One bank payment for several purchases in an investment account.
  purchases?: number | null;
  purchases_account?: string | null;
  purchases_total?: number | null;
  // Revolut: the fee entered as its own line; a savings pot's transfers.
  fee_apart?: number | null;
  savings_pot?: number | null;
}

/** An account of the statement's summary (Caisse d'Épargne lists them all). */
interface StatementAccount {
  number: string;
  label: string;
  date: string;
  balance: number;
  app_account_id: number | null;
  app_account_name: string | null;
  how: 'saved' | 'guessed' | 'compared' | null;
  app_balance: number | null;
  difference: number | null;
  agrees: boolean;
  checked_on: string | null;
}

/** What the chosen file covers, before comparing. */
interface StatementPreview {
  bank: string | null;
  first_day: string | null;
  last_day: string | null;
  lines: number;
  start: string;
  end: string;
  last_check: string | null;
  other_accounts: number;
}

interface ReconciliationData {
  csv_transactions: CSVTransaction[];
  system_transactions: SystemTransaction[];
  matched: MatchedTransaction[];
  match_details?: MatchDetail[];
  missing_from_system: number[];
  not_in_csv: number[];
  csv_ending_balance: number | null;
  statement?: { bank: string; period_start: string; period_end: string; account_number?: string | null } | null;
  period?: { start: string; end: string };
  hints?: { bank: Record<string, BankHint>; app: Record<string, AppHint> };
  balance_check?: BalanceCheck | null;
  shares_check?: SharesLine[];
  accounts_check?: StatementAccount[];
  parse_errors: string[];
  summary: {
    total_csv: number;
    total_system: number;
    matched: number;
    exact_matches: number;
    date_mismatch_matches: number;
    missing: number;
    extra: number;
    parse_errors: number;
  };
}

export default function ReconcilePage() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const isMobile = useIsMobile();
  const [expandedMatch, setExpandedMatch] = useState<number | null>(null);

  // Settings for currency display
  const { data: settingsData } = useQuery({
    queryKey: ['settings'],
    queryFn: async () => {
      const response = await settingsAPI.getAll();
      return response.data.settings || {};
    },
  });

  // Setup state
  // ?account=ID: opened from the dashboard's "Close the month" card.
  const [searchParams] = useSearchParams();
  const [selectedAccountId, setSelectedAccountId] = useState<string>(() => searchParams.get('account') || '');
  // Both empty (the usual): read from the file. From the day after the last
  // check that agreed, or the statement's first day, to its last day.
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [showDates, setShowDates] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);

  // Column mapping: only surfaces when a file's layout isn't recognised.
  const [inspection, setInspection] = useState<CsvInspection | null>(null);
  const [mappingOpen, setMappingOpen] = useState(false);

  // Reconciliation results state
  const [reconciliationData, setReconciliationData] = useState<ReconciliationData | null>(null);
  const [ignoredCsvIndices, setIgnoredCsvIndices] = useState<Set<number>>(new Set());
  const [ignoredSystemIds, setIgnoredSystemIds] = useState<Set<number>>(new Set());
  const [addedCsvIndices, setAddedCsvIndices] = useState<Set<number>>(new Set());
  const [flaggedSystemIds, setFlaggedSystemIds] = useState<Set<number>>(new Set());
  const [deletedSystemIds, setDeletedSystemIds] = useState<Set<number>>(new Set());
  const [deleteCandidate, setDeleteCandidate] = useState<SystemTransaction | null>(null);
  // Manual links: csvIndex -> systemId. Session-only — declares that a CSV row
  // corresponds to an existing system transaction the auto-matcher missed.
  const [linkedPairs, setLinkedPairs] = useState<Map<number, number>>(new Map());

  // Link dialog state
  const [linkDialogCsvIndex, setLinkDialogCsvIndex] = useState<number | null>(null);
  const [linkSearch, setLinkSearch] = useState('');

  // Complete dialog state
  const [completeDialog, setCompleteDialog] = useState(false);

  // Queries
  const { data: accountsData } = useQuery({
    queryKey: ['accounts'],
    queryFn: async () => {
      const response = await accountsAPI.getAll();
      return response.data.accounts;
    },
    staleTime: 30 * 60 * 1000,
  });

  // Get selected account info
  const selectedAccount = useMemo(() => {
    if (!selectedAccountId || !accountsData) return null;
    return accountsData.find((a: any) => a.id.toString() === selectedAccountId);
  }, [selectedAccountId, accountsData]);

  // Format amounts in the reconciled account's currency (falls back to the
  // global display currency before an account is chosen).
  const formatCurrency = (amount: number) => {
    const currency = selectedAccount?.currency || settingsData?.display_currency || 'EUR';
    return formatCurrencyUtil(amount, currency);
  };

  // What the file covers, read as soon as it is chosen: the dates to compare
  // come from it. A CSV whose layout is new has nothing to show yet.
  const { data: preview, isFetching: previewLoading } = useQuery({
    queryKey: [
      'reconcile-preview',
      selectedAccountId,
      selectedFile?.name,
      selectedFile?.size,
      selectedFile?.lastModified,
    ],
    queryFn: async () => {
      const response = await reconciliationAPI.preview(parseInt(selectedAccountId), selectedFile!);
      return response.data as StatementPreview;
    },
    enabled: !!selectedAccountId && !!selectedFile,
    retry: false,
  });

  const { openAdd, openEdit } = useTransactionDialog();

  /** Ask the server what this file looks like before importing it. */
  const inspectMutation = useMutation({
    mutationFn: (file: File) => reconciliationAPI.inspect(file),
    onSuccess: (response) => {
      const data: CsvInspection = response.data;
      setInspection(data);
      if (data.matched_profile || data.builtin) {
        // Layout already known — nothing to ask, go straight to comparing.
        uploadMutation.mutate(undefined);
      } else {
        setMappingOpen(true);
      }
    },
    onError: (error: any) => {
      const detail = error.response?.data?.detail || error.message;
      toast.error(`Could not read that file: ${detail}`);
    },
  });

  const saveProfileMutation = useMutation({
    mutationFn: (profile: Parameters<typeof reconciliationAPI.saveProfile>[0]) =>
      reconciliationAPI.saveProfile(profile),
    onSuccess: () => {
      setMappingOpen(false);
      toast.success('Layout saved — future imports from this bank skip this step');
      uploadMutation.mutate(undefined);
    },
    onError: (error: any) => {
      const detail = error.response?.data?.detail || error.message;
      toast.error(`Could not save the layout: ${detail}`);
    },
  });

  // Upload mutation
  const uploadMutation = useMutation({
    // Another account of the same statement, chosen from its summary.
    mutationFn: (otherAccountId?: number) => {
      if (!selectedFile || !(otherAccountId || selectedAccountId)) {
        throw new Error('Missing file or account');
      }
      return reconciliationAPI.upload(
        otherAccountId || parseInt(selectedAccountId),
        otherAccountId ? '' : startDate,
        otherAccountId ? '' : endDate,
        selectedFile
      );
    },
    onSuccess: (response) => {
      setReconciliationData(response.data);
      // Reset tracking state
      setIgnoredCsvIndices(new Set());
      setIgnoredSystemIds(new Set());
      setAddedCsvIndices(new Set());
      setFlaggedSystemIds(new Set());
      setDeletedSystemIds(new Set());
      setLinkedPairs(new Map());

      const summary = response.data.summary;
      toast.success(
        `${summary.total_csv} statement lines read: ${summary.missing} not in the app, ${summary.extra} in the app but not on the statement.`
      );

      if (response.data.parse_errors && response.data.parse_errors.length > 0) {
        toast.warning(`${response.data.parse_errors.length} rows had parsing errors.`);
      }
    },
    onError: (error: any) => {
      toast.error(`Upload failed: ${error.response?.data?.detail || error.message}`);
    },
  });

  // Flag mutation
  const flagMutation = useMutation({
    mutationFn: (transactionId: number) => reconciliationAPI.flagTransaction(transactionId),
    onSuccess: (_, transactionId) => {
      setFlaggedSystemIds((prev) => new Set(prev).add(transactionId));
      toast.success('Transaction flagged for verification');
      queryClient.invalidateQueries({ queryKey: ['transactions'] });
    },
    onError: (error: any) => {
      toast.error(`Failed to flag: ${error.response?.data?.detail || error.message}`);
    },
  });

  // Complete reconciliation mutation
  const completeMutation = useMutation({
    mutationFn: () => {
      if (!reconciliationData || !selectedAccountId) {
        throw new Error('Missing data');
      }
      return reconciliationAPI.complete({
        account_id: parseInt(selectedAccountId),
        // The statement's last compared day, with its balance there.
        validation_date:
          reconciliationData.balance_check?.date ||
          reconciliationData.period?.end ||
          format(new Date(), 'yyyy-MM-dd'),
        actual_balance:
          reconciliationData.balance_check?.statement ??
          reconciliationData.csv_ending_balance ??
          0,
        matched_count: reconciliationData.summary.matched + linkedPairs.size,
        added_count: addedCsvIndices.size,
        flagged_count: flaggedSystemIds.size,
      });
    },
    onSuccess: (response) => {
      setCompleteDialog(false);
      // Next time, this statement's account is known to be this one.
      const number = reconciliationData?.statement?.account_number;
      if (number && selectedAccountId) {
        reconciliationAPI.saveStatementAccount(number, parseInt(selectedAccountId)).catch(() => {});
      }
      toast.success(
        response.data?.is_match
          ? 'Checked: the next import starts the day after this statement.'
          : 'Saved as "not matching": the next import starts after your last good check.'
      );
      // Reset state
      setReconciliationData(null);
      setSelectedFile(null);
      queryClient.invalidateQueries({ queryKey: ['accounts'] });
      queryClient.invalidateQueries({ queryKey: ['reconcile-preview'] });
      queryClient.invalidateQueries({ queryKey: ['month-close'] });
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
    onError: (error: any) => {
      toast.error(`Failed to complete: ${error.response?.data?.detail || error.message}`);
    },
  });

  // Handle file selection
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const name = file.name.toLowerCase();
      if (!name.endsWith('.csv') && !name.endsWith('.pdf')) {
        toast.error("Choose your bank's CSV file, or the PDF statement of Trade Republic or Caisse d'Épargne");
        return;
      }
      setSelectedFile(file);
    }
  };

  // Handle "Add" action: the app's transaction window, filled from the bank
  // line, on the account being reconciled. A savings-plan buy or a sale of a
  // known security opens as the investment trade, with its shares and price.
  const handleAddTransaction = (csvIndex: number) => {
    if (!reconciliationData) return;
    const csvTx = reconciliationData.csv_transactions[csvIndex];
    const onSaved = () => setAddedCsvIndices((prev) => new Set(prev).add(csvIndex));
    if (
      (csvTx.kind === 'buy' || csvTx.kind === 'sell') &&
      csvTx.holding_id &&
      csvTx.investment_account_id &&
      csvTx.quantity
    ) {
      openAdd({
        closeOnSave: true,
        description: `From the statement: "${csvTx.description}"`,
        onSaved,
        trade: {
          account_id: String(csvTx.investment_account_id),
          holding_id: String(csvTx.holding_id),
          transaction_type: csvTx.kind,
          quantity: String(csvTx.quantity),
          price: String(Math.round((Math.abs(csvTx.amount) / csvTx.quantity) * 1e6) / 1e6),
          transaction_date: csvTx.date,
        },
      });
      return;
    }
    // A new listing's subscription and refund: one purchase, of what they
    // come to together, on the refund's day (when the shares were allotted).
    const ipo = bankHint(csvIndex);
    if (ipo?.kind === 'ipo' && ipo.with_index !== undefined && ipo.net !== undefined) {
      const pair = [csvIndex, ipo.with_index];
      const refund = pair
        .map((i) => reconciliationData.csv_transactions[i])
        .find((t) => t.kind === 'ipo_refund') || csvTx;
      openAdd({
        preset: {
          account_id: selectedAccountId,
          date: refund.date,
          amount: Math.abs(ipo.net).toString(),
          recipient: '',
          description: 'Shares of a new listing (IPO): subscription minus refund',
        },
        lockAccount: true,
        closeOnSave: true,
        bankAmount: ipo.net,
        description: 'Add it as the purchase of the shares (choose "Investment trade" in the category), tax included.',
        onSaved: () => setAddedCsvIndices((prev) => new Set(prev).add(csvIndex).add(ipo.with_index!)),
      });
      return;
    }
    openAdd({
      preset: {
        account_id: selectedAccountId,
        date: csvTx.date,
        amount: Math.abs(csvTx.amount).toString(),
        recipient: csvTx.suggested_recipient || '',
        description: csvTx.description || '',
      },
      lockAccount: true,
      closeOnSave: true,
      // The line's sign says which way the money went; the amount loses it.
      incoming: csvTx.amount > 0,
      bankAmount: csvTx.amount,
      description: 'Add the missing transaction to your system.',
      onSaved,
    });
  };

  // A line entered twice: delete it here, after asking.
  const deleteMutation = useMutation({
    mutationFn: (id: number) => transactionsAPI.delete(id),
    onSuccess: (_, id) => {
      setDeletedSystemIds((prev) => new Set(prev).add(id));
      setDeleteCandidate(null);
      toast.success('Line deleted');
      queryClient.invalidateQueries();
    },
    onError: (error: any) => {
      toast.error(`Could not delete: ${error.response?.data?.detail || error.message}`);
    },
  });

  // Tax or fees a purchase was entered without, then compare again.
  const tradeCostMutation = useMutation({
    mutationFn: (data: { trade_id: number; amount: number; add_as: 'fees' | 'tax' }) =>
      reconciliationAPI.addTradeCost(data),
    onSuccess: (response) => {
      toast.success(`${response.data.message}: comparing again`);
      queryClient.invalidateQueries();
      compare();
    },
    onError: (error: any) => {
      toast.error(`Could not save: ${error.response?.data?.detail || error.message}`);
    },
  });

  // Another account of the statement: which app account it is, remembered.
  const statementAccountMutation = useMutation({
    mutationFn: ({ number, accountId }: { number: string; accountId: number | null }) =>
      reconciliationAPI.saveStatementAccount(number, accountId),
    onSuccess: () => compare(),
    onError: (error: any) => {
      toast.error(`Could not save: ${error.response?.data?.detail || error.message}`);
    },
  });

  // Another account whose balance agrees on the statement's day: checked.
  const summaryCheckMutation = useMutation({
    mutationFn: (entry: StatementAccount) =>
      reconciliationAPI.complete({
        account_id: entry.app_account_id!,
        validation_date: entry.date,
        actual_balance: entry.balance,
        from_summary: true,
      }),
    onSuccess: (_, entry) => {
      toast.success(`${entry.app_account_name}: checked on ${formatDay(entry.date)}`);
      queryClient.invalidateQueries({ queryKey: ['accounts'] });
      queryClient.invalidateQueries({ queryKey: ['month-close'] });
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
      compare();
    },
    onError: (error: any) => {
      toast.error(`Could not save: ${error.response?.data?.detail || error.message}`);
    },
  });

  // Compare another account of the statement, with the same file.
  const compareOther = (accountId: number) => {
    setSelectedAccountId(String(accountId));
    setStartDate('');
    setEndDate('');
    uploadMutation.mutate(accountId);
  };

  const isPdf = (file: File | null) => !!file && file.name.toLowerCase().endsWith('.pdf');

  // A PDF is read as it is; a CSV first shows its columns when its layout is new.
  const compare = () => {
    if (!selectedFile) return;
    if (isPdf(selectedFile)) uploadMutation.mutate(undefined);
    else inspectMutation.mutate(selectedFile);
  };

  // One bank payment found as several purchases (a life insurance's funds).
  const purchasesNote = (detail: MatchDetail) =>
    detail.purchases
      ? `One payment for ${detail.purchases} purchases in ${detail.purchases_account || 'an investment account'}, ${formatCurrency(detail.purchases_total || 0)} together`
      : detail.fee_apart
        ? `The bank's fee of ${formatCurrency(detail.fee_apart)} is entered as its own line`
        : detail.savings_pot != null
          ? `Money to and from the savings pot: ${formatCurrency(detail.savings_pot)} together, its interest`
          : '';

  const bankHint = (idx: number) => reconciliationData?.hints?.bank[String(idx)];
  const appHint = (id: number) => reconciliationData?.hints?.app[String(id)];
  const formatDay = (day: string) => format(new Date(`${day}T12:00:00`), 'd MMM yyyy');

  // Handle ignore actions
  const handleIgnoreCsv = (index: number) => {
    setIgnoredCsvIndices((prev) => new Set(prev).add(index));
  };

  const handleIgnoreSystem = (id: number) => {
    setIgnoredSystemIds((prev) => new Set(prev).add(id));
  };

  // Handle link actions
  const openLinkDialog = (csvIndex: number) => {
    setLinkSearch('');
    setLinkDialogCsvIndex(csvIndex);
  };

  const handleLink = (csvIndex: number, systemId: number) => {
    setLinkedPairs((prev) => new Map(prev).set(csvIndex, systemId));
    setLinkDialogCsvIndex(null);
    setLinkSearch('');
    toast.success('Transaction linked to existing system transaction');
  };

  const handleUnlink = (csvIndex: number) => {
    setLinkedPairs((prev) => {
      const next = new Map(prev);
      next.delete(csvIndex);
      return next;
    });
  };

  // Get filtered lists for display
  const missingFromSystem = useMemo(() => {
    if (!reconciliationData) return [];
    return reconciliationData.missing_from_system.filter(
      (idx) => !ignoredCsvIndices.has(idx) && !addedCsvIndices.has(idx) && !linkedPairs.has(idx)
    );
  }, [reconciliationData, ignoredCsvIndices, addedCsvIndices, linkedPairs]);

  const linkedSystemIds = useMemo(() => new Set(linkedPairs.values()), [linkedPairs]);

  const notInCsv = useMemo(() => {
    if (!reconciliationData) return [];
    return reconciliationData.not_in_csv.filter(
      (id) =>
        !ignoredSystemIds.has(id) &&
        !flaggedSystemIds.has(id) &&
        !linkedSystemIds.has(id) &&
        !deletedSystemIds.has(id)
    );
  }, [reconciliationData, ignoredSystemIds, flaggedSystemIds, linkedSystemIds, deletedSystemIds]);

  // CSV row currently being linked
  const linkCsvTx = useMemo(() => {
    if (linkDialogCsvIndex === null || !reconciliationData) return null;
    return reconciliationData.csv_transactions[linkDialogCsvIndex];
  }, [linkDialogCsvIndex, reconciliationData]);

  // System transaction IDs already matched (auto) to a CSV row — used to badge
  // candidates that are already accounted for elsewhere.
  const matchedSystemIds = useMemo(
    () => new Set((reconciliationData?.matched || []).map((m) => m.system_id)),
    [reconciliationData]
  );

  // Number of days the link dialog looks around the CSV row's date.
  const LINK_DATE_WINDOW_DAYS = 7;

  // Candidate system transactions for linking: every system transaction within
  // ±3 days of the CSV row's date (matched or not), excluding ones already linked
  // this session. Sorted by closeness to the CSV row (amount delta, then date delta).
  const linkCandidates = useMemo(() => {
    if (!linkCsvTx || !reconciliationData) return [];

    const daysBetween = (a: string, b: string) => {
      const d1 = new Date(a).getTime();
      const d2 = new Date(b).getTime();
      if (isNaN(d1) || isNaN(d2)) return Number.MAX_SAFE_INTEGER;
      return Math.abs(Math.round((d1 - d2) / 86400000));
    };

    const search = linkSearch.trim().toLowerCase();

    return reconciliationData.system_transactions
      .filter((tx) => !linkedSystemIds.has(tx.id))
      .map((tx) => {
        const amountDelta = Math.abs(Math.abs(tx.amount) - Math.abs(linkCsvTx.amount));
        const dateDelta = daysBetween(tx.transaction_date, linkCsvTx.date);
        return { tx, amountDelta, dateDelta, isMatched: matchedSystemIds.has(tx.id) };
      })
      .filter((c) => {
        if (c.dateDelta > LINK_DATE_WINDOW_DAYS) return false;
        if (!search) return true;
        const haystack = `${c.tx.destinataire || ''} ${c.tx.description || ''} ${c.tx.type_name || ''} ${c.tx.subtype_name || ''}`.toLowerCase();
        return haystack.includes(search);
      })
      .sort((a, b) => a.amountDelta - b.amountDelta || a.dateDelta - b.dateDelta);
  }, [linkCsvTx, reconciliationData, linkedSystemIds, matchedSystemIds, linkSearch]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Import bank statement</h1>
          <p className="text-sm text-foreground-muted mt-1">
            Upload your bank's statement: the app finds the lines already recorded, shows what is missing, and checks the balance
          </p>
        </div>
      </div>

      {/* Setup Section */}
      <Card className="p-6">
        <h2 className="text-lg font-semibold mb-4 flex items-center gap-2">
          <FileSpreadsheet className="w-5 h-5" />
          Setup
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Account Selection */}
          <div className="space-y-2">
            <Label htmlFor="account">Account</Label>
            <Select value={selectedAccountId} onValueChange={setSelectedAccountId}>
              <SelectTrigger id="account">
                <SelectValue placeholder="Select account" />
              </SelectTrigger>
              <SelectContent>
                <AccountOptions accounts={accountsData} />
              </SelectContent>
            </Select>
          </div>

          {/* File Upload */}
          <div className="space-y-2">
            <Label htmlFor="csv-file">Statement file</Label>
            <Input
              id="csv-file"
              type="file"
              accept=".csv,.pdf"
              onChange={handleFileChange}
              className="cursor-pointer"
            />
            <p className="text-xs text-foreground-muted">
              Your bank's CSV file (Revolut's included), or the PDF statement of Trade Republic or Caisse d'Épargne
            </p>
          </div>
        </div>

        {/* The dates come from the file; changing them is the exception. */}
        {selectedAccountId && selectedFile && (
          <div className="mt-4 text-sm" data-testid="statement-preview">
            {previewLoading ? (
              <span className="text-foreground-muted">Reading the dates of the statement…</span>
            ) : preview ? (
              <>
                <p>
                  {preview.bank ? `${preview.bank} statement` : 'Statement'}
                  {preview.first_day && preview.last_day
                    ? ` from ${formatDay(preview.first_day)} to ${formatDay(preview.last_day)}`
                    : ''}
                  {preview.lines > 0
                    ? `, ${preview.lines} ${preview.lines === 1 ? 'line' : 'lines'} for this account.`
                    : preview.other_accounts > 0
                      ? '. No lines for this account this time: its balance is checked from the statement\'s summary.'
                      : '.'}
                </p>
                {!showDates && (
                  <p className="text-foreground-muted">
                    {preview.first_day && preview.start > preview.first_day
                      ? `Compares from ${formatDay(preview.start)}, the day after your last check that agreed, to ${formatDay(preview.end)}.`
                      : `Compares the whole statement${preview.last_check ? ` (your last check that agreed: ${formatDay(preview.last_check)})` : ''}.`}{' '}
                    <button
                      type="button"
                      className="text-primary underline underline-offset-2"
                      onClick={() => {
                        setStartDate(preview.start);
                        setEndDate(preview.end);
                        setShowDates(true);
                      }}
                    >
                      Change the dates
                    </button>
                  </p>
                )}
              </>
            ) : (
              !showDates && (
                <p className="text-foreground-muted">
                  The dates are read from the file when you compare.{' '}
                  <button
                    type="button"
                    className="text-primary underline underline-offset-2"
                    onClick={() => setShowDates(true)}
                  >
                    Choose the dates
                  </button>
                </p>
              )
            )}
          </div>
        )}

        {showDates && (
          <div className="mt-4 grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
            <div className="space-y-2">
              <Label htmlFor="start-date">From</Label>
              <Input
                id="start-date"
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="end-date">To</Label>
              <Input
                id="end-date"
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
              />
            </div>
            <Button
              variant="ghost"
              onClick={() => {
                setStartDate('');
                setEndDate('');
                setShowDates(false);
              }}
            >
              Use the dates of the statement
            </Button>
          </div>
        )}

        {selectedFile && (
          <div className="mt-4 p-3 bg-surface rounded-lg flex items-center justify-between">
            <div className="flex items-center gap-2">
              <FileSpreadsheet className="w-5 h-5 text-primary" />
              <span className="text-sm">{selectedFile.name}</span>
              <span className="text-xs text-foreground-muted">
                ({(selectedFile.size / 1024).toFixed(1)} KB)
              </span>
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setSelectedFile(null)}
            >
              <X className="w-4 h-4" />
            </Button>
          </div>
        )}

        <div className="mt-4 flex justify-end">
          <Button
            onClick={compare}
            disabled={
              !selectedAccountId ||
              !selectedFile ||
              uploadMutation.isPending ||
              inspectMutation.isPending
            }
          >
            {uploadMutation.isPending || inspectMutation.isPending ? (
              <>
                <Spinner className="w-4 h-4 mr-2" />
                Processing...
              </>
            ) : (
              <>
                <Upload className="w-4 h-4 mr-2" />
                Upload & Compare
              </>
            )}
          </Button>
        </div>
      </Card>

      {/* Results Section */}
      {reconciliationData && (
        <>
          {/* Summary */}
          <Card className="p-6">
            {(() => {
              const check = reconciliationData.balance_check;
              const period = reconciliationData.period;
              return (
                <>
                  <h2 className="text-lg font-semibold">
                    {check
                      ? check.agrees
                        ? `The app agrees with the statement on ${formatDay(check.date)}`
                        : `The app is ${formatCurrency(Math.abs(check.difference))} ${check.difference < 0 ? 'below' : 'above'} the statement on ${formatDay(check.date)}`
                      : 'Summary'}
                  </h2>
                  {period && (
                    <p className="text-sm text-foreground-muted mt-1">
                      {reconciliationData.statement?.bank ? `${reconciliationData.statement.bank} statement, ` : ''}
                      lines from {formatDay(period.start)} to {formatDay(period.end)}
                    </p>
                  )}
                </>
              );
            })()}
            <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-5 gap-4 mt-4">
              <div className="text-center p-3 bg-success/10 rounded-lg">
                <div className="text-2xl font-bold text-success">{reconciliationData.summary.matched}</div>
                <div className="text-sm text-foreground-muted">Found in the app</div>
              </div>
              <div className="text-center p-3 bg-info/10 rounded-lg">
                <div className="text-2xl font-bold text-info">{linkedPairs.size}</div>
                <div className="text-sm text-foreground-muted">Linked by you</div>
              </div>
              <div className="text-center p-3 bg-warning/10 rounded-lg">
                <div className="text-2xl font-bold text-warning">{missingFromSystem.length}</div>
                <div className="text-sm text-foreground-muted">Not in the app</div>
              </div>
              <div className="text-center p-3 bg-error/10 rounded-lg">
                <div className="text-2xl font-bold text-error">{notInCsv.length}</div>
                <div className="text-sm text-foreground-muted">Not on the statement</div>
              </div>
              <div className="text-center p-3 bg-surface rounded-lg">
                <div className="text-2xl font-bold">{reconciliationData.summary.total_csv} / {reconciliationData.summary.total_system}</div>
                <div className="text-sm text-foreground-muted">Lines: statement / app</div>
              </div>
            </div>

            {reconciliationData.balance_check ? (
              <div className="mt-4 p-4 bg-surface rounded-lg space-y-3">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <div className="text-sm text-foreground-muted">
                      Statement balance on {formatDay(reconciliationData.balance_check.date)}
                    </div>
                    <div className="text-xl font-bold tabular-nums">{formatCurrency(reconciliationData.balance_check.statement)}</div>
                  </div>
                  <ArrowRight className="w-6 h-6 text-foreground-muted" />
                  <div>
                    <div className="text-sm text-foreground-muted">In the app that day</div>
                    <div className="text-xl font-bold tabular-nums">{formatCurrency(reconciliationData.balance_check.app)}</div>
                  </div>
                  <ArrowRight className="w-6 h-6 text-foreground-muted" />
                  <div>
                    <div className="text-sm text-foreground-muted">Difference</div>
                    <div className={`text-xl font-bold tabular-nums ${reconciliationData.balance_check.agrees ? 'text-success' : 'text-error'}`}>
                      {formatCurrency(reconciliationData.balance_check.difference)}
                    </div>
                  </div>
                </div>
                {!reconciliationData.balance_check.agrees && (
                  <p className="text-sm text-foreground-muted">
                    {reconciliationData.balance_check.last_agreed
                      ? `The balances last agreed at the end of ${formatDay(reconciliationData.balance_check.last_agreed)}: the lines below, from that day on, explain the difference.`
                      : 'The balances did not agree at the start either: check the account\'s opening balance, or start from an earlier statement.'}
                  </p>
                )}
              </div>
            ) : reconciliationData.csv_ending_balance !== null && selectedAccount && (
              <div className="mt-4 p-4 bg-surface rounded-lg">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-sm text-foreground-muted">Statement balance</div>
                    <div className="text-xl font-bold">{formatCurrency(reconciliationData.csv_ending_balance)}</div>
                  </div>
                  <ArrowRight className="w-6 h-6 text-foreground-muted" />
                  <div>
                    <div className="text-sm text-foreground-muted">Balance in the app</div>
                    <div className="text-xl font-bold">{formatCurrency(selectedAccount.balance)}</div>
                  </div>
                </div>
              </div>
            )}

            {reconciliationData.balance_check && (
              <div className="mt-3 flex justify-end">
                <Button variant="outline" size="sm" onClick={compare} disabled={uploadMutation.isPending}>
                  Compare again
                </Button>
              </div>
            )}

            {reconciliationData.parse_errors && reconciliationData.parse_errors.length > 0 && (
              <div className="mt-4 p-4 bg-warning/10 rounded-lg">
                <div className="text-sm font-medium text-warning mb-2">Parse Errors ({reconciliationData.parse_errors.length})</div>
                <div className="text-xs text-foreground-muted max-h-24 overflow-y-auto">
                  {reconciliationData.parse_errors.slice(0, 5).map((err, idx) => (
                    <div key={idx}>{err}</div>
                  ))}
                  {reconciliationData.parse_errors.length > 5 && (
                    <div>... and {reconciliationData.parse_errors.length - 5} more</div>
                  )}
                </div>
              </div>
            )}
          </Card>

          {/* Every account of the statement (Caisse d'Épargne): its balance on the
              statement's day, from the summary, against the app's. */}
          {reconciliationData.accounts_check && reconciliationData.accounts_check.length > 1 && (() => {
            const entries = reconciliationData.accounts_check;
            const differ = entries.filter((e) => e.app_account_id && !e.agrees).length;
            return (
              <Card className="p-6">
                <div data-testid="statement-accounts">
                <h2 className="text-lg font-semibold">
                  {differ === 0
                    ? 'All accounts on this statement agree with the app'
                    : `Accounts on this statement: ${differ} ${differ === 1 ? 'differs' : 'differ'} from the app`}
                </h2>
                <p className="text-sm text-foreground-muted mt-1 mb-4">
                  The balance of each account on {formatDay(entries[0].date)}, from the statement's summary, and the app's that day. Choose the app account once: it is remembered.
                </p>
                <div className="space-y-3">
                  {entries.map((entry) => {
                    const compared = String(entry.app_account_id) === selectedAccountId;
                    const checked = !!entry.checked_on && entry.checked_on >= entry.date;
                    return (
                      <div
                        key={entry.number}
                        className="grid grid-cols-1 md:grid-cols-[1fr_1.4fr_7rem_7rem_1.2fr] gap-3 items-center p-3 bg-surface rounded-lg"
                      >
                        <div>
                          <div className="font-medium">{entry.label}</div>
                          {/^\d+$/.test(entry.number) && (
                            <div className="text-xs text-foreground-muted">No. …{entry.number.slice(-4)}</div>
                          )}
                        </div>
                        <div>
                          <Select
                            value={entry.app_account_id ? String(entry.app_account_id) : 'none'}
                            onValueChange={(value) =>
                              statementAccountMutation.mutate({
                                number: entry.number,
                                accountId: value === 'none' ? null : parseInt(value),
                              })
                            }
                            disabled={statementAccountMutation.isPending || uploadMutation.isPending}
                          >
                            <SelectTrigger aria-label={`App account for ${entry.label}`}>
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="none">Not in the app</SelectItem>
                              <AccountOptions accounts={accountsData} />
                            </SelectContent>
                          </Select>
                          {entry.how === 'guessed' && (
                            <div className="text-xs text-foreground-muted mt-1">Recognised by its name: change it if it is not this one</div>
                          )}
                        </div>
                        <div className="md:text-right">
                          <div className="text-xs text-foreground-muted">Statement</div>
                          <div className="font-medium tabular-nums">{formatCurrency(entry.balance)}</div>
                        </div>
                        <div className="md:text-right">
                          <div className="text-xs text-foreground-muted">In the app</div>
                          <div className="font-medium tabular-nums">
                            {entry.app_balance !== null ? formatCurrency(entry.app_balance) : '—'}
                          </div>
                        </div>
                        <div className="md:text-right text-sm">
                          {!entry.app_account_id ? (
                            <span className="text-foreground-muted">Not compared</span>
                          ) : entry.agrees ? (
                            compared ? (
                              <span className="text-success">Agrees: this is the account compared above</span>
                            ) : checked ? (
                              <span className="text-success">Agrees, checked</span>
                            ) : (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => summaryCheckMutation.mutate(entry)}
                                disabled={summaryCheckMutation.isPending}
                              >
                                <Check className="w-4 h-4 mr-1" />
                                Agrees: mark as checked
                              </Button>
                            )
                          ) : (
                            <div className="space-y-1">
                              <div className="text-error">
                                The app is {formatCurrency(Math.abs(entry.difference || 0))} {(entry.difference || 0) < 0 ? 'below' : 'above'}
                              </div>
                              {!compared && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => compareOther(entry.app_account_id!)}
                                  disabled={uploadMutation.isPending}
                                >
                                  Compare its lines
                                </Button>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
                </div>
              </Card>
            );
          })()}

          {/* Shares check: the statement's buys and sales against the app's trades */}
          {reconciliationData.shares_check && reconciliationData.shares_check.length > 0 && (
            <Card className="p-6">
              <h2 className="text-lg font-semibold">
                {reconciliationData.shares_check.every((l) => Math.abs(l.difference) < 1e-6)
                  ? 'Shares bought: the app agrees with the statement'
                  : (() => {
                      const n = reconciliationData.shares_check.filter((l) => Math.abs(l.difference) >= 1e-6).length;
                      return `Shares bought: ${n} ${n === 1 ? 'security differs' : 'securities differ'} from the statement`;
                    })()}
              </h2>
              <p className="text-sm text-foreground-muted mt-1 mb-4">
                The number of shares bought (minus sold) in this period, by security. A missing purchase is in the list below: "Add" opens it as a trade.
              </p>
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Security</TableHead>
                      <TableHead className="text-right">On the statement</TableHead>
                      <TableHead className="text-right">In the app</TableHead>
                      <TableHead className="text-right">Difference</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {reconciliationData.shares_check.map((line) => {
                      const same = Math.abs(line.difference) < 1e-6;
                      return (
                        <TableRow key={line.isin}>
                          <TableCell>
                            <div>{line.name}</div>
                            <div className="text-xs text-foreground-muted">
                              {line.holding_id
                                ? `${line.isin} · ${line.account_name}`
                                : `${line.isin} · not in the app: add this security on the Holdings page`}
                            </div>
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {line.statement_shares} <span className="text-xs text-foreground-muted">({line.statement_trades})</span>
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {line.app_shares} <span className="text-xs text-foreground-muted">({line.app_trades})</span>
                          </TableCell>
                          <TableCell className={`text-right tabular-nums ${same ? 'text-success' : 'text-error'}`}>
                            {same ? 'Same' : line.difference.toFixed(6).replace(/0+$/, '')}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            </Card>
          )}

          {/* All Matches (Debug) - Collapsible */}
          {reconciliationData.match_details && reconciliationData.match_details.length > 0 && (
            <Card className="p-6">
              <details>
                <summary className="cursor-pointer text-lg font-semibold mb-4 flex items-center gap-2">
                  <CheckCircle className="w-5 h-5 text-success" />
                  All Matches ({reconciliationData.match_details.length}) - Click to expand
                </summary>
                <div className="mt-4">
                  {isMobile ? (
                    <div className="space-y-3">
                      {reconciliationData.match_details.map((detail, idx) => {
                        const isExpanded = expandedMatch === idx;
                        return (
                          <Card key={idx} className="p-4">
                            <div
                              className="flex items-center justify-between cursor-pointer"
                              onClick={() => setExpandedMatch(isExpanded ? null : idx)}
                            >
                              <div className="flex-1">
                                <div className="flex items-center gap-2 mb-1">
                                  <span className="text-sm text-foreground-muted">{detail.csv_date}</span>
                                  <ArrowRight className="w-4 h-4 text-foreground-muted" />
                                  <span className="text-sm font-mono text-foreground-muted">#{detail.system_id}</span>
                                </div>
                                <div className="flex items-center gap-3">
                                  <span className={`text-base font-medium ${detail.csv_amount < 0 ? 'text-error' : 'text-success'}`}>
                                    {formatCurrency(detail.csv_amount)}
                                  </span>
                                  <ArrowRight className="w-4 h-4 text-foreground-muted" />
                                  <span className={`text-base font-medium ${(detail.system_amount || 0) < 0 ? 'text-error' : 'text-success'}`}>
                                    {detail.system_amount !== null ? formatCurrency(detail.system_amount) : '-'}
                                  </span>
                                </div>
                              </div>
                              {isExpanded ? <ChevronUp className="w-5 h-5 text-foreground-muted" /> : <ChevronDown className="w-5 h-5 text-foreground-muted" />}
                            </div>
                            {isExpanded && (
                              <div className="mt-3 pt-3 border-t border-border space-y-2">
                                <div>
                                  <div className="text-xs text-foreground-muted">CSV Description</div>
                                  <div className="text-sm">{detail.csv_description || '-'}</div>
                                </div>
                                <div>
                                  <div className="text-xs text-foreground-muted">System Recipient</div>
                                  <div className="text-sm">{detail.system_destinataire || '-'}</div>
                                  {purchasesNote(detail) ? (
                                    <div className="text-xs text-foreground-muted">{purchasesNote(detail)}</div>
                                  ) : null}
                                </div>
                                {detail.date_mismatch && (
                                  <div className="flex items-center gap-2 text-warning">
                                    <AlertTriangle className="w-4 h-4" />
                                    <span className="text-xs">Date mismatch ({detail.days_difference} days)</span>
                                  </div>
                                )}
                              </div>
                            )}
                          </Card>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>CSV Date</TableHead>
                            <TableHead className="text-right">CSV Amount</TableHead>
                            <TableHead>CSV Desc</TableHead>
                            <TableHead>→</TableHead>
                            <TableHead>Sys ID</TableHead>
                            <TableHead>Sys Date</TableHead>
                            <TableHead className="text-right">Sys Amount</TableHead>
                            <TableHead>Sys Dest</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {reconciliationData.match_details.map((detail, idx) => (
                            <TableRow key={idx}>
                              <TableCell className="whitespace-nowrap">{detail.csv_date}</TableCell>
                              <TableCell className={`text-right font-medium ${detail.csv_amount < 0 ? 'text-error' : 'text-success'}`}>
                                {formatCurrency(detail.csv_amount)}
                              </TableCell>
                              <TableCell className="truncate" title={detail.csv_description}>
                                {detail.csv_description || '-'}
                              </TableCell>
                              <TableCell><ArrowRight className="w-4 h-4 text-foreground-muted" /></TableCell>
                              <TableCell className="font-mono text-sm">#{detail.system_id}</TableCell>
                              <TableCell className="whitespace-nowrap">{detail.system_date || '-'}</TableCell>
                              <TableCell className={`text-right font-medium ${(detail.system_amount || 0) < 0 ? 'text-error' : 'text-success'}`}>
                                {detail.system_amount !== null ? formatCurrency(detail.system_amount) : '-'}
                              </TableCell>
                              <TableCell className="truncate" title={detail.system_destinataire || ''}>
                                {detail.system_destinataire || '-'}
                                {purchasesNote(detail) ? (
                                  <div className="text-xs text-foreground-muted">{purchasesNote(detail)}</div>
                                ) : null}
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  )}
                </div>
              </details>
            </Card>
          )}

          {/* Missing from System Table */}
          {missingFromSystem.length > 0 && (
            <Card className="p-6">
              <h2 className="text-lg font-semibold mb-4 flex items-center gap-2">
                <AlertTriangle className="w-5 h-5 text-warning" />
                On the statement, not in the app ({missingFromSystem.length})
              </h2>
              <p className="text-sm text-foreground-muted mb-4">
                Add each one, or link it to a line you entered differently. Purchases of shares open as an investment trade.
              </p>

              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Date</TableHead>
                      <TableHead>Type</TableHead>
                      <TableHead className="text-right">Amount</TableHead>
                      <TableHead hiddenOnMobile>Description</TableHead>
                      <TableHead className="text-center">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {missingFromSystem.map((idx) => {
                      const tx = reconciliationData.csv_transactions[idx];
                      return (
                        <TableRow key={idx}>
                          <TableCell className="whitespace-nowrap">{tx.original_date}</TableCell>
                          <TableCell>
                            <Badge variant="outline">{tx.type}</Badge>
                          </TableCell>
                          <TableCell className={`text-right font-medium ${tx.amount < 0 ? 'text-error' : 'text-success'}`}>
                            {formatCurrency(tx.amount)}
                          </TableCell>
                          <TableCell hiddenOnMobile title={tx.description}>
                            {tx.description}
                            {(() => {
                              const hint = bankHint(idx);
                              if (hint?.kind === 'cancels_out' && hint.with_index !== undefined) {
                                const other = reconciliationData.csv_transactions[hint.with_index];
                                return (
                                  <div className="text-xs text-foreground-muted mt-1">
                                    Sent back by the same person on {formatDay(other.date)} ({formatCurrency(other.amount)}): together they change nothing, there is nothing to add.
                                  </div>
                                );
                              }
                              if (hint?.kind === 'savings_pot' && hint.net !== undefined) {
                                return (
                                  <div className="text-xs text-foreground-muted mt-1">
                                    Money to or from your savings pot: its {hint.count} lines come to {formatCurrency(hint.net)} together, the interest it earned. Add that once, as income, and they all count as found.
                                  </div>
                                );
                              }
                              if (hint?.kind === 'trade_cost' && hint.missing !== undefined) {
                                return (
                                  <div className="text-xs text-warning mt-1">
                                    The purchase is in the app without {formatCurrency(hint.missing)} of tax or fees: see "In the app, not on the statement"
                                  </div>
                                );
                              }
                              if (hint?.kind === 'ipo' && hint.with_index !== undefined && hint.net !== undefined) {
                                const other = reconciliationData.csv_transactions[hint.with_index];
                                return (
                                  <div className="text-xs text-foreground-muted mt-1">
                                    Shares of a new listing: with the line of {formatDay(other.date)} ({formatCurrency(other.amount)}), {formatCurrency(hint.net)} paid for the shares, tax included. Add it once, as the purchase.
                                  </div>
                                );
                              }
                              if (hint?.kind === 'amount_differs') {
                                return (
                                  <div className="text-xs text-warning mt-1">
                                    Probably the line entered with a different amount (see "Not on the statement")
                                  </div>
                                );
                              }
                              return null;
                            })()}
                          </TableCell>
                          <TableCell>
                            <div className="flex gap-2 justify-center">
                              <Button size="sm" onClick={() => handleAddTransaction(idx)}>
                                <Plus className="w-4 h-4 mr-1" /> Add
                              </Button>
                              <Button size="sm" variant="outline" onClick={() => openLinkDialog(idx)}>
                                <Link2 className="w-4 h-4 mr-1" /> Link
                              </Button>
                              <Button size="sm" variant="ghost" onClick={() => handleIgnoreCsv(idx)}>
                                <EyeOff className="w-4 h-4 mr-1" /> Ignore
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            </Card>
          )}

          {/* Not in CSV Table */}
          {notInCsv.length > 0 && (
            <Card className="p-6">
              <h2 className="text-lg font-semibold mb-4 flex items-center gap-2">
                <XCircle className="w-5 h-5 text-error" />
                In the app, not on the statement ({notInCsv.length})
              </h2>
              <p className="text-sm text-foreground-muted mb-4">
                Lines the bank does not show in this period. Delete a line entered twice; correct a wrong amount; flag the others to look at later.
              </p>

              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Date</TableHead>
                      <TableHead>Category</TableHead>
                      <TableHead className="text-right">Amount</TableHead>
                      <TableHead hiddenOnMobile>Recipient</TableHead>
                      <TableHead className="text-center">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {notInCsv.map((id) => {
                      const tx = reconciliationData.system_transactions.find((t) => t.id === id);
                      if (!tx) return null;
                      return (
                        <TableRow key={id}>
                          <TableCell className="whitespace-nowrap">
                            {format(new Date(tx.transaction_date), 'MMM dd, yyyy')}
                          </TableCell>
                          <TableCell>
                            <Badge>{tx.type_name}</Badge>
                            {tx.subtype_name && (
                              <span className="text-xs text-foreground-muted ml-1">/ {tx.subtype_name}</span>
                            )}
                          </TableCell>
                          <TableCell className={`text-right font-medium ${tx.amount < 0 ? 'text-error' : 'text-success'}`}>
                            {formatCurrency(tx.amount)}
                          </TableCell>
                          <TableCell hiddenOnMobile title={tx.destinataire || tx.description || ''}>
                            {tx.destinataire || tx.description || '-'}
                            {(() => {
                              const hint = appHint(id);
                              if (hint?.kind === 'duplicate' && hint.other_date) {
                                return (
                                  <div className="text-xs text-warning mt-1">
                                    Probably entered twice: the same amount and payee on {formatDay(hint.other_date)} is on the statement
                                  </div>
                                );
                              }
                              if (hint?.kind === 'trade_cost' && hint.missing !== undefined && hint.bank_amount !== undefined) {
                                return (
                                  <div className="mt-1 space-y-1">
                                    <div className="text-xs text-warning">
                                      The bank took {formatCurrency(Math.abs(hint.bank_amount))} for this purchase: {formatCurrency(hint.missing)} of tax or fees is missing from the trade
                                    </div>
                                    <div className="text-xs text-foreground-muted">
                                      {hint.reason === 'savings_plan'
                                        ? 'Our rule (not the bank\'s): savings plans have no fee at Trade Republic, so this is probably tax.'
                                        : hint.reason === 'order_fee'
                                          ? 'Our rule (not the bank\'s): an order at Trade Republic pays a 1 € fee, so this is probably fees.'
                                          : 'Our rule cannot tell: the statement does not say whether it is tax or fees. Choose.'}
                                    </div>
                                  </div>
                                );
                              }
                              if (hint?.kind === 'amount_differs' && hint.bank_amount !== undefined) {
                                return (
                                  <div className="text-xs text-warning mt-1">
                                    The statement says {formatCurrency(hint.bank_amount)}: the amount entered is probably wrong
                                  </div>
                                );
                              }
                              return null;
                            })()}
                          </TableCell>
                          <TableCell>
                            <div className="flex gap-2 justify-center">
                              {appHint(id)?.kind === 'duplicate' && (
                                <Button size="sm" variant="destructive" onClick={() => setDeleteCandidate(tx)}>
                                  <Trash2 className="w-4 h-4 mr-1" /> Delete
                                </Button>
                              )}
                              {(() => {
                                const hint = appHint(id);
                                if (hint?.kind !== 'trade_cost' || !hint.trade_id || hint.missing === undefined) return null;
                                return (['fees', 'tax'] as const).map((as) => (
                                  <Button
                                    key={as}
                                    size="sm"
                                    variant={hint.suggest === as ? 'default' : 'outline'}
                                    disabled={tradeCostMutation.isPending || uploadMutation.isPending}
                                    onClick={() =>
                                      tradeCostMutation.mutate({ trade_id: hint.trade_id!, amount: hint.missing!, add_as: as })
                                    }
                                  >
                                    Add {formatCurrency(hint.missing!)} as {as}
                                  </Button>
                                ));
                              })()}
                              {appHint(id)?.kind === 'amount_differs' && (
                                <Button size="sm" onClick={() => openEdit(tx)}>
                                  <Pencil className="w-4 h-4 mr-1" /> Correct
                                </Button>
                              )}
                              <Button
                                size="sm"
                                variant="warning"
                                onClick={() => flagMutation.mutate(id)}
                                disabled={flagMutation.isPending}
                              >
                                <Flag className="w-4 h-4 mr-1" /> Flag
                              </Button>
                              <Button size="sm" variant="ghost" onClick={() => handleIgnoreSystem(id)}>
                                <EyeOff className="w-4 h-4 mr-1" /> Ignore
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            </Card>
          )}

          {/* Linked Pairs Table */}
          {linkedPairs.size > 0 && (
            <Card className="p-6">
              <h2 className="text-lg font-semibold mb-4 flex items-center gap-2">
                <Link2 className="w-5 h-5 text-info" />
                Linked ({linkedPairs.size})
              </h2>
              <p className="text-sm text-foreground-muted mb-4">
                These CSV rows were manually matched to existing system transactions for this session.
              </p>

              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>CSV Date</TableHead>
                      <TableHead className="text-right">CSV Amount</TableHead>
                      <TableHead hiddenOnMobile>CSV Description</TableHead>
                      <TableHead>→</TableHead>
                      <TableHead>System</TableHead>
                      <TableHead className="text-right">Sys Amount</TableHead>
                      <TableHead className="text-center">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {Array.from(linkedPairs.entries()).map(([csvIndex, systemId]) => {
                      const csvTx = reconciliationData.csv_transactions[csvIndex];
                      const sysTx = reconciliationData.system_transactions.find((t) => t.id === systemId);
                      if (!csvTx) return null;
                      return (
                        <TableRow key={csvIndex}>
                          <TableCell className="whitespace-nowrap">{csvTx.original_date}</TableCell>
                          <TableCell className={`text-right font-medium ${csvTx.amount < 0 ? 'text-error' : 'text-success'}`}>
                            {formatCurrency(csvTx.amount)}
                          </TableCell>
                          <TableCell hiddenOnMobile title={csvTx.description}>
                            {csvTx.description || '-'}
                          </TableCell>
                          <TableCell><ArrowRight className="w-4 h-4 text-foreground-muted" /></TableCell>
                          <TableCell className="font-mono text-sm whitespace-nowrap">
                            #{systemId}
                            {sysTx && (
                              <span className="ml-1 font-sans text-foreground-muted">
                                {sysTx.destinataire || sysTx.type_name || ''}
                              </span>
                            )}
                          </TableCell>
                          <TableCell className={`text-right font-medium ${(sysTx?.amount || 0) < 0 ? 'text-error' : 'text-success'}`}>
                            {sysTx ? formatCurrency(sysTx.amount) : '-'}
                          </TableCell>
                          <TableCell>
                            <div className="flex justify-center">
                              <Button size="sm" variant="ghost" onClick={() => handleUnlink(csvIndex)}>
                                <X className="w-4 h-4 mr-1" /> Unlink
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            </Card>
          )}

          {/* Complete Section */}
          <Card className="p-6">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-lg font-semibold">Done with this statement?</h2>
                <p className="text-sm text-foreground-muted">
                  Mark the account as checked on the statement's last day: the next import starts the day after.
                </p>
              </div>
              <Button size="lg" onClick={() => setCompleteDialog(true)}>
                <CheckCircle className="w-5 h-5 mr-2" />
                Mark as checked
              </Button>
            </div>
          </Card>
        </>
      )}

      {/* Link Dialog */}
      <Dialog open={linkDialogCsvIndex !== null} onOpenChange={(open) => { if (!open) { setLinkDialogCsvIndex(null); setLinkSearch(''); } }}>
        <DialogContent size="full">
          <DialogHeader>
            <DialogTitle>Link to Existing Transaction</DialogTitle>
            <DialogDescription>
              Match this bank row to a system transaction the auto-matcher missed (e.g. amount or date differs). This is for reconciliation only — the system transaction is left unchanged.
            </DialogDescription>
          </DialogHeader>

          {linkCsvTx && (
            <div className="space-y-4">
              {/* CSV row being linked */}
              <div className="p-3 bg-surface rounded-lg flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="text-xs text-foreground-muted">Bank row</div>
                  <div className="text-sm truncate" title={linkCsvTx.description}>
                    {linkCsvTx.original_date} · {linkCsvTx.description || linkCsvTx.type || '-'}
                  </div>
                </div>
                <div className={`text-lg font-bold whitespace-nowrap ${linkCsvTx.amount < 0 ? 'text-error' : 'text-success'}`}>
                  {formatCurrency(linkCsvTx.amount)}
                </div>
              </div>

              {/* Search */}
              <div className="space-y-2">
                <Label htmlFor="link-search">Search candidates</Label>
                <Input
                  id="link-search"
                  value={linkSearch}
                  onChange={(e) => setLinkSearch(e.target.value)}
                  placeholder="Filter by recipient, description, category..."
                />
              </div>

              {/* Candidate list */}
              <div>
                <Label>System transactions within ±{LINK_DATE_WINDOW_DAYS} days ({linkCandidates.length})</Label>
                <div className="mt-2 max-h-80 overflow-y-auto border border-border rounded-lg divide-y divide-border">
                  {linkCandidates.length === 0 ? (
                    <div className="p-6 text-center text-sm text-foreground-muted">
                      No system transactions within ±{LINK_DATE_WINDOW_DAYS} days of {linkCsvTx.date}.
                    </div>
                  ) : (
                    linkCandidates.map(({ tx, amountDelta, dateDelta, isMatched }) => (
                      <div
                        key={tx.id}
                        className="flex items-center gap-3 p-3 hover:bg-surface"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className={`font-medium ${tx.amount < 0 ? 'text-error' : 'text-success'}`}>
                              {formatCurrency(tx.amount)}
                            </span>
                            {amountDelta < 0.01 ? (
                              <Badge variant="outline" className="text-success border-success">amount ✓</Badge>
                            ) : (
                              <Badge variant="outline" className="text-warning border-warning">Δ {formatCurrency(amountDelta)}</Badge>
                            )}
                            <Badge variant="outline" className="text-foreground-muted">{dateDelta}d</Badge>
                            {isMatched && (
                              <Badge variant="outline" className="text-info border-info">already matched</Badge>
                            )}
                          </div>
                          <div className="text-sm text-foreground-muted truncate mt-0.5" title={tx.destinataire || tx.description || ''}>
                            {format(new Date(tx.transaction_date), 'MMM dd, yyyy')} · {tx.destinataire || tx.description || tx.type_name || '-'}
                          </div>
                        </div>
                        <Button size="sm" className="shrink-0" onClick={() => handleLink(linkDialogCsvIndex!, tx.id)}>
                          <Link2 className="w-4 h-4 mr-1" /> Link
                        </Button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => { setLinkDialogCsvIndex(null); setLinkSearch(''); }}>
              Cancel
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete a line entered twice */}
      <Dialog open={deleteCandidate !== null} onOpenChange={(open) => { if (!open) setDeleteCandidate(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete this line?</DialogTitle>
            <DialogDescription>
              {deleteCandidate &&
                `${formatDay(deleteCandidate.transaction_date)} · ${deleteCandidate.destinataire || deleteCandidate.description || ''} · ${formatCurrency(deleteCandidate.amount)}. The same line stays in the app once. A transfer is deleted on both accounts.`}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteCandidate(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => deleteCandidate && deleteMutation.mutate(deleteCandidate.id)}
              disabled={deleteMutation.isPending}
            >
              <Trash2 className="w-4 h-4 mr-2" /> Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Complete Confirmation Dialog */}
      <Dialog open={completeDialog} onOpenChange={setCompleteDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Mark as checked</DialogTitle>
            <DialogDescription>
              {reconciliationData?.balance_check
                ? reconciliationData.balance_check.agrees
                  ? `The account is marked as right on ${formatDay(reconciliationData.balance_check.date)}. The next import starts the day after.`
                  : `The balances still differ by ${formatCurrency(reconciliationData.balance_check.difference)} on ${formatDay(reconciliationData.balance_check.date)}. Saved as "not matching", the next import starts again after your last good check.`
                : 'The statement and its result are recorded on the account.'}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
              <div>
                <span className="text-foreground-muted">Matched:</span>
                <span className="ml-2 font-medium">{reconciliationData?.summary.matched || 0}</span>
              </div>
              <div>
                <span className="text-foreground-muted">Linked:</span>
                <span className="ml-2 font-medium text-info">{linkedPairs.size}</span>
              </div>
              <div>
                <span className="text-foreground-muted">Added:</span>
                <span className="ml-2 font-medium text-success">{addedCsvIndices.size}</span>
              </div>
              <div>
                <span className="text-foreground-muted">Flagged:</span>
                <span className="ml-2 font-medium text-warning">{flaggedSystemIds.size}</span>
              </div>
              <div>
                <span className="text-foreground-muted">Ignored:</span>
                <span className="ml-2 font-medium">{ignoredCsvIndices.size + ignoredSystemIds.size}</span>
              </div>
            </div>

            {reconciliationData?.csv_ending_balance !== null && (
              <div className="p-3 bg-surface rounded-lg">
                <div className="text-sm text-foreground-muted mb-1">Statement balance</div>
                <div className="text-lg font-bold">{formatCurrency(reconciliationData?.csv_ending_balance || 0)}</div>
              </div>
            )}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setCompleteDialog(false)}>
              Cancel
            </Button>
            <Button onClick={() => completeMutation.mutate()} disabled={completeMutation.isPending}>
              {completeMutation.isPending ? (
                <>
                  <Spinner className="w-4 h-4 mr-2" /> Saving...
                </>
              ) : (
                <>
                  <Check className="w-4 h-4 mr-2" /> Mark as checked
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {inspection && (
        <ColumnMappingDialog
          open={mappingOpen}
          inspection={inspection}
          defaultName={
            accountsData?.find(
              (a: any) => a.id.toString() === selectedAccountId
            )?.bank_name || ''
          }
          saving={saveProfileMutation.isPending}
          onCancel={() => setMappingOpen(false)}
          onSave={(profile) => saveProfileMutation.mutate(profile)}
        />
      )}
    </div>
  );
}
