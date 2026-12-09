import { Card, Badge, Switch, Label } from "../shadcn";
import { Bug, Terminal } from "lucide-react";

/** Moved out of the page unchanged; every prop is the page's own. */
export default function DebugCard(props: any) {
  const { settings, updateDebugSettingMutation, user } = props;
  return (
    <>
      {/* Debug Settings: for development, administrators only */}
      {user?.is_admin && (
      <Card className="p-6 rounded-xl border border-warning/50 bg-card/50 backdrop-blur-sm">
        <div className="flex items-center gap-2 mb-4">
          <Bug className="w-5 h-5 text-warning" />
          <h2 className="text-lg font-semibold text-foreground">
            Debug Settings
          </h2>
          <Badge
            variant="outline"
            className="ml-auto border-warning text-warning"
          >
            Development
          </Badge>
        </div>
        <div className="border-t border-border pt-4 space-y-4">
          <div className="p-4 rounded-lg bg-warning/10 border border-warning/20">
            <p className="text-sm text-foreground-muted">
              Debug settings are intended for development and troubleshooting.
              Enable the master debug mode to access individual debug options.
            </p>
          </div>

          {/* Master Debug Toggle */}
          <div className="flex items-center justify-between py-3 px-4 rounded-lg bg-card hover:bg-muted/50 transition-colors">
            <div className="flex items-center gap-3">
              <Terminal className="w-5 h-5 text-warning" />
              <div>
                <Label className="text-base font-medium text-foreground">
                  Enable Debug Mode
                </Label>
                <p className="text-sm text-foreground-muted">
                  Master toggle for all debug features
                </p>
              </div>
            </div>
            <Switch
              checked={!!settings?.debug_mode}
              onChange={(checked) => {
                updateDebugSettingMutation.mutate({
                  key: "debug_mode",
                  value: checked,
                });
              }}
            />
          </div>

          {/* Debug Options - Only visible when debug mode is enabled */}
          {settings?.debug_mode && (
            <div className="ml-4 pl-4 border-l-2 border-warning/30 space-y-3">
              {/* Auto-recalculate balances */}
              <div className="flex items-center justify-between py-2">
                <div>
                  <Label className="text-sm font-medium text-foreground">
                    Auto-Recalculate Balances
                  </Label>
                  <p className="text-xs text-foreground-muted">
                    Automatically recalculate account balances on page load
                  </p>
                </div>
                <Switch
                  checked={!!settings?.debug_auto_recalculate}
                  onChange={(checked) => {
                    updateDebugSettingMutation.mutate({
                      key: "debug_auto_recalculate",
                      value: checked,
                    });
                  }}
                />
              </div>

              {/* Show debug logs */}
              <div className="flex items-center justify-between py-2">
                <div>
                  <Label className="text-sm font-medium text-foreground">
                    Show Debug Logs
                  </Label>
                  <p className="text-xs text-foreground-muted">
                    Display debug information in browser console
                  </p>
                </div>
                <Switch
                  checked={!!settings?.debug_show_logs}
                  onChange={(checked) => {
                    updateDebugSettingMutation.mutate({
                      key: "debug_show_logs",
                      value: checked,
                    });
                  }}
                />
              </div>

              {/* Log API calls */}
              <div className="flex items-center justify-between py-2">
                <div>
                  <Label className="text-sm font-medium text-foreground">
                    Log API Calls
                  </Label>
                  <p className="text-xs text-foreground-muted">
                    Log all API requests and responses to console
                  </p>
                </div>
                <Switch
                  checked={!!settings?.debug_log_api_calls}
                  onChange={(checked) => {
                    updateDebugSettingMutation.mutate({
                      key: "debug_log_api_calls",
                      value: checked,
                    });
                  }}
                />
              </div>

              {/* Log transaction operations */}
              <div className="flex items-center justify-between py-2">
                <div>
                  <Label className="text-sm font-medium text-foreground">
                    Log Transaction Operations
                  </Label>
                  <p className="text-xs text-foreground-muted">
                    Log transaction create/update/delete operations
                  </p>
                </div>
                <Switch
                  checked={!!settings?.debug_log_transactions}
                  onChange={(checked) => {
                    updateDebugSettingMutation.mutate({
                      key: "debug_log_transactions",
                      value: checked,
                    });
                  }}
                />
              </div>
            </div>
          )}
        </div>
      </Card>
      )}
    </>
  );
}
