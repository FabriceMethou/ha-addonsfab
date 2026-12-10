// Debts Page - Debt Tracking and Payment History
import { useState } from "react";
import PageHeader from "../components/PageHeader";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import {
  Button,
  Card,
  Progress,
  Switch,
  DebtsSkeleton,
} from "../components/shadcn";
import { debtsAPI } from "../services/api";
import { useToast } from "../contexts/ToastContext";
import { formatCurrency as formatCurrencyUtil } from "../lib/utils";
import ActiveDebts from "../components/debts/ActiveDebts";
import ClosedDebts from "../components/debts/ClosedDebts";
import DebtDialog from "../components/debts/DebtDialog";
import PaymentDialog from "../components/debts/PaymentDialog";
import ConfirmDialog from "../components/ConfirmDialog";
import ScheduleDialog from "../components/debts/ScheduleDialog";

export default function DebtsPage() {
  const toast = useToast();
  // The debt window: undefined while closed, null to add a debt.
  const [editingDebt, setEditingDebt] = useState<any>(undefined);
  const [paymentDebt, setPaymentDebt] = useState<any>(null);
  const [scheduleDebt, setScheduleDebt] = useState<any>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<any>(null);
  const [showInactive, setShowInactive] = useState(false);






  const queryClient = useQueryClient();

  // Fetch debts
  const { data: debtsData, isLoading: debtsLoading } = useQuery({
    queryKey: ["debts", showInactive],
    queryFn: async () => {
      const response = await debtsAPI.getAll(showInactive);
      return response.data.debts;
    },
  });

  // Fetch summary
  const { data: summaryData } = useQuery({
    queryKey: ["debts-summary"],
    queryFn: async () => {
      const response = await debtsAPI.getSummary();
      return response.data;
    },
  });

  // Fetch accounts for linking

  // Fetch currencies for dropdown



  // Delete debt mutation
  const deleteMutation = useMutation({
    mutationFn: (id: number) => debtsAPI.delete(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["debts"] });
      queryClient.invalidateQueries({ queryKey: ["debts-summary"] });
      setDeleteConfirm(null);
      toast.success("Debt deleted successfully!");
    },
    onError: (error: any) => {
      console.error("Failed to delete debt:", error);
      const errorMessage =
        error.response?.data?.detail || error.message || "Unknown error";
      toast.error(`Failed to delete debt: ${errorMessage}`);
    },
  });





  const displayCurrency = summaryData?.display_currency || "EUR";

  const formatCurrency = (amount: number, currency?: string) => {
    return formatCurrencyUtil(amount, currency || displayCurrency);
  };

  if (debtsLoading) {
    return <DebtsSkeleton />;
  }

  // Calculate statistics
  const totalDebt = summaryData?.total_debt || 0;
  const totalOriginal = summaryData?.total_original_amount || 0;
  const totalPaid = totalOriginal - totalDebt;
  const payoffProgress =
    totalOriginal > 0 ? (totalPaid / totalOriginal) * 100 : 0;

  // Separate active and inactive debts
  const activeDebts = debtsData?.filter((d: any) => d.is_active === 1) || [];
  const inactiveDebts = debtsData?.filter((d: any) => d.is_active === 0) || [];

  return (
    <div className="space-y-6">
      {/* Header: the answer first (DESIGN.md) */}
      <PageHeader
        title="Debts"
        description={
          activeDebts.length > 0
            ? `${formatCurrency(totalDebt)} still owed on ${activeDebts.length} ${activeDebts.length === 1 ? "loan" : "loans"}`
            : undefined
        }
        actions={
          <Button
            onClick={() => setEditingDebt(null)}
          >
            <Plus className="h-4 w-4 mr-2" />
            Add debt
          </Button>
        }
      />

      {/* How far along all the loans are: two figures and one bar */}
      {totalOriginal > 0 && (
        <Card className="p-5 rounded-xl border border-border bg-card/70">
          <div className="flex flex-wrap justify-between gap-4 mb-4">
            <div>
              <p className="text-sm text-foreground-muted mb-1">Still owed</p>
              <p className="text-2xl font-semibold tabular-nums text-foreground">
                {formatCurrency(totalDebt)}
              </p>
            </div>
            <div className="text-right">
              <p className="text-sm text-foreground-muted mb-1">Paid off</p>
              <p className="text-2xl font-semibold tabular-nums text-foreground">
                {formatCurrency(totalPaid)}
              </p>
            </div>
          </div>
          <Progress value={Math.min(payoffProgress, 100)} className="h-2" />
          <p className="text-xs text-foreground-muted mt-2 tabular-nums">
            {payoffProgress.toFixed(1)}% of {formatCurrency(totalOriginal)} paid off
          </p>
        </Card>
      )}

      {inactiveDebts.length > 0 && (
        <div className="flex items-center justify-end gap-3">
          <label htmlFor="show-closed" className="text-sm text-foreground-muted">
            Show closed debts ({inactiveDebts.length})
          </label>
          <Switch
            id="show-closed"
            checked={showInactive}
            onChange={(checked: boolean) => setShowInactive(checked)}
          />
        </div>
      )}

      {/* Active Debts List */}
      <ActiveDebts
        activeDebts={activeDebts}
        showInactive={showInactive}
        onAdd={() => setEditingDebt(null)}
        onEdit={setEditingDebt}
        onDelete={setDeleteConfirm}
        onPay={setPaymentDebt}
        onSchedule={setScheduleDebt}
      />

      {/* Inactive/Closed Debts List */}
      <ClosedDebts inactiveDebts={inactiveDebts} showInactive={showInactive} />

      {/* Add/Edit Debt Dialog */}
      <DebtDialog editingDebt={editingDebt} onClose={() => setEditingDebt(undefined)} />

      {/* Add Payment Dialog */}
      <PaymentDialog selectedDebt={paymentDebt} onClose={() => setPaymentDebt(null)} />

      {/* Delete Confirmation Dialog */}
      <ConfirmDialog
        open={!!deleteConfirm}
        onClose={() => setDeleteConfirm(null)}
        title="Delete this debt?"
        description={deleteConfirm && `"${deleteConfirm.creditor}" is deleted, with every payment made on it.`}
        onConfirm={() => deleteMutation.mutate(deleteConfirm.id)}
        pending={deleteMutation.isPending}
        size="sm"
      />

      {/* Amortization Schedule Dialog */}
      <ScheduleDialog selectedDebt={scheduleDebt} onClose={() => setScheduleDebt(null)} />
    </div>
  );
}
