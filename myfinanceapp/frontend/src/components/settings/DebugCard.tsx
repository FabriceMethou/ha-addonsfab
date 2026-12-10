import { Card, Switch, Label } from "../shadcn";
import { useAuth } from "../../contexts/AuthContext";
import { useSaveSetting, useSettings } from "./shared";

const OPTIONS = [
  ["debug_auto_recalculate", "Recalculate balances on page load", "Account balances are recomputed every time a page opens"],
  ["debug_show_logs", "Show debug logs", "Debug information in the browser console"],
  ["debug_log_api_calls", "Log API calls", "Every request and response in the console"],
  ["debug_log_transactions", "Log transaction changes", "Each add, change and delete of a line in the console"],
] as const;

/** For troubleshooting; administrators only. */
export default function DebugCard() {
  const { user } = useAuth();
  const { data: settings } = useSettings();
  const save = useSaveSetting("Failed to update debug setting");
  if (!user?.is_admin) return null;
  const set = (key: string, value: boolean) => save.mutate({ key, value });
  return (
    <Card className="p-5 rounded-xl border border-border bg-card/70">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-foreground"><label htmlFor="debug-mode">
            Debug mode
          </label></h2>
          <p className="text-sm text-foreground-muted">
            For troubleshooting. Turning it on shows the options below.
          </p>
        </div>
        <Switch id="debug-mode" checked={!!settings?.debug_mode} onChange={(c) => set("debug_mode", c)} />
      </div>

      {settings?.debug_mode && (
        <div className="mt-4 pt-4 border-t border-border space-y-3">
          {OPTIONS.map(([key, label, help]) => (
            <div key={key} className="flex items-center justify-between gap-4">
              <div>
                <Label htmlFor={key} className="text-sm font-medium text-foreground">{label}</Label>
                <p className="text-xs text-foreground-muted">{help}</p>
              </div>
              <Switch id={key} checked={!!settings?.[key]} onChange={(c) => set(key, c)} />
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
