// Settings Page - User Preferences and Account Management
import { Link } from "react-router-dom";
import { useState, useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Card,
  Button,
} from "../components/shadcn";
import {
  LogOut,
} from "lucide-react";
import {
  currenciesAPI,
  transactionsAPI,
  settingsAPI,
} from "../services/api";
import { useAuth } from "../contexts/AuthContext";
import AppearanceSettings from "../components/AppearanceSettings";
import { rateText } from "../components/settings/shared";

/** A rate to EUR as the edit form shows it: six significant digits. */

import AccountInfoCard from "../components/settings/AccountInfoCard";
import DisplayCurrencyCard from "../components/settings/DisplayCurrencyCard";
import CurrenciesCard from "../components/settings/CurrenciesCard";
import CategorySuggestionsCard from "../components/settings/CategorySuggestionsCard";
import AppInfoCard from "../components/settings/AppInfoCard";
import PriceRefreshCard from "../components/settings/PriceRefreshCard";
import DebugCard from "../components/settings/DebugCard";
import CurrencyDialog from "../components/settings/CurrencyDialog";
import DeleteCurrencyDialog from "../components/settings/DeleteCurrencyDialog";

export default function SettingsPage() {
  const { user, logout } = useAuth();
  const queryClient = useQueryClient();

  const [currencyForm, setCurrencyForm] = useState({
    code: "",
    name: "",
    symbol: "",
    exchange_rate_to_eur: "1.0",
  });

  const [currencyDialog, setCurrencyDialog] = useState(false);
  const [editingCurrency, setEditingCurrency] = useState<any>(null);
  const [deleteCurrencyConfirm, setDeleteCurrencyConfirm] = useState<any>(null);
  const [successMessage, setSuccessMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [displayCurrency, setDisplayCurrency] = useState("EUR");

  // Fetch settings
  const { data: settings } = useQuery({
    queryKey: ["settings"],
    queryFn: async () => {
      const response = await settingsAPI.getAll();
      return response.data.settings || {};
    },
  });

  // Update display currency when settings change
  useEffect(() => {
    if (settings && (settings as any).display_currency) {
      setDisplayCurrency((settings as any).display_currency);
    }
  }, [settings]);

  // Sync debug settings to localStorage for API interceptor
  useEffect(() => {
    if (settings) {
      const debugSettings = {
        debug_mode: (settings as any).debug_mode,
        debug_auto_recalculate: (settings as any).debug_auto_recalculate,
        debug_show_logs: (settings as any).debug_show_logs,
        debug_log_api_calls: (settings as any).debug_log_api_calls,
        debug_log_transactions: (settings as any).debug_log_transactions,
      };
      localStorage.setItem("debug_settings", JSON.stringify(debugSettings));
    }
  }, [settings]);

  // Fetch currencies (all including inactive for management)
  const { data: currenciesData = [], isLoading: currenciesLoading } = useQuery({
    queryKey: ["currencies", { active_only: false }],
    queryFn: async () => {
      const response = await currenciesAPI.getAll(false);
      return response.data.currencies || [];
    },
    staleTime: 30 * 60 * 1000,
  });

  // Fetch categorizer status
  const { data: categorizerStatus, refetch: refetchCategorizerStatus } =
    useQuery({
      queryKey: ["categorizer-status"],
      queryFn: async () => {
        const response = await transactionsAPI.getCategorizerStatus();
        return response.data;
      },
    });

  // The daily ECB rates: whether they are on, and how recent they are
  const { data: rateStatus } = useQuery({
    queryKey: ["currency-rates"],
    queryFn: async () => (await currenciesAPI.getRateStatus()).data,
  });
  const autoRates = rateStatus?.auto_refresh !== false;

  const refreshRatesMutation = useMutation({
    mutationFn: () => currenciesAPI.refreshRates(),
    onSuccess: (response) => {
      // Every converted figure may have moved.
      queryClient.invalidateQueries();
      const { as_of } = response.data;
      setSuccessMessage(
        as_of ? `Exchange rates updated to ${as_of}` : "The exchange rates were already up to date",
      );
      setTimeout(() => setSuccessMessage(""), 3000);
    },
    onError: (error: any) => {
      setErrorMessage(
        error.response?.data?.detail || "The exchange rates could not be updated",
      );
      setTimeout(() => setErrorMessage(""), 5000);
    },
  });

  const autoRatesMutation = useMutation({
    mutationFn: (on: boolean) => settingsAPI.update("auto_refresh_rates", on),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["currency-rates"] }),
    onError: (error: any) => {
      setErrorMessage(error.response?.data?.detail || "Failed to update the setting");
      setTimeout(() => setErrorMessage(""), 3000);
    },
  });

  // Update display currency mutation
  const updateDisplayCurrencyMutation = useMutation({
    mutationFn: (currency: string) =>
      settingsAPI.update("display_currency", currency),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["settings"] });
      setSuccessMessage("Display currency updated successfully!");
      setTimeout(() => setSuccessMessage(""), 3000);
    },
    onError: (error: any) => {
      setErrorMessage(
        error.response?.data?.detail || "Failed to update display currency",
      );
      setTimeout(() => setErrorMessage(""), 3000);
    },
  });

  // Update debug setting mutation
  const updateDebugSettingMutation = useMutation({
    mutationFn: ({ key, value }: { key: string; value: boolean }) =>
      settingsAPI.update(key, value),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["settings"] });
    },
    onError: (error: any) => {
      setErrorMessage(
        error.response?.data?.detail || "Failed to update debug setting",
      );
      setTimeout(() => setErrorMessage(""), 3000);
    },
  });

  // Train categorizer mutation
  const trainCategorizerMutation = useMutation({
    mutationFn: () => transactionsAPI.trainCategorizer(),
    onSuccess: (data: any) => {
      setSuccessMessage(
        `Model trained successfully with ${data.data.training_samples} transactions!`,
      );
      refetchCategorizerStatus();
      setTimeout(() => setSuccessMessage(""), 5000);
    },
    onError: (error: any) => {
      setErrorMessage(error.response?.data?.detail || "Failed to train model");
      setTimeout(() => setErrorMessage(""), 5000);
    },
  });

  // Currency mutations
  const createCurrencyMutation = useMutation({
    mutationFn: (data: any) => currenciesAPI.create(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["currencies"] });
      setSuccessMessage("Currency added successfully!");
      setCurrencyDialog(false);
      resetCurrencyForm();
      setTimeout(() => setSuccessMessage(""), 3000);
    },
    onError: (error: any) => {
      setErrorMessage(error.response?.data?.detail || "Failed to add currency");
      setTimeout(() => setErrorMessage(""), 3000);
    },
  });

  const updateCurrencyMutation = useMutation({
    mutationFn: ({ code, data }: any) => currenciesAPI.update(code, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["currencies"] });
      setSuccessMessage("Currency updated successfully!");
      setCurrencyDialog(false);
      resetCurrencyForm();
      setEditingCurrency(null);
      setTimeout(() => setSuccessMessage(""), 3000);
    },
    onError: (error: any) => {
      setErrorMessage(
        error.response?.data?.detail || "Failed to update currency",
      );
      setTimeout(() => setErrorMessage(""), 3000);
    },
  });

  const deleteCurrencyMutation = useMutation({
    mutationFn: (code: string) => currenciesAPI.delete(code),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["currencies"] });
      setSuccessMessage("Currency deleted successfully!");
      setDeleteCurrencyConfirm(null);
      setTimeout(() => setSuccessMessage(""), 3000);
    },
    onError: (error: any) => {
      setErrorMessage(
        error.response?.data?.detail ||
          "Failed to delete currency. It may be in use by accounts.",
      );
      setTimeout(() => setErrorMessage(""), 5000);
    },
  });

  const resetCurrencyForm = () => {
    setCurrencyForm({
      code: "",
      name: "",
      symbol: "",
      exchange_rate_to_eur: "1.0",
    });
  };

  const handleEditCurrency = (currency: any) => {
    setEditingCurrency(currency);
    setCurrencyForm({
      code: currency.code,
      name: currency.name,
      symbol: currency.symbol || "",
      // An ECB rate is stored inverted (1 / 10.685): show it readably.
      exchange_rate_to_eur: rateText(currency.exchange_rate_to_eur),
    });
    setCurrencyDialog(true);
  };

  const handleSubmitCurrency = () => {
    if (
      !currencyForm.code ||
      !currencyForm.name ||
      !currencyForm.exchange_rate_to_eur
    ) {
      setErrorMessage("Code, Name, and Exchange Rate are required");
      setTimeout(() => setErrorMessage(""), 3000);
      return;
    }

    const data: Record<string, unknown> = {
      code: currencyForm.code.toUpperCase(),
      name: currencyForm.name,
      symbol: currencyForm.symbol,
      exchange_rate_to_eur: parseFloat(currencyForm.exchange_rate_to_eur),
    };

    if (editingCurrency) {
      // Only a rate that was changed is sent: an unchanged one would be
      // recorded as typed by hand, in place of the ECB's.
      if (currencyForm.exchange_rate_to_eur === rateText(editingCurrency.exchange_rate_to_eur)) {
        delete data.exchange_rate_to_eur;
      }
      updateCurrencyMutation.mutate({ code: editingCurrency.code, data });
    } else {
      createCurrencyMutation.mutate(data);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-3xl font-bold text-foreground mb-2">Settings</h1>
        <p className="text-foreground-muted">
          Manage your account preferences, security, and application
          configuration
        </p>
      </div>

      {successMessage && (
        <div className="p-4 rounded-lg bg-success/10 border border-success/20">
          <p className="text-success">{successMessage}</p>
        </div>
      )}

      {errorMessage && (
        <div className="p-4 rounded-lg bg-error/10 border border-error/20">
          <p className="text-error">{errorMessage}</p>
        </div>
      )}

      {/* Appearance: Classic or New look, chosen by each person */}
      <AppearanceSettings />

      <AccountInfoCard
        user={user}
      />

      <DisplayCurrencyCard
        currenciesData={currenciesData}
        displayCurrency={displayCurrency}
        setDisplayCurrency={setDisplayCurrency}
        settings={settings}
        updateDisplayCurrencyMutation={updateDisplayCurrencyMutation}
      />

      {/* Password and backups have their own pages */}
      <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
        <p className="text-sm text-foreground-muted">
          Your password is changed on the{" "}
          <Link to="/security" className="text-primary underline">Security</Link>{" "}
          page, and backups are made and restored on the{" "}
          <Link to="/backup" className="text-primary underline">Backup</Link> page.
        </p>
      </Card>

      <CurrenciesCard
        autoRates={autoRates}
        autoRatesMutation={autoRatesMutation}
        currenciesData={currenciesData}
        currenciesLoading={currenciesLoading}
        handleEditCurrency={handleEditCurrency}
        rateStatus={rateStatus}
        refreshRatesMutation={refreshRatesMutation}
        resetCurrencyForm={resetCurrencyForm}
        setCurrencyDialog={setCurrencyDialog}
        setDeleteCurrencyConfirm={setDeleteCurrencyConfirm}
        setEditingCurrency={setEditingCurrency}
        user={user}
      />

      <CategorySuggestionsCard
        categorizerStatus={categorizerStatus}
        trainCategorizerMutation={trainCategorizerMutation}
      />

      <AppInfoCard
      />

      <PriceRefreshCard
        settings={settings}
        updateDebugSettingMutation={updateDebugSettingMutation}
      />

      <DebugCard
        settings={settings}
        updateDebugSettingMutation={updateDebugSettingMutation}
        user={user}
      />

      {/* Session Management */}
      <div className="flex justify-center">
        <Button
          variant="outline"
          size="lg"
          onClick={logout}
          className="text-error border-error hover:bg-error/10"
        >
          <LogOut className="w-4 h-4 mr-2" />
          Sign Out
        </Button>
      </div>

      <CurrencyDialog
        autoRates={autoRates}
        createCurrencyMutation={createCurrencyMutation}
        currencyDialog={currencyDialog}
        currencyForm={currencyForm}
        editingCurrency={editingCurrency}
        handleSubmitCurrency={handleSubmitCurrency}
        resetCurrencyForm={resetCurrencyForm}
        setCurrencyDialog={setCurrencyDialog}
        setCurrencyForm={setCurrencyForm}
        setEditingCurrency={setEditingCurrency}
        updateCurrencyMutation={updateCurrencyMutation}
      />

      <DeleteCurrencyDialog
        deleteCurrencyConfirm={deleteCurrencyConfirm}
        deleteCurrencyMutation={deleteCurrencyMutation}
        setDeleteCurrencyConfirm={setDeleteCurrencyConfirm}
      />
    </div>
  );
}
