// Settings Page - User Preferences and Account Management
import { useEffect } from "react";
import { Link } from "react-router-dom";
import PageHeader from "../components/PageHeader";
import { Card } from "../components/shadcn";
import AppearanceSettings from "../components/AppearanceSettings";
import AccountInfoCard from "../components/settings/AccountInfoCard";
import DisplayCurrencyCard from "../components/settings/DisplayCurrencyCard";
import CurrenciesCard from "../components/settings/CurrenciesCard";
import CategorySuggestionsCard from "../components/settings/CategorySuggestionsCard";
import AppInfoCard from "../components/settings/AppInfoCard";
import PriceRefreshCard from "../components/settings/PriceRefreshCard";
import DebugCard from "../components/settings/DebugCard";
import { useSettings } from "../components/settings/shared";

export default function SettingsPage() {
  const { data: settings } = useSettings();

  // The API interceptor reads the debug settings from localStorage.
  useEffect(() => {
    if (settings) {
      const debugSettings = {
        debug_mode: settings.debug_mode,
        debug_auto_recalculate: settings.debug_auto_recalculate,
        debug_show_logs: settings.debug_show_logs,
        debug_log_api_calls: settings.debug_log_api_calls,
        debug_log_transactions: settings.debug_log_transactions,
      };
      localStorage.setItem("debug_settings", JSON.stringify(debugSettings));
    }
  }, [settings]);

  return (
    <div className="space-y-6">
      <PageHeader title="Settings" />

      {/* Theme, chosen by each person */}
      <AppearanceSettings />

      <AccountInfoCard />

      <DisplayCurrencyCard />

      {/* Password and backups have their own pages */}
      <Card className="p-5 rounded-xl border border-border bg-card/70">
        <p className="text-sm text-foreground-muted">
          Your password is changed on the{" "}
          <Link to="/security" className="text-primary underline">Security</Link>{" "}
          page, and backups are made and restored on the{" "}
          <Link to="/backup" className="text-primary underline">Backup</Link> page.
        </p>
      </Card>

      <CurrenciesCard />

      <CategorySuggestionsCard />

      <AppInfoCard />

      <PriceRefreshCard />

      <DebugCard />
    </div>
  );
}
