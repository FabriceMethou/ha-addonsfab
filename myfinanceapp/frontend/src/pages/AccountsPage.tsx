import { useState, useEffect } from "react";
import PageHeader from "../components/PageHeader";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { useIsMobile } from "../hooks/useBreakpoint";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  accountsAPI,
  currenciesAPI,
  envelopesAPI,
  settingsAPI,
} from "../services/api";
import { useToast } from "../contexts/ToastContext";
import {
  accountSchema,
  type AccountFormData,
} from "../lib/validations";
import { formatCurrency } from "../lib/utils";
import { format } from "date-fns";
import {
  StatementValueDialog,
  statementNote,
  type StatementTarget,
} from "../components/StatementValueDialog";
import { sumMoney, roundMoney } from "../lib/money";
import {
  Card,
  AccountsSkeleton,
} from "../components/shadcn";
import AccountsList from "../components/accounts/AccountsList";
import NamesTab, { type NamesKind } from "../components/accounts/NamesTab";
import { Building2, Users } from "lucide-react";
import AccountDialog from "../components/accounts/AccountDialog";
import BalanceValidationDialog from "../components/accounts/BalanceValidationDialog";
import ConfirmDialog from "../components/ConfirmDialog";
import { useAccounts, useCurrencies, useOwners } from "../hooks/useLists";

interface TabPanelProps {
  children?: React.ReactNode;
  index: number;
  value: number;
}

function TabPanel({ children, value, index }: TabPanelProps) {
  if (value !== index) return null;
  return <div className="pt-4">{children}</div>;
}

const BANKS: NamesKind = {
  noun: "bank",
  queryKey: "banks",
  alsoRefresh: ["accounts"],
  create: accountsAPI.createBank,
  update: accountsAPI.updateBank,
  remove: accountsAPI.deleteBank,
  placeholder: "e.g. Caisse d'Épargne",
  addHint: "Banks group your accounts.",
  icon: Building2,
};

const OWNERS: NamesKind = {
  noun: "owner",
  queryKey: "owners",
  alsoRefresh: ["accounts", "accounts-summary"],
  create: accountsAPI.createOwner,
  update: accountsAPI.updateOwner,
  remove: accountsAPI.deleteOwner,
  placeholder: "e.g. Katja",
  addHint: "Whose an account is.",
  icon: Users,
};

export default function AccountsPage() {
  const isMobile = useIsMobile();
  const [expandedAccount, setExpandedAccount] = useState<number | null>(null);
  const [tabValue, setTabValue] = useState(0);
  const [accountDialog, setAccountDialog] = useState(false);
  const [editingItem, setEditingItem] = useState<any>(null);
  // An account's currency is fixed once it holds transactions in it.
  const currencyFixed = !!editingItem && editingItem.transaction_count > 0;
  const [deleteConfirm, setDeleteConfirm] = useState<any>(null);
  const [validationDialog, setValidationDialog] = useState(false);
  const [validatingAccount, setValidatingAccount] = useState<any>(null);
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
  const [validationForm, setValidationForm] = useState({
    actual_balance: "",
    notes: "",
  });
  const [validationHistory, setValidationHistory] = useState<any[]>([]);

  const queryClient = useQueryClient();
  const toast = useToast();

  const { data: accountsData, isLoading: accountsLoading } = useAccounts();

  const { data: settings } = useQuery({
    queryKey: ["settings"],
    queryFn: async () => {
      const response = await settingsAPI.getAll();
      return response.data.settings || {};
    },
  });

  const { data: banksData } = useQuery({
    queryKey: ["banks"],
    queryFn: async () => {
      const response = await accountsAPI.getBanks();
      return response.data.banks;
    },
    staleTime: 30 * 60 * 1000,
  });

  const { data: ownersData } = useOwners();

  const { data: summaryData } = useQuery({
    queryKey: ["accounts-summary"],
    queryFn: async () => {
      const response = await accountsAPI.getSummary();
      return response.data.summary;
    },
  });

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

  const { data: currenciesData } = useCurrencies();

  const { data: accountTypesData } = useQuery({
    queryKey: ["account-types"],
    queryFn: async () => {
      const response = await currenciesAPI.getAccountTypes();
      return response.data.account_types;
    },
    staleTime: 30 * 60 * 1000,
  });

  // Account form with validation
  const {
    control: accountControl,
    register: accountRegister,
    handleSubmit: handleAccountSubmit,
    formState: { errors: accountErrors, isValid: isAccountValid },
    reset: resetAccountForm,
    watch: watchAccount,
    setValue: setAccountValue,
    trigger: triggerAccountForm,
  } = useForm<AccountFormData>({
    resolver: zodResolver(accountSchema),
    mode: "onChange",
    defaultValues: {
      name: "",
      bank_id: "",
      owner_id: "",
      account_type: "",
      balance: "",
      currency: "EUR",
      opening_date: "",
      opening_balance: "",
      linked_account_id: "",
    },
  });

  // Mutations
  const createAccountMutation = useMutation({
    mutationFn: (data: any) => accountsAPI.create(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["accounts"] });
      queryClient.invalidateQueries({ queryKey: ["accounts-summary"] });
      setAccountDialog(false);
      resetAccountForm();
      toast.success("Account created successfully!");
    },
    onError: (error: any) => {
      console.error("Failed to create account:", error);
      const errorMessage =
        error.response?.data?.detail || error.message || "Unknown error";
      toast.error(`Failed to create account: ${errorMessage}`);
    },
  });

  const updateAccountMutation = useMutation({
    mutationFn: ({ id, data }: any) => accountsAPI.update(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["accounts"] });
      queryClient.invalidateQueries({ queryKey: ["accounts-summary"] });
      setAccountDialog(false);
      resetAccountForm();
      setEditingItem(null);
      toast.success("Account updated successfully!");
    },
    onError: (error: any) => {
      console.error("Failed to update account:", error);
      const errorMessage =
        error.response?.data?.detail || error.message || "Unknown error";
      toast.error(`Failed to update account: ${errorMessage}`);
    },
  });

  const deleteAccountMutation = useMutation({
    mutationFn: (id: number) => accountsAPI.delete(id),
    onMutate: async (deletedId: number) => {
      // Cancel any outgoing refetches
      await queryClient.cancelQueries({ queryKey: ["accounts"] });

      // Snapshot the previous value
      const previousAccounts = queryClient.getQueryData(["accounts"]);

      // Optimistically remove from the list
      queryClient.setQueryData(["accounts"], (old: any[] | undefined) => {
        if (!old) return old;
        return old.filter((a: any) => a.id !== deletedId);
      });

      // Close UI elements immediately for better UX
      setDeleteConfirm(null);

      // Return context with the previous value
      return { previousAccounts };
    },
    onError: (error: any, _deletedId, context) => {
      // Rollback to previous state on error
      if (context?.previousAccounts) {
        queryClient.setQueryData(["accounts"], context.previousAccounts);
      }
      console.error("Failed to delete account:", error);
      const errorMessage =
        error.response?.data?.detail || error.message || "Unknown error";
      toast.error(`Failed to delete account: ${errorMessage}`);
    },
    onSuccess: () => {
      toast.success("Account deleted successfully!");
    },
    onSettled: () => {
      // Always refetch after error or success to ensure data consistency
      queryClient.invalidateQueries({ queryKey: ["accounts"] });
      queryClient.invalidateQueries({ queryKey: ["accounts-summary"] });
    },
  });

  const handleEditAccount = (account: any) => {
    setEditingItem(account);
    resetAccountForm({
      name: account.name || "",
      bank_id: account.bank_id?.toString() || "",
      owner_id: account.owner_id.toString(),
      account_type: account.account_type,
      balance: account.balance.toString(),
      currency: account.currency,
      opening_date: account.opening_date || "",
      opening_balance: account.opening_balance?.toString() || "",
      linked_account_id: account.linked_account_id?.toString() || "",
    });
    setAccountDialog(true);
    setTimeout(() => triggerAccountForm(), 0);
  };

  const onAccountSubmit = (formData: AccountFormData) => {
    const name = formData.name?.trim() || "";
    const data: any = {
      name,
      bank_id: parseInt(formData.bank_id),
      owner_id: parseInt(formData.owner_id),
      account_type: formData.account_type,
      currency: formData.currency,
    };
    // The balance is set when the account is created; after that it comes from
    // the opening balance and the transactions (the server ignores it on edit).
    if (!editingItem) data.balance = parseFloat(formData.balance);

    if (formData.opening_date) data.opening_date = formData.opening_date;
    if (formData.opening_balance)
      data.opening_balance = parseFloat(formData.opening_balance);
    if (formData.linked_account_id)
      data.linked_account_id = parseInt(formData.linked_account_id);

    if (editingItem) {
      updateAccountMutation.mutate({ id: editingItem.id, data });
    } else {
      createAccountMutation.mutate(data);
    }
  };

  const handleOpenValidation = async (account: any) => {
    setValidatingAccount(account);

    // Round balance to 2 decimal places for non-investment accounts
    // This avoids floating-point precision issues like 1234.5600000000001
    const isInvestment = account.account_type === "investment";
    const formattedBalance = isInvestment
      ? account.balance.toString()
      : parseFloat(account.balance).toFixed(2);

    setValidationForm({
      actual_balance: formattedBalance,
      notes: "",
    });
    setValidationDialog(true);

    try {
      const response = await accountsAPI.getValidations(account.id, 5);
      setValidationHistory(response.data.validations || []);
    } catch {
      setValidationHistory([]);
    }
  };

  const createValidationMutation = useMutation({
    mutationFn: (data: any) => accountsAPI.createValidation(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["accounts"] });
      queryClient.invalidateQueries({ queryKey: ["accounts-summary"] });
      setValidationDialog(false);
      setValidationForm({ actual_balance: "", notes: "" });
      setValidatingAccount(null);
      toast.success("Balance validation saved!");
    },
  });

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

  // Optional: Auto-recalculate balances on page load (when debug setting is enabled)
  useEffect(() => {
    const autoRecalculate = settings?.debug_auto_recalculate === true;
    if (autoRecalculate && accountsData) {
      console.log("[DEBUG] Auto-recalculating balances on page load...");
      accountsAPI
        .recalculateBalances()
        .then((response) => {
          const { accounts_updated } = response.data;
          if (accounts_updated > 0) {
            console.log(
              `[DEBUG] Auto-recalculated ${accounts_updated} account balances`,
            );
            queryClient.invalidateQueries({ queryKey: ["accounts"] });
            queryClient.invalidateQueries({ queryKey: ["accounts-summary"] });
          }
        })
        .catch((error) => {
          console.error("[DEBUG] Auto-recalculate failed:", error);
        });
    }
  }, [accountsData, settings, queryClient]);

  const handleSaveValidation = () => {
    if (!validatingAccount) return;

    const data = {
      account_id: validatingAccount.id,
      validation_date: format(new Date(), "yyyy-MM-dd"),
      actual_balance: parseFloat(validationForm.actual_balance),
      notes: validationForm.notes || null,
    };

    createValidationMutation.mutate(data);
  };


  // Format balance to 2 decimal places (except for investment accounts)
  const formatBalanceInput = (
    value: string,
    isInvestment: boolean = false,
  ): string => {
    if (!value) return value;
    const num = parseFloat(value);
    if (isNaN(num)) return value;
    // Investment accounts can have more precision
    if (isInvestment) return value;
    // Round to 2 decimal places using precise decimal arithmetic
    return roundMoney(num).toString();
  };

  // Watch account form values
  const accountFormValues = watchAccount();

  // Format balance on blur (when user leaves field)
  const handleBalanceBlur = (field: "balance" | "opening_balance") => {
    const value = accountFormValues[field];
    if (!value) return;
    const isInvestment = accountFormValues.account_type === "investment";
    const formatted = formatBalanceInput(value, isInvestment);
    setAccountValue(field, formatted);
  };

  // Calculate summary metrics using precise decimal arithmetic
  // Use summaryData for total balance - it's already converted to display currency by the backend
  const displayCurrency = settings?.display_currency || "EUR";
  const totalBalance = sumMoney(
    summaryData || [],
    (owner: any) => owner.total_balance,
  );
  const totalAccounts = accountsData?.length || 0;

  if (accountsLoading) {
    return <AccountsSkeleton />;
  }

  const tabs = [
    { label: "Accounts" },
    { label: "Banks" },
    { label: "Owners" },
  ];

  return (
    <div className="space-y-6">
      {/* Header: the answer first (DESIGN.md) */}
      <PageHeader
        title="Accounts"
        description={
          accountsLoading
            ? undefined
            : `${formatCurrency(totalBalance, displayCurrency)} across ${totalAccounts} ${totalAccounts === 1 ? "account" : "accounts"}`
        }
      />

      {/* What each person holds; people without an account in one line */}
      {summaryData && summaryData.length > 0 && (() => {
        const holders = summaryData.filter((o: any) => o.account_count > 0);
        const others = summaryData.filter((o: any) => o.account_count === 0);
        return (
          <section aria-labelledby="by-owner">
            <h2 id="by-owner" className="text-lg font-semibold text-foreground mb-3">
              Balances by owner
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
              {holders.map((owner: any) => (
                <Card
                  key={owner.owner_id}
                  className="p-4 sm:p-5 rounded-xl border border-border bg-card/50 backdrop-blur-sm"
                >
                  <p className="text-sm text-foreground-muted">{owner.owner_name}</p>
                  <p className={`mt-1 text-xl sm:text-2xl font-semibold tabular-nums ${owner.total_balance < 0 ? "text-error" : "text-foreground"}`}>
                    {formatCurrency(owner.total_balance)}
                  </p>
                  <p className="text-sm text-foreground-muted">
                    {owner.account_count} account{owner.account_count !== 1 ? "s" : ""}
                  </p>
                </Card>
              ))}
            </div>
            {others.length > 0 && (
              <p className="mt-2 text-sm text-foreground-muted">
                No account yet: {others.map((o: any) => o.owner_name).join(", ")}
              </p>
            )}
          </section>
        );
      })()}

      {/* Tabs */}
      <Card className="rounded-xl border border-border bg-card/50 backdrop-blur-sm overflow-hidden">
        <div className="border-b border-border bg-surface/30">
          <div className="flex">
            {tabs.map((tab, index) => {
              return (
                <button
                  key={index}
                  onClick={() => setTabValue(index)}
                  className={`flex items-center px-4 sm:px-6 h-12 text-sm font-medium border-b-2 transition-[color,background-color,border-color,box-shadow] ${
                    tabValue === index
                      ? "border-primary text-foreground"
                      : "border-transparent text-foreground-muted hover:text-foreground hover:bg-surface-hover"
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Accounts Tab */}
        <TabPanel value={tabValue} index={0}>
          <AccountsList
            accountStatementNote={accountStatementNote}
            accountsData={accountsData}
            expandedAccount={expandedAccount}
            formatCurrency={formatCurrency}
            goalNote={goalNote}
            handleEditAccount={handleEditAccount}
            handleOpenValidation={handleOpenValidation}
            isMobile={isMobile}
            openStatement={openStatement}
            recalculateBalancesMutation={recalculateBalancesMutation}
            resetAccountForm={resetAccountForm}
            setAccountDialog={setAccountDialog}
            setDeleteConfirm={setDeleteConfirm}
            setEditingItem={setEditingItem}
            setExpandedAccount={setExpandedAccount}
            takesStatement={takesStatement}
          />
        </TabPanel>

        <TabPanel value={tabValue} index={1}>
          <NamesTab
            kind={BANKS}
            items={banksData}
            accountCount={(bank) => accountsData?.filter((a: any) => a.bank_id === bank.id).length ?? 0}
          />
        </TabPanel>

        <TabPanel value={tabValue} index={2}>
          <NamesTab
            kind={OWNERS}
            items={ownersData}
            accountCount={(owner) => accountsData?.filter((a: any) => a.owner_id === owner.id).length ?? 0}
            extra={{
              title: "Total balance",
              // Already in the display currency (the server converts it).
              value: (owner) =>
                formatCurrency(
                  summaryData?.find((s: any) => s.owner_id === owner.id)?.total_balance || 0,
                  displayCurrency,
                ),
            }}
          />
        </TabPanel>
      </Card>

      <AccountDialog
        accountControl={accountControl}
        accountDialog={accountDialog}
        accountErrors={accountErrors}
        accountFormValues={accountFormValues}
        accountRegister={accountRegister}
        accountTypesData={accountTypesData}
        accountsData={accountsData}
        banksData={banksData}
        createAccountMutation={createAccountMutation}
        currenciesData={currenciesData}
        currencyFixed={currencyFixed}
        editingItem={editingItem}
        handleAccountSubmit={handleAccountSubmit}
        handleBalanceBlur={handleBalanceBlur}
        isAccountValid={isAccountValid}
        onAccountSubmit={onAccountSubmit}
        ownersData={ownersData}
        setAccountDialog={setAccountDialog}
        updateAccountMutation={updateAccountMutation}
      />

      <ConfirmDialog
        open={!!deleteConfirm}
        onClose={() => setDeleteConfirm(null)}
        title="Delete this account?"
        description={deleteConfirm && `"${deleteConfirm.item?.name}" is deleted.`}
        onConfirm={() => deleteAccountMutation.mutate(deleteConfirm.item.id)}
        pending={deleteAccountMutation.isPending}
        size="sm"
      />

      <BalanceValidationDialog
        createValidationMutation={createValidationMutation}
        formatBalanceInput={formatBalanceInput}
        formatCurrency={formatCurrency}
        handleSaveValidation={handleSaveValidation}
        setValidationDialog={setValidationDialog}
        setValidationForm={setValidationForm}
        validatingAccount={validatingAccount}
        validationDialog={validationDialog}
        validationForm={validationForm}
        validationHistory={validationHistory}
      />
      <StatementValueDialog
        target={statementTarget}
        onClose={() => setStatementTarget(null)}
      />
    </div>
  );
}
