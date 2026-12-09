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
  bankSchema,
  ownerSchema,
  type AccountFormData,
  type BankFormData,
  type OwnerFormData,
} from "../lib/validations";
import { formatCurrency as formatCurrencyUtil } from "../lib/utils";
import {
  StatementValueDialog,
  statementNote,
  type StatementTarget,
} from "../components/StatementValueDialog";
import { sumMoney, roundMoney } from "../lib/money";
import {
  Card,
  Button,
  Input,
  Spinner,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  FormField,
  AccountsSkeleton,
} from "../components/shadcn";
import {
  Building2,
  User,
  Wallet,
  AlertTriangle,
  Users,
  Landmark,
} from "lucide-react";

import AccountsList from "../components/accounts/AccountsList";
import BanksList from "../components/accounts/BanksList";
import OwnersList from "../components/accounts/OwnersList";
import AccountDialog from "../components/accounts/AccountDialog";
import BalanceValidationDialog from "../components/accounts/BalanceValidationDialog";

interface TabPanelProps {
  children?: React.ReactNode;
  index: number;
  value: number;
}

function TabPanel({ children, value, index }: TabPanelProps) {
  if (value !== index) return null;
  return <div className="pt-4">{children}</div>;
}

// KPI Card Component
interface KPICardProps {
  title: string;
  value: string;
  subtitle?: string;
  icon: React.ReactNode;
  iconColor: string;
  loading?: boolean;
}

function KPICard({
  title,
  value,
  subtitle,
  icon,
  iconColor,
  loading,
}: KPICardProps) {
  return (
    <Card className="relative overflow-hidden p-4 sm:p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
      {/* Background gradient effect */}
      <div
        className={`absolute top-0 right-0 w-32 h-32 ${iconColor} opacity-5 blur-3xl rounded-full`}
      />

      <div className="relative">
        <div className="flex items-start justify-between mb-2 sm:mb-4">
          <div
            className={`p-2 sm:p-3 rounded-lg ${iconColor} bg-opacity-10 [&>svg]:w-5 [&>svg]:h-5 sm:[&>svg]:w-6 sm:[&>svg]:h-6`}
          >
            {icon}
          </div>
        </div>

        <div>
          <p className="text-xs sm:text-sm text-foreground-muted mb-0.5 sm:mb-1">
            {title}
          </p>
          {loading ? (
            <div className="h-6 sm:h-8 flex items-center">
              <Spinner className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
          ) : (
            <>
              <p className="text-lg sm:text-2xl font-bold text-foreground truncate">
                {value}
              </p>
              {subtitle && (
                <p className="text-[10px] sm:text-xs text-foreground-muted mt-0.5 sm:mt-1 hidden sm:block">
                  {subtitle}
                </p>
              )}
            </>
          )}
        </div>
      </div>
    </Card>
  );
}

export default function AccountsPage() {
  const isMobile = useIsMobile();
  const [expandedAccount, setExpandedAccount] = useState<number | null>(null);
  const [tabValue, setTabValue] = useState(0);
  const [accountDialog, setAccountDialog] = useState(false);
  const [bankDialog, setBankDialog] = useState(false);
  const [ownerDialog, setOwnerDialog] = useState(false);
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

  const { data: accountsData, isLoading: accountsLoading } = useQuery({
    queryKey: ["accounts"],
    queryFn: async () => {
      const response = await accountsAPI.getAll();
      return response.data.accounts;
    },
    staleTime: 30 * 60 * 1000,
  });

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

  const { data: ownersData } = useQuery({
    queryKey: ["owners"],
    queryFn: async () => {
      const response = await accountsAPI.getOwners();
      return response.data.owners;
    },
    staleTime: 30 * 60 * 1000,
  });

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

  const { data: currenciesData } = useQuery({
    queryKey: ["currencies"],
    queryFn: async () => {
      const response = await currenciesAPI.getAll();
      return response.data.currencies;
    },
    staleTime: 30 * 60 * 1000,
  });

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

  // Bank form with validation
  const {
    register: bankRegister,
    handleSubmit: handleBankSubmit,
    formState: { errors: bankErrors, isValid: isBankValid },
    reset: resetBankForm,
    trigger: triggerBankForm,
  } = useForm<BankFormData>({
    resolver: zodResolver(bankSchema),
    mode: "onChange",
    defaultValues: { name: "" },
  });

  // Owner form with validation
  const {
    register: ownerRegister,
    handleSubmit: handleOwnerSubmit,
    formState: { errors: ownerErrors, isValid: isOwnerValid },
    reset: resetOwnerForm,
    trigger: triggerOwnerForm,
  } = useForm<OwnerFormData>({
    resolver: zodResolver(ownerSchema),
    mode: "onChange",
    defaultValues: { name: "" },
  });

  const [editingBank, setEditingBank] = useState<any>(null);
  const [editingOwner, setEditingOwner] = useState<any>(null);
  const [deleteBankConfirm, setDeleteBankConfirm] = useState<any>(null);
  const [deleteOwnerConfirm, setDeleteOwnerConfirm] = useState<any>(null);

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

  // Bank mutations
  const createBankMutation = useMutation({
    mutationFn: (data: any) => accountsAPI.createBank(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["banks"] });
      setBankDialog(false);
      resetBankForm();
      setEditingBank(null);
      toast.success("Bank created successfully!");
    },
    onError: (error: any) => {
      console.error("Failed to create bank:", error);
      const errorMessage =
        error.response?.data?.detail || error.message || "Unknown error";
      toast.error(`Failed to create bank: ${errorMessage}`);
    },
  });

  const updateBankMutation = useMutation({
    mutationFn: ({ id, data }: any) => accountsAPI.updateBank(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["banks"] });
      queryClient.invalidateQueries({ queryKey: ["accounts"] });
      setBankDialog(false);
      resetBankForm();
      setEditingBank(null);
      toast.success("Bank updated successfully!");
    },
    onError: (error: any) => {
      console.error("Failed to update bank:", error);
      const errorMessage =
        error.response?.data?.detail || error.message || "Unknown error";
      toast.error(`Failed to update bank: ${errorMessage}`);
    },
  });

  const deleteBankMutation = useMutation({
    mutationFn: (id: number) => accountsAPI.deleteBank(id),
    onMutate: async (deletedId: number) => {
      // Cancel any outgoing refetches
      await queryClient.cancelQueries({ queryKey: ["banks"] });

      // Snapshot the previous value
      const previousBanks = queryClient.getQueryData(["banks"]);

      // Optimistically remove from the list
      queryClient.setQueryData(["banks"], (old: any[] | undefined) => {
        if (!old) return old;
        return old.filter((b: any) => b.id !== deletedId);
      });

      // Close UI elements immediately for better UX
      setDeleteBankConfirm(null);

      // Return context with the previous value
      return { previousBanks };
    },
    onError: (error: any, _deletedId, context) => {
      // Rollback to previous state on error
      if (context?.previousBanks) {
        queryClient.setQueryData(["banks"], context.previousBanks);
      }
      console.error("Failed to delete bank:", error);
      const errorMessage =
        error.response?.data?.detail || error.message || "Unknown error";
      toast.error(`Failed to delete bank: ${errorMessage}`);
    },
    onSuccess: () => {
      toast.success("Bank deleted successfully!");
    },
    onSettled: () => {
      // Always refetch after error or success to ensure data consistency
      queryClient.invalidateQueries({ queryKey: ["banks"] });
    },
  });

  // Owner mutations
  const createOwnerMutation = useMutation({
    mutationFn: (data: any) => accountsAPI.createOwner(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["owners"] });
      queryClient.invalidateQueries({ queryKey: ["accounts-summary"] });
      setOwnerDialog(false);
      resetOwnerForm();
      setEditingOwner(null);
      toast.success("Owner created successfully!");
    },
    onError: (error: any) => {
      console.error("Failed to create owner:", error);
      const errorMessage =
        error.response?.data?.detail || error.message || "Unknown error";
      toast.error(`Failed to create owner: ${errorMessage}`);
    },
  });

  const updateOwnerMutation = useMutation({
    mutationFn: ({ id, data }: any) => accountsAPI.updateOwner(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["owners"] });
      queryClient.invalidateQueries({ queryKey: ["accounts"] });
      queryClient.invalidateQueries({ queryKey: ["accounts-summary"] });
      setOwnerDialog(false);
      resetOwnerForm();
      setEditingOwner(null);
      toast.success("Owner updated successfully!");
    },
    onError: (error: any) => {
      console.error("Failed to update owner:", error);
      const errorMessage =
        error.response?.data?.detail || error.message || "Unknown error";
      toast.error(`Failed to update owner: ${errorMessage}`);
    },
  });

  const deleteOwnerMutation = useMutation({
    mutationFn: (id: number) => accountsAPI.deleteOwner(id),
    onMutate: async (deletedId: number) => {
      // Cancel any outgoing refetches
      await queryClient.cancelQueries({ queryKey: ["owners"] });

      // Snapshot the previous value
      const previousOwners = queryClient.getQueryData(["owners"]);

      // Optimistically remove from the list
      queryClient.setQueryData(["owners"], (old: any[] | undefined) => {
        if (!old) return old;
        return old.filter((o: any) => o.id !== deletedId);
      });

      // Close UI elements immediately for better UX
      setDeleteOwnerConfirm(null);

      // Return context with the previous value
      return { previousOwners };
    },
    onError: (error: any, _deletedId, context) => {
      // Rollback to previous state on error
      if (context?.previousOwners) {
        queryClient.setQueryData(["owners"], context.previousOwners);
      }
      console.error("Failed to delete owner:", error);
      const errorMessage =
        error.response?.data?.detail || error.message || "Unknown error";
      toast.error(`Failed to delete owner: ${errorMessage}`);
    },
    onSuccess: () => {
      toast.success("Owner deleted successfully!");
    },
    onSettled: () => {
      // Always refetch after error or success to ensure data consistency
      queryClient.invalidateQueries({ queryKey: ["owners"] });
      queryClient.invalidateQueries({ queryKey: ["accounts-summary"] });
    },
  });

  const handleEditBank = (bank: any) => {
    setEditingBank(bank);
    resetBankForm({ name: bank.name });
    setBankDialog(true);
    setTimeout(() => triggerBankForm(), 0);
  };

  const onBankSubmit = (formData: BankFormData) => {
    if (editingBank) {
      updateBankMutation.mutate({ id: editingBank.id, data: formData });
    } else {
      createBankMutation.mutate(formData);
    }
  };

  const handleEditOwner = (owner: any) => {
    setEditingOwner(owner);
    resetOwnerForm({ name: owner.name });
    setOwnerDialog(true);
    setTimeout(() => triggerOwnerForm(), 0);
  };

  const onOwnerSubmit = (formData: OwnerFormData) => {
    if (editingOwner) {
      updateOwnerMutation.mutate({ id: editingOwner.id, data: formData });
    } else {
      createOwnerMutation.mutate(formData);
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
      validation_date: new Date().toISOString().split("T")[0],
      actual_balance: parseFloat(validationForm.actual_balance),
      notes: validationForm.notes || null,
    };

    createValidationMutation.mutate(data);
  };

  const formatCurrency = (amount: number, currency: string = "EUR") => {
    return formatCurrencyUtil(amount, currency);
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
  const totalBanks = banksData?.length || 0;
  const totalOwners = ownersData?.length || 0;

  if (accountsLoading) {
    return <AccountsSkeleton />;
  }

  const tabs = [
    { label: "Accounts", icon: Wallet },
    { label: "Banks", icon: Building2 },
    { label: "Owners", icon: User },
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <PageHeader
        title="Accounts"
        description="Your bank accounts and balances"
      />

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-6">
        <KPICard
          title="Total Balance"
          value={formatCurrency(totalBalance, displayCurrency)}
          subtitle={`All accounts in ${displayCurrency}`}
          icon={<Wallet size={24} className="text-blue-500" />}
          iconColor="bg-blue-500"
          loading={accountsLoading}
        />
        <KPICard
          title="Total Accounts"
          value={totalAccounts.toString()}
          subtitle="Active accounts"
          icon={<Landmark size={24} className="text-emerald-500" />}
          iconColor="bg-emerald-500"
          loading={accountsLoading}
        />
        <KPICard
          title="Total Banks"
          value={totalBanks.toString()}
          subtitle="Financial institutions"
          icon={<Building2 size={24} className="text-violet-500" />}
          iconColor="bg-violet-500"
        />
        <KPICard
          title="Total Owners"
          value={totalOwners.toString()}
          subtitle="Account holders"
          icon={<Users size={24} className="text-amber-500" />}
          iconColor="bg-amber-500"
        />
      </div>

      {/* Owner Summary Cards */}
      {summaryData && summaryData.length > 0 && (
        <div>
          <h2 className="text-lg font-semibold text-foreground mb-4">
            Balances by Owner
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {summaryData.map((owner: any) => (
              <Card
                key={owner.owner_id}
                className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm"
              >
                <div className="flex items-center gap-2 mb-2">
                  <User className="w-5 h-5 text-primary" />
                  <span className="text-lg font-semibold text-foreground">
                    {owner.owner_name}
                  </span>
                </div>
                <p className="text-2xl font-bold text-primary">
                  {formatCurrency(owner.total_balance)}
                </p>
                <p className="text-sm text-foreground-muted">
                  {owner.account_count} account
                  {owner.account_count !== 1 ? "s" : ""}
                </p>
              </Card>
            ))}
          </div>
        </div>
      )}

      {/* Tabs */}
      <Card className="rounded-xl border border-border bg-card/50 backdrop-blur-sm overflow-hidden">
        <div className="border-b border-border bg-surface/30">
          <div className="flex flex-wrap">
            {tabs.map((tab, index) => {
              const Icon = tab.icon;
              return (
                <button
                  key={index}
                  onClick={() => setTabValue(index)}
                  className={`flex items-center gap-2 px-6 py-4 text-sm font-medium border-b-2 transition-[color,background-color,border-color,box-shadow] ${
                    tabValue === index
                      ? "border-primary text-primary bg-primary/5"
                      : "border-transparent text-foreground-muted hover:text-foreground hover:bg-surface-hover"
                  }`}
                >
                  <Icon className="w-4 h-4" />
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

        {/* Banks Tab */}
        <TabPanel value={tabValue} index={1}>
          <BanksList
            accountsData={accountsData}
            banksData={banksData}
            handleEditBank={handleEditBank}
            resetBankForm={resetBankForm}
            setBankDialog={setBankDialog}
            setDeleteBankConfirm={setDeleteBankConfirm}
            setEditingBank={setEditingBank}
          />
        </TabPanel>

        {/* Owners Tab */}
        <TabPanel value={tabValue} index={2}>
          <OwnersList
            accountsData={accountsData}
            displayCurrency={displayCurrency}
            formatCurrency={formatCurrency}
            handleEditOwner={handleEditOwner}
            ownersData={ownersData}
            resetOwnerForm={resetOwnerForm}
            setDeleteOwnerConfirm={setDeleteOwnerConfirm}
            setEditingOwner={setEditingOwner}
            setOwnerDialog={setOwnerDialog}
            summaryData={summaryData}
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

      {/* Bank Dialog */}
      <Dialog open={bankDialog} onOpenChange={setBankDialog}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>{editingBank ? "Edit Bank" : "Add Bank"}</DialogTitle>
            <DialogDescription>
              {editingBank
                ? "Update the bank name."
                : "Add a new bank to organize your accounts."}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleBankSubmit(onBankSubmit)}>
            <div className="py-4">
              <FormField
                label="Bank Name"
                error={bankErrors.name?.message}
                required
              >
                <Input
                  {...bankRegister("name")}
                  placeholder="e.g., Chase Bank"
                />
              </FormField>
            </div>
            <DialogFooter>
              <Button
                variant="outline"
                type="button"
                onClick={() => {
                  setBankDialog(false);
                  setEditingBank(null);
                  resetBankForm();
                }}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                loading={
                  createBankMutation.isPending || updateBankMutation.isPending
                }
                disabled={!isBankValid}
              >
                {editingBank ? "Update" : "Create"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Owner Dialog */}
      <Dialog open={ownerDialog} onOpenChange={setOwnerDialog}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>
              {editingOwner ? "Edit Owner" : "Add Owner"}
            </DialogTitle>
            <DialogDescription>
              {editingOwner
                ? "Update the owner name."
                : "Add a new owner to assign to accounts."}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleOwnerSubmit(onOwnerSubmit)}>
            <div className="py-4">
              <FormField
                label="Owner Name"
                error={ownerErrors.name?.message}
                required
              >
                <Input
                  {...ownerRegister("name")}
                  placeholder="e.g., John Doe"
                />
              </FormField>
            </div>
            <DialogFooter>
              <Button
                variant="outline"
                type="button"
                onClick={() => {
                  setOwnerDialog(false);
                  setEditingOwner(null);
                  resetOwnerForm();
                }}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                loading={
                  createOwnerMutation.isPending || updateOwnerMutation.isPending
                }
                disabled={!isOwnerValid}
              >
                {editingOwner ? "Update" : "Create"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Bank Confirmation */}
      <Dialog
        open={!!deleteBankConfirm}
        onOpenChange={() => setDeleteBankConfirm(null)}
      >
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>Confirm Delete Bank</DialogTitle>
            <DialogDescription className="sr-only">
              Confirm deletion of this bank from your account list.
            </DialogDescription>
          </DialogHeader>
          <div className="py-4">
            <div className="flex items-center gap-2 p-3 rounded-lg bg-warning/10 border border-warning/20 text-warning">
              <AlertTriangle className="w-4 h-4" />
              <span className="text-sm">
                Are you sure you want to delete "{deleteBankConfirm?.name}"?
              </span>
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setDeleteBankConfirm(null)}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => deleteBankMutation.mutate(deleteBankConfirm.id)}
              loading={deleteBankMutation.isPending}
            >
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Owner Confirmation */}
      <Dialog
        open={!!deleteOwnerConfirm}
        onOpenChange={() => setDeleteOwnerConfirm(null)}
      >
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>Confirm Delete Owner</DialogTitle>
            <DialogDescription className="sr-only">
              Confirm deletion of this owner from your account list.
            </DialogDescription>
          </DialogHeader>
          <div className="py-4">
            <div className="flex items-center gap-2 p-3 rounded-lg bg-warning/10 border border-warning/20 text-warning">
              <AlertTriangle className="w-4 h-4" />
              <span className="text-sm">
                Are you sure you want to delete "{deleteOwnerConfirm?.name}"?
              </span>
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setDeleteOwnerConfirm(null)}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => deleteOwnerMutation.mutate(deleteOwnerConfirm.id)}
              loading={deleteOwnerMutation.isPending}
            >
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Account Confirmation */}
      <Dialog
        open={!!deleteConfirm}
        onOpenChange={() => setDeleteConfirm(null)}
      >
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>Confirm Delete</DialogTitle>
            <DialogDescription className="sr-only">
              Confirm deletion of this account and its associated data.
            </DialogDescription>
          </DialogHeader>
          <div className="py-4">
            <div className="flex items-center gap-2 p-3 rounded-lg bg-warning/10 border border-warning/20 text-warning">
              <AlertTriangle className="w-4 h-4" />
              <span className="text-sm">
                Are you sure you want to delete this {deleteConfirm?.type}?
              </span>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteConfirm(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                if (deleteConfirm.type === "account")
                  deleteAccountMutation.mutate(deleteConfirm.item.id);
              }}
              loading={deleteAccountMutation.isPending}
            >
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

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
