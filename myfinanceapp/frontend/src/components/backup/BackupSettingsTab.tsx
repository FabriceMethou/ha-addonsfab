import { Card, Button, Input, Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "../shadcn";
import { Sparkles } from "lucide-react";
import { format } from "date-fns";

/** Moved out of the page unchanged; every prop is the page's own. */
export default function BackupSettingsTab(props: any) {
  const { backupSettings, cleanupMutation, setBackupSettings, settingsData, updateSettingsMutation } = props;
  return (
    <>
      <div className="mt-4 space-y-6">
        {/* Automation Settings */}
        <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
          <h2 className="text-lg font-semibold text-foreground mb-4">Backup Automation Settings</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="text-sm font-medium text-foreground mb-2 block">
                Auto Backup Enabled
              </label>
              <Select
                value={backupSettings.auto_backup_enabled ? 'yes' : 'no'}
                onValueChange={(value) =>
                  setBackupSettings({
                    ...backupSettings,
                    auto_backup_enabled: value === 'yes',
                  })
                }
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="yes">Enabled</SelectItem>
                  <SelectItem value="no">Disabled</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div>
              <label className="text-sm font-medium text-foreground mb-2 block">
                Retention Days
              </label>
              <Input
                type="number"
                value={backupSettings.retention_days}
                onChange={(e) =>
                  setBackupSettings({
                    ...backupSettings,
                    retention_days: parseInt(e.target.value) || 30,
                  })
                }
              />
              <p className="text-xs text-foreground-muted mt-1">
                Delete auto backups older than this many days
              </p>
            </div>

            <div>
              <label className="text-sm font-medium text-foreground mb-2 block">
                Max Backups
              </label>
              <Input
                type="number"
                value={backupSettings.max_backups}
                onChange={(e) =>
                  setBackupSettings({
                    ...backupSettings,
                    max_backups: parseInt(e.target.value) || 50,
                  })
                }
              />
              <p className="text-xs text-foreground-muted mt-1">
                Maximum number of backups to keep
              </p>
            </div>

            <div>
              <label className="text-sm font-medium text-foreground mb-2 block">
                Compress Backups
              </label>
              <Select
                value={backupSettings.compress_backups ? 'yes' : 'no'}
                onValueChange={(value) =>
                  setBackupSettings({
                    ...backupSettings,
                    compress_backups: value === 'yes',
                  })
                }
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="yes">Enabled (Gzip)</SelectItem>
                  <SelectItem value="no">Disabled</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="mt-4 p-4 rounded-lg bg-primary/10 border border-primary/20">
            <p className="text-sm text-foreground">
              <strong>Auto-Backup Schedule:</strong> Automatic backups run every 24 hours when enabled.
              Manual backups and pre-restore backups are never deleted automatically.
            </p>
          </div>

          <Button
            onClick={() => updateSettingsMutation.mutate(backupSettings)}
            disabled={updateSettingsMutation.isPending}
            className="w-full mt-4"
          >
            Save Settings
          </Button>
        </Card>

        {/* Statistics */}
        {settingsData?.statistics && (
          <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-semibold text-foreground">Backup Statistics</h2>
              <Button
                variant="outline"
                size="sm"
                onClick={() => cleanupMutation.mutate()}
                disabled={cleanupMutation.isPending}
              >
                <Sparkles className="w-4 h-4 mr-2" />
                Run Cleanup Now
              </Button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-4">
              <div>
                <p className="text-sm text-foreground-muted">Total Backups</p>
                <p className="text-xl font-bold text-foreground">
                  {settingsData.statistics.total_backups}
                </p>
              </div>

              <div>
                <p className="text-sm text-foreground-muted">Total Size</p>
                <p className="text-xl font-bold text-foreground">
                  {settingsData.statistics.total_size_mb} MB
                </p>
              </div>

              {settingsData.statistics.by_type && (
                <>
                  <div>
                    <p className="text-sm text-foreground-muted">Manual</p>
                    <p className="text-xl font-bold text-foreground">
                      {settingsData.statistics.by_type.manual || 0}
                    </p>
                  </div>

                  <div>
                    <p className="text-sm text-foreground-muted">Auto</p>
                    <p className="text-xl font-bold text-foreground">
                      {settingsData.statistics.by_type.auto || 0}
                    </p>
                  </div>

                  <div>
                    <p className="text-sm text-foreground-muted">Pre-Restore</p>
                    <p className="text-xl font-bold text-foreground">
                      {settingsData.statistics.by_type.pre_restore || 0}
                    </p>
                  </div>
                </>
              )}
            </div>

            {settingsData.statistics.oldest_backup && (
              <div className="mt-4 pt-4 border-t border-border">
                <p className="text-sm text-foreground-muted">
                  Oldest Backup: {format(new Date(settingsData.statistics.oldest_backup), 'MMM dd, yyyy HH:mm')}
                </p>
                <p className="text-sm text-foreground-muted">
                  Newest Backup: {format(new Date(settingsData.statistics.newest_backup), 'MMM dd, yyyy HH:mm')}
                </p>
              </div>
            )}
          </Card>
        )}
      </div>
    </>
  );
}
