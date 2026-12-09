// Debts Page - Debt Tracking and Payment History
import { useState } from "react";
import PageHeader from "../components/PageHeader";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  Plus,
  CreditCard,
  AlertTriangle,
  DollarSign,
  TrendingUp,
} from "lucide-react";
import {
  Button,
  Card,
  Progress,
  DebtsSkeleton,
} from "../components/shadcn";
import { debtsAPI, accountsAPI, currenciesAPI } from "../services/api";
import { useNavigate } from "react-router-dom";
import { format, parseISO } from "date-fns";
import { useToast } from "../contexts/ToastContext";
import {
  debtSchema,
  paymentSchema,
  DebtFormData,
  PaymentFormData,
} from "../lib/validations";
import { formatCurrency as formatCurrencyUtil } from "../lib/utils";
import ActiveDebts from "../components/debts/ActiveDebts";
import ClosedDebts from "../components/debts/ClosedDebts";
import DebtDialog from "../components/debts/DebtDialog";
import PaymentDialog from "../components/debts/PaymentDialog";
import DeleteDebtDialog from "../components/debts/DeleteDebtDialog";
import ScheduleDialog from "../components/debts/ScheduleDialog";
import { KPICard } from "../components/debts/shared";

export default function DebtsPage() {
  const toast = useToast();
  const navigate = useNavigate();
  const [debtDialog, setDebtDialog] = useState(false);
  const [paymentDialog, setPaymentDialog] = useState(false);
  const [scheduleDialog, setScheduleDialog] = useState(false);
  const [editingDebt, setEditingDebt] = useState<any>(null);
  const [selectedDebt, setSelectedDebt] = useState<any>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<any>(null);
  const [showInactive, setShowInactive] = useState(false);

  const defaultDebtValues: DebtFormData = {
    creditor: "",
    original_amount: "",
    current_balance: "",
    interest_rate: "",
    interest_type: "simple",
    minimum_payment: "",
    payment_day: "1",
    due_date: format(new Date(), "yyyy-MM-dd"),
    status: "active",
    notes: "",
    account_id: "",
    currency: "EUR",
  };

  const {
    control: debtControl,
    register: debtRegister,
    handleSubmit: handleDebtSubmit,
    formState: { errors: debtErrors, isValid: isDebtValid },
    reset: resetDebtForm,
  } = useForm<DebtFormData>({
    resolver: zodResolver(debtSchema),
    mode: "onChange",
    defaultValues: defaultDebtValues,
  });


  const defaultPaymentValues: PaymentFormData = {
    amount: "",
    payment_date: format(new Date(), "yyyy-MM-dd"),
    payment_type: "monthly",
    notes: "",
  };

  const {
    control: paymentControl,
    register: paymentRegister,
    handleSubmit: handlePaymentSubmit,
    formState: { errors: paymentErrors, isValid: isPaymentValid },
    reset: resetPaymentForm,
    watch: watchPayment,
  } = useForm<PaymentFormData>({
    resolver: zodResolver(paymentSchema),
    mode: "onChange",
    defaultValues: defaultPaymentValues,
  });

  const watchPaymentType = watchPayment("payment_type");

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
  const { data: accountsData } = useQuery({
    queryKey: ["accounts"],
    queryFn: async () => {
      const response = await accountsAPI.getAll();
      return response.data.accounts;
    },
    staleTime: 30 * 60 * 1000,
  });

  // Fetch currencies for dropdown
  const { data: currenciesData } = useQuery({
    queryKey: ["currencies"],
    queryFn: async () => {
      const response = await currenciesAPI.getAll();
      return response.data.currencies;
    },
    staleTime: 30 * 60 * 1000,
  });

  // Create debt mutation
  const createMutation = useMutation({
    mutationFn: (data: any) => debtsAPI.create(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["debts"] });
      queryClient.invalidateQueries({ queryKey: ["debts-summary"] });
      setDebtDialog(false);
      resetDebtForm(defaultDebtValues);
      toast.success("Debt created successfully!");
    },
    onError: (error: any) => {
      console.error("Failed to create debt:", error);
      const errorMessage =
        error.response?.data?.detail || error.message || "Unknown error";
      toast.error(`Failed to create debt: ${errorMessage}`);
    },
  });

  // Update debt mutation
  const updateMutation = useMutation({
    mutationFn: ({ id, data }: any) => debtsAPI.update(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["debts"] });
      queryClient.invalidateQueries({ queryKey: ["debts-summary"] });
      setDebtDialog(false);
      resetDebtForm(defaultDebtValues);
      setEditingDebt(null);
      toast.success("Debt updated successfully!");
    },
    onError: (error: any) => {
      console.error("Failed to update debt:", error);
      const errorMessage =
        error.response?.data?.detail || error.message || "Unknown error";
      toast.error(`Failed to update debt: ${errorMessage}`);
    },
  });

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

  // Add payment mutation
  const addPaymentMutation = useMutation({
    mutationFn: (data: any) => debtsAPI.addPayment(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["debts"] });
      queryClient.invalidateQueries({ queryKey: ["debts-summary"] });
      queryClient.invalidateQueries({
        queryKey: ["debt-payments", selectedDebt?.id],
      });
      setPaymentDialog(false);
      resetPaymentForm(defaultPaymentValues);
      toast.success("Payment added successfully!");
    },
    onError: (error: any) => {
      console.error("Failed to add payment:", error);
      const errorMessage =
        error.response?.data?.detail || error.message || "Unknown error";
      toast.error(`Failed to add payment: ${errorMessage}`);
    },
  });

  const handleEdit = (debt: any) => {
    setEditingDebt(debt);
    resetDebtForm({
      creditor: debt.creditor,
      original_amount: debt.original_amount.toString(),
      current_balance: debt.current_balance.toString(),
      interest_rate: debt.interest_rate?.toString() || "0",
      interest_type: debt.interest_type || "simple",
      minimum_payment: debt.minimum_payment?.toString() || "0",
      payment_day: debt.payment_day?.toString() || "1",
      due_date: debt.due_date || format(new Date(), "yyyy-MM-dd"),
      status: debt.status,
      notes: debt.notes || "",
      account_id: debt.account_id?.toString() || "",
      currency: debt.currency || "EUR",
    });
    setDebtDialog(true);
  };

  const onSubmitDebt = (formData: DebtFormData) => {
    const data: any = {};

    // Always include creditor
    if (formData.creditor) {
      data.creditor = formData.creditor;
    }

    // Only include original_amount when creating a new debt
    if (!editingDebt && formData.original_amount) {
      data.original_amount = parseFloat(formData.original_amount);
    }

    // Include current_balance if provided
    if (formData.current_balance) {
      const balance = parseFloat(formData.current_balance);
      if (!isNaN(balance)) {
        data.current_balance = balance;
      }
    }

    // Include interest_rate if provided
    if (formData.interest_rate) {
      const rate = parseFloat(formData.interest_rate);
      if (!isNaN(rate)) {
        data.interest_rate = rate;
      }
    }


    // Include minimum_payment if provided
    if (formData.minimum_payment) {
      const payment = parseFloat(formData.minimum_payment);
      if (!isNaN(payment)) {
        data.minimum_payment = payment;
      }
    }

    // Include payment_day if provided
    if (formData.payment_day) {
      const day = parseInt(formData.payment_day);
      if (!isNaN(day)) {
        data.payment_day = day;
      }
    }

    // Include due_date if provided
    if (formData.due_date) {
      data.due_date = formData.due_date;
    }

    // Include status
    if (formData.status) {
      data.status = formData.status;
    }

    // Include notes (can be empty string)
    data.notes = formData.notes || "";

    // Include linked_account_id if provided
    if (formData.account_id) {
      const accountId = parseInt(formData.account_id);
      if (!isNaN(accountId)) {
        data.linked_account_id = accountId;
      }
    }

    // Include currency
    if (formData.currency) {
      data.currency = formData.currency;
    }

    if (editingDebt) {
      updateMutation.mutate({ id: editingDebt.id, data });
    } else {
      createMutation.mutate(data);
    }
  };

  const onSubmitPayment = (formData: PaymentFormData) => {
    if (selectedDebt) {
      const data = {
        debt_id: selectedDebt.id,
        amount: parseFloat(formData.amount),
        payment_date: formData.payment_date,
        payment_type: formData.payment_type,
        notes: formData.notes,
      };
      addPaymentMutation.mutate(data);
    }
  };

  const displayCurrency = summaryData?.display_currency || "EUR";

  const formatCurrency = (amount: number, currency?: string) => {
    return formatCurrencyUtil(amount, currency || displayCurrency);
  };

  const getStatusBadgeVariant = (
    status: string,
  ): "success" | "warning" | "error" | "default" => {
    switch (status) {
      case "paid_off":
        return "success";
      case "active":
        return "warning";
      case "defaulted":
        return "error";
      default:
        return "default";
    }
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

  // When each loan ends comes from its schedule on the server.
  const calculatePayoffTimeline = (debt: any) =>
    debt.payoff
      ? {
          months: debt.payoff.months as number,
          payoffDate: parseISO(debt.payoff.payoff_date),
          totalInterest: debt.payoff.total_interest as number,
        }
      : { months: null, payoffDate: null, totalInterest: 0 };

  // Separate active and inactive debts
  const activeDebts = debtsData?.filter((d: any) => d.is_active === 1) || [];
  const inactiveDebts = debtsData?.filter((d: any) => d.is_active === 0) || [];

  return (
    <div className="space-y-6">
      {/* Header */}
      <PageHeader
        title="Debts"
        description="Loans and liabilities tracker"
      />

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-6">
        <KPICard
          title="Total Debt"
          value={formatCurrency(totalDebt)}
          subtitle="Current balance"
          icon={<CreditCard size={24} className="text-rose-500" />}
          iconColor="bg-rose-500"
          loading={debtsLoading}
        />
        <KPICard
          title="Total Paid"
          value={formatCurrency(totalPaid)}
          subtitle="Principal paid off"
          icon={<DollarSign size={24} className="text-emerald-500" />}
          iconColor="bg-emerald-500"
          loading={debtsLoading}
        />
        <KPICard
          title="Payoff Progress"
          value={`${payoffProgress.toFixed(1)}%`}
          subtitle="Overall completion"
          icon={<TrendingUp size={24} className="text-cyan-500" />}
          iconColor="bg-cyan-500"
          loading={debtsLoading}
        />
        <KPICard
          title="Active Debts"
          value={activeDebts.length.toString()}
          subtitle="Requiring payments"
          icon={<AlertTriangle size={24} className="text-amber-500" />}
          iconColor="bg-amber-500"
          loading={debtsLoading}
        />
      </div>

      {/* Action Bar */}
      <div className="flex justify-end items-center gap-3">
        <Button
          variant={showInactive ? "outline" : "ghost"}
          size="sm"
          onClick={() => setShowInactive(!showInactive)}
        >
          {showInactive ? "Hide" : "Show"} Closed Debts ({inactiveDebts.length})
        </Button>
        <Button
          onClick={() => {
            setEditingDebt(null);
            resetDebtForm(defaultDebtValues);
            setDebtDialog(true);
          }}
        >
          <Plus className="h-4 w-4 mr-2" />
          Add Debt
        </Button>
      </div>

      {/* Overall Progress */}
      {totalOriginal > 0 && (
        <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
          <div className="flex justify-between items-center mb-2">
            <h2 className="text-lg font-semibold text-foreground">
              Overall Payoff Progress
            </h2>
            <span className="text-lg font-bold text-primary">
              {payoffProgress.toFixed(1)}%
            </span>
          </div>
          <Progress value={Math.min(payoffProgress, 100)} className="h-3" />
          <div className="flex justify-between mt-2">
            <span className="text-xs text-foreground-muted">
              Paid: {formatCurrency(totalPaid)}
            </span>
            <span className="text-xs text-foreground-muted">
              Remaining: {formatCurrency(totalDebt)}
            </span>
          </div>
        </Card>
      )}

      {/* Active Debts List */}
      <ActiveDebts
        resetDebtForm={resetDebtForm}
        resetPaymentForm={resetPaymentForm}
        accountsData={accountsData}
        activeDebts={activeDebts}
        calculatePayoffTimeline={calculatePayoffTimeline}
        defaultPaymentValues={defaultPaymentValues}
        formatCurrency={formatCurrency}
        getStatusBadgeVariant={getStatusBadgeVariant}
        handleEdit={handleEdit}
        navigate={navigate}
        setDebtDialog={setDebtDialog}
        setDeleteConfirm={setDeleteConfirm}
        setEditingDebt={setEditingDebt}
        setPaymentDialog={setPaymentDialog}
        setScheduleDialog={setScheduleDialog}
        setSelectedDebt={setSelectedDebt}
        showInactive={showInactive}
      />

      {/* Inactive/Closed Debts List */}
      <ClosedDebts
        formatCurrency={formatCurrency}
        inactiveDebts={inactiveDebts}
        showInactive={showInactive}
      />

      {/* Add/Edit Debt Dialog */}
      <DebtDialog
        accountsData={accountsData}
        createMutation={createMutation}
        currenciesData={currenciesData}
        debtControl={debtControl}
        debtDialog={debtDialog}
        debtErrors={debtErrors}
        debtRegister={debtRegister}
        editingDebt={editingDebt}
        handleDebtSubmit={handleDebtSubmit}
        isDebtValid={isDebtValid}
        onSubmitDebt={onSubmitDebt}
        setDebtDialog={setDebtDialog}
        updateMutation={updateMutation}
      />

      {/* Add Payment Dialog */}
      <PaymentDialog
        addPaymentMutation={addPaymentMutation}
        handlePaymentSubmit={handlePaymentSubmit}
        isPaymentValid={isPaymentValid}
        onSubmitPayment={onSubmitPayment}
        paymentControl={paymentControl}
        paymentDialog={paymentDialog}
        paymentErrors={paymentErrors}
        paymentRegister={paymentRegister}
        selectedDebt={selectedDebt}
        setPaymentDialog={setPaymentDialog}
        watchPaymentType={watchPaymentType}
      />

      {/* Delete Confirmation Dialog */}
      <DeleteDebtDialog
        deleteConfirm={deleteConfirm}
        deleteMutation={deleteMutation}
        setDeleteConfirm={setDeleteConfirm}
      />

      {/* Amortization Schedule Dialog */}
      <ScheduleDialog
        scheduleDialog={scheduleDialog}
        selectedDebt={selectedDebt}
        setScheduleDialog={setScheduleDialog}
      />
    </div>
  );
}
