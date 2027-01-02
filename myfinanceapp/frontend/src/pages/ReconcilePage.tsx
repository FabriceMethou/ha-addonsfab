import { useState, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import { formatCurrency as formatCurrencyUtil } from '../lib/utils';
import { useToast } from '../contexts/ToastContext';
import { useIsMobile } from '../hooks/useBreakpoint';
import ColumnMappingDialog, {
  type CsvInspection,
} from '../components/ColumnMappingDialog';
import {
  reconciliationAPI,
  settingsAPI,
  transactionsAPI,
} from '../services/api';
import { useTransactionDialog } from '../components/TransactionDialog';
import StatementSetup from "../components/reconcile/StatementSetup";
import StatementResults from "../components/reconcile/StatementResults";
import LinkLineDialog from "../components/reconcile/LinkLineDialog";
import ConfirmDialog from "../components/ConfirmDialog";
import CompleteDialog from "../components/reconcile/CompleteDialog";
import { SystemTransaction, MatchDetail, StatementAccount, StatementPreview, ReconciliationData } from "../components/reconcile/shared";
import { useAccounts } from "../hooks/useLists";
import { useCategoryHierarchy } from "../components/categories/shared";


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

  // The bank line being linked by hand.
  const [linkDialogCsvIndex, setLinkDialogCsvIndex] = useState<number | null>(null);

  // Complete dialog state
  const [completeDialog, setCompleteDialog] = useState(false);
  // The bank's balance, typed when the file does not give one.
  const [typedBalance, setTypedBalance] = useState('');

  // Queries
  const { data: accountsData } = useAccounts();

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
  const { data: categories } = useCategoryHierarchy();

  /** Ask the server what this file looks like before importing it. */
  const inspectMutation = useMutation({
    mutationFn: (file: File) => reconciliationAPI.inspect(file),
    onSuccess: (response) => {
      const data: CsvInspection = response.data;
      setInspection(data);
      if (data.matched_profile || data.builtin) {
        // Layout already known — nothing to ask, go straight to comparing.
        uploadMutation.mutate({});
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
      uploadMutation.mutate({});
    },
    onError: (error: any) => {
      const detail = error.response?.data?.detail || error.message;
      toast.error(`Could not save the layout: ${detail}`);
    },
  });

  // Upload mutation
  const uploadMutation = useMutation({
    // Another account of the same statement, chosen from its summary.
    // `from`: an earlier first day, to see the lines before the last check.
    mutationFn: ({ otherAccountId, from }: { otherAccountId?: number; from?: string } = {}) => {
      if (!selectedFile || !(otherAccountId || selectedAccountId)) {
        throw new Error('Missing file or account');
      }
      return reconciliationAPI.upload(
        otherAccountId || parseInt(selectedAccountId),
        otherAccountId ? '' : from || startDate,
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
      const balance =
        reconciliationData.balance_check?.statement ??
        reconciliationData.csv_ending_balance ??
        (typedBalance.trim() ? Number(typedBalance) : NaN);
      // Never a made-up 0: it was saved as a difference of the whole balance.
      if (!Number.isFinite(balance)) {
        throw new Error("type the balance your bank shows");
      }
      return reconciliationAPI.complete({
        account_id: parseInt(selectedAccountId),
        // The statement's last compared day, with its balance there.
        validation_date:
          reconciliationData.balance_check?.date ||
          reconciliationData.period?.end ||
          format(new Date(), 'yyyy-MM-dd'),
        actual_balance: balance,
        matched_count: reconciliationData.summary.matched + linkedPairs.size,
        added_count: addedCsvIndices.size,
        flagged_count: flaggedSystemIds.size,
      });
    },
    onSuccess: (response) => {
      setCompleteDialog(false);
      setTypedBalance('');
      // Next time, this statement's account is known to be this one.
      const number = reconciliationData?.statement?.account_number;
      if (number && selectedAccountId) {
        reconciliationAPI.saveStatementAccount(number, parseInt(selectedAccountId)).catch(() => {});
      }
      toast.success(
        response.data?.is_match
          ? 'Checked: the next import starts the day after this statement.'
          : `Saved as "not matching", ${formatCurrency(Math.abs(response.data?.difference ?? 0))} apart: the next import starts after your last good check.`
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
    // A dividend of a security found by its ISIN: the investment form's
    // dividend, net amount, as the phone payments page opens it.
    if (csvTx.kind === 'dividend' && csvTx.holding_id && csvTx.investment_account_id && csvTx.amount > 0) {
      openAdd({
        closeOnSave: true,
        description: `From the statement: "${csvTx.description}"`,
        onSaved,
        trade: {
          account_id: String(csvTx.investment_account_id),
          holding_id: String(csvTx.holding_id),
          transaction_type: 'dividend',
          quantity: csvTx.shares_held ? String(csvTx.shares_held) : '',
          price: String(csvTx.amount),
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
        description: 'Add it as the purchase of the shares (choose "Investment: buy, sell, dividend, fee" in the category), tax included.',
        onSaved: () => setAddedCsvIndices((prev) => new Set(prev).add(csvIndex).add(ipo.with_index!)),
      });
      return;
    }
    // A transfer with one of your accounts (found from its IBAN): a transfer.
    const transfer = csvTx.other_account_id
      ? (categories || []).find((c: any) => c.name === 'Transfer')
      : undefined;
    openAdd({
      preset: {
        account_id: selectedAccountId,
        date: csvTx.date,
        amount: Math.abs(csvTx.amount).toString(),
        recipient: csvTx.suggested_recipient || '',
        description: csvTx.description || '',
        ...(transfer ? {
          type_id: String(transfer.id),
          subtype_id: transfer.subtypes?.[0] ? String(transfer.subtypes[0].id) : '',
          recipient: '',
          transfer_account_id: String(csvTx.other_account_id),
        } : {}),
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
      // An older line, from before the days compared: see what is left.
      if (reconciliationData?.before_start?.lines.some((l) => l.transaction?.id === id)) compare();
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
    uploadMutation.mutate({ otherAccountId: accountId });
  };

  // The same statement again, from an earlier day.
  const compareFrom = (day: string) => {
    setStartDate(day);
    setShowDates(true);
    uploadMutation.mutate({ from: day });
  };

  const isPdf = (file: File | null) => !!file && file.name.toLowerCase().endsWith('.pdf');

  // A PDF is read as it is; a CSV first shows its columns when its layout is new.
  const compare = () => {
    if (!selectedFile) return;
    if (isPdf(selectedFile)) uploadMutation.mutate({});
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
  const openLinkDialog = (csvIndex: number) => setLinkDialogCsvIndex(csvIndex);
  // The other way round: an app line not on the statement, to a bank line.
  const [linkSystemId, setLinkSystemId] = useState<number | null>(null);

  const handleLink = (csvIndex: number, systemId: number) => {
    setLinkedPairs((prev) => new Map(prev).set(csvIndex, systemId));
    setLinkDialogCsvIndex(null);
    setLinkSystemId(null);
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


  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-semibold text-foreground">Import bank statement</h1>
          <p className="text-sm text-foreground-muted mt-1">
            Upload your bank's statement: the app finds the lines already recorded, shows what is missing, and checks the balance
          </p>
        </div>
      </div>

      {/* Setup Section */}
      <StatementSetup
        accountsData={accountsData}
        compare={compare}
        endDate={endDate}
        formatDay={formatDay}
        handleFileChange={handleFileChange}
        inspectMutation={inspectMutation}
        preview={preview}
        previewLoading={previewLoading}
        selectedAccountId={selectedAccountId}
        selectedFile={selectedFile}
        setEndDate={setEndDate}
        setSelectedAccountId={setSelectedAccountId}
        setSelectedFile={setSelectedFile}
        setShowDates={setShowDates}
        setStartDate={setStartDate}
        showDates={showDates}
        startDate={startDate}
        uploadMutation={uploadMutation}
      />

      {/* Results Section */}
      <StatementResults
        accountsData={accountsData}
        appHint={appHint}
        bankHint={bankHint}
        compare={compare}
        compareFrom={compareFrom}
        compareOther={compareOther}
        expandedMatch={expandedMatch}
        flagMutation={flagMutation}
        formatCurrency={formatCurrency}
        formatDay={formatDay}
        handleAddTransaction={handleAddTransaction}
        handleIgnoreCsv={handleIgnoreCsv}
        handleIgnoreSystem={handleIgnoreSystem}
        handleUnlink={handleUnlink}
        isMobile={isMobile}
        linkedPairs={linkedPairs}
        missingFromSystem={missingFromSystem}
        notInCsv={notInCsv}
        openEdit={openEdit}
        openLinkDialog={openLinkDialog}
        openLinkFromApp={setLinkSystemId}
        purchasesNote={purchasesNote}
        reconciliationData={reconciliationData}
        selectedAccount={selectedAccount}
        selectedAccountId={selectedAccountId}
        setCompleteDialog={setCompleteDialog}
        setDeleteCandidate={setDeleteCandidate}
        setExpandedMatch={setExpandedMatch}
        statementAccountMutation={statementAccountMutation}
        summaryCheckMutation={summaryCheckMutation}
        tradeCostMutation={tradeCostMutation}
        uploadMutation={uploadMutation}
      />

      {/* Link Dialog */}
      <LinkLineDialog
        csvIndex={linkDialogCsvIndex}
        systemId={linkSystemId}
        openBankLines={missingFromSystem}
        reconciliationData={reconciliationData}
        linkedSystemIds={linkedSystemIds}
        formatCurrency={formatCurrency}
        onLink={handleLink}
        onClose={() => { setLinkDialogCsvIndex(null); setLinkSystemId(null); }}
      />

      {/* Delete a line entered twice */}
      <ConfirmDialog
        open={deleteCandidate !== null}
        onClose={() => setDeleteCandidate(null)}
        title="Delete this line?"
        description={deleteCandidate &&
          `${formatDay(deleteCandidate.transaction_date)} · ${deleteCandidate.destinataire || deleteCandidate.description || ''} · ${formatCurrency(deleteCandidate.amount)}. The same line stays in the app once. A transfer is deleted on both accounts.`}
        onConfirm={() => deleteCandidate && deleteMutation.mutate(deleteCandidate.id)}
        pending={deleteMutation.isPending}
      />

      {/* Complete Confirmation Dialog */}
      <CompleteDialog
        addedCsvIndices={addedCsvIndices}
        completeDialog={completeDialog}
        typedBalance={typedBalance}
        setTypedBalance={setTypedBalance}
        completeMutation={completeMutation}
        flaggedSystemIds={flaggedSystemIds}
        formatCurrency={formatCurrency}
        formatDay={formatDay}
        ignoredCsvIndices={ignoredCsvIndices}
        ignoredSystemIds={ignoredSystemIds}
        linkedPairs={linkedPairs}
        reconciliationData={reconciliationData}
        setCompleteDialog={setCompleteDialog}
      />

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
