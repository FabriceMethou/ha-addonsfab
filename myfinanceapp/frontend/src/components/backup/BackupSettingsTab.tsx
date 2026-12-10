import { Card, Button, Input, Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "../shadcn";
import { Sparkles } from "lucide-react";
import { format } from "date-fns";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { backupsAPI } from "../../services/api";
import { useToast } from "../../contexts/ToastContext";
import { errorText } from "./shared";

/** How long backups are kept, and cleaning up old ones. */
export default function BackupSettingsTab() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [backupSettings, setBackupSettings] = useState({
    auto_backup_enabled: true,
    retention_days: 30,
    max_backups: 50,
    compress_backups: true,
  });
  const { data: settingsData } = useQuery({
    queryKey: ["backup-settings"],
    queryFn: async () => (await backupsAPI.getSettings()).data,
  });
  useEffect(() => {
    if (settingsData?.settings) setBackupSettings(settingsData.settings);
  }, [settingsData]);
  const updateSettingsMutation = useMutation({
    mutationFn: (data: any) => backupsAPI.updateSettings(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["backup-settings"] });
      toast.success("Backup settings updated successfully!");
    },
    onError: (error: any) => {
      console.error("Failed to update backup settings:", error);
      toast.error(`Failed to update backup settings: ${errorText(error)}`);
    },
  });
  const cleanupMutation = useMutation({
    mutationFn: () => backupsAPI.cleanup(),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["backups"] });
      queryClient.invalidateQueries({ queryKey: ["backup-settings"] });
      toast.success("Backup cleanup completed!");
    },
    onError: (error: any) => {
      console.error("Failed to cleanup backups:", error);
      toast.error(`Failed to cleanup backups: ${errorText(error)}`);
    },
  });

  return (
    <>
      <div className="mt-4 space-y-6">
        {/* Automation Settings */}
        <Card className="p-5 rounded-xl border border-border bg-card/70">
          <h2 className="text-lg font-semibold text-foreground mb-4">Automatic backups</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="text-sm font-medium text-foreground mb-2 block">
                Automatic backups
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
                Keep for (days)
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
                Most backups to keep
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
                Compress backups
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

          <div className="mt-4">
            <p className="text-xs text-foreground-muted">
              Automatic backups run every 24 hours when enabled.
              Manual backups and pre-restore backups are never deleted automatically.
            </p>
          </div>

          <Button
            onClick={() => updateSettingsMutation.mutate(backupSettings)}
            disabled={updateSettingsMutation.isPending}
            className="w-full mt-4"
          >
            Save
          </Button>
        </Card>

        {/* Statistics */}
        {settingsData?.statistics && (
          <Card className="p-5 rounded-xl border border-border bg-card/70">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-semibold text-foreground">Statistics</h2>
              <Button
                variant="outline"
                size="sm"
                onClick={() => cleanupMutation.mutate()}
                disabled={cleanupMutation.isPending}
              >
                <Sparkles className="w-4 h-4 mr-2" />
                Clean up now
              </Button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-4">
              <div>
                <p className="text-sm text-foreground-muted">Backups</p>
                <p className="text-xl font-bold text-foreground">
                  {settingsData.statistics.total_backups}
                </p>
              </div>

              <div>
                <p className="text-sm text-foreground-muted">Total size</p>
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
                  Oldest: {format(new Date(settingsData.statistics.oldest_backup), 'd MMM yyyy, HH:mm')}
                </p>
                <p className="text-sm text-foreground-muted">
                  Newest: {format(new Date(settingsData.statistics.newest_backup), 'd MMM yyyy, HH:mm')}
                </p>
              </div>
            )}
          </Card>
        )}
      </div>
    </>
  );
}
