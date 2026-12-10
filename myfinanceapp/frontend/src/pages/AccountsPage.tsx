import { useState, useEffect } from "react";
import PageHeader from "../components/PageHeader";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  accountsAPI,
  settingsAPI,
} from "../services/api";
import { useToast } from "../contexts/ToastContext";
import { formatCurrency } from "../lib/utils";
import { sumMoney } from "../lib/money";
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
import { useAccounts, useBanks, useOwners } from "../hooks/useLists";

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
  const [tabValue, setTabValue] = useState(0);
  // The account window: undefined while closed, null to add an account.
  const [editingItem, setEditingItem] = useState<any>(undefined);
  const [deleteConfirm, setDeleteConfirm] = useState<any>(null);
  const [validatingAccount, setValidatingAccount] = useState<any>(null);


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


  const { data: ownersData } = useOwners();

  const { data: summaryData } = useQuery({
    queryKey: ["accounts-summary"],
    queryFn: async () => {
      const response = await accountsAPI.getSummary();
      return response.data.summary;
    },
  });


  const { data: banksData } = useBanks();



  // Mutations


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
            accountsData={accountsData}
            onAdd={() => setEditingItem(null)}
            onEdit={setEditingItem}
            onValidate={setValidatingAccount}
            onDelete={(account) => setDeleteConfirm({ type: "account", item: account })}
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

      <AccountDialog editingItem={editingItem} onClose={() => setEditingItem(undefined)} />

      <ConfirmDialog
        open={!!deleteConfirm}
        onClose={() => setDeleteConfirm(null)}
        title="Delete this account?"
        description={deleteConfirm && `"${deleteConfirm.item?.name}" is deleted.`}
        onConfirm={() => deleteAccountMutation.mutate(deleteConfirm.item.id)}
        pending={deleteAccountMutation.isPending}
        size="sm"
      />

      <BalanceValidationDialog validatingAccount={validatingAccount} onClose={() => setValidatingAccount(null)} />
    </div>
  );
}
