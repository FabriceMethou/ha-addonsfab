import { Card, Button, Input, Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "../shadcn";
import { Archive, Cloud, CloudUpload, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { backupsAPI } from "../../services/api";
import { useToast } from "../../contexts/ToastContext";
import { errorText, formatDate, formatSize, useBackups } from "./shared";

/** Backups sent to a WebDAV server (e.g. Nextcloud). */
export default function CloudBackupTab() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const { data: backupsData } = useBackups();
  const [cloudConfig, setCloudConfig] = useState({
    webdav_url: "",
    username: "",
    remote_path: "/backups/",
    enabled: false,
  });
  const [cloudBackups, setCloudBackups] = useState<string[]>([]);
  const { data: savedConfig } = useQuery({
    queryKey: ["cloud-config"],
    queryFn: async () => (await backupsAPI.getCloudConfig()).data,
  });
  useEffect(() => {
    if (savedConfig) setCloudConfig(savedConfig);
  }, [savedConfig]);
  const updateCloudConfigMutation = useMutation({
    mutationFn: (data: any) => backupsAPI.updateCloudConfig(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["cloud-config"] });
      toast.success("Cloud backup configuration updated successfully!");
    },
    onError: (error: any) => {
      console.error("Failed to update cloud config:", error);
      toast.error(`Failed to update cloud config: ${errorText(error)}`);
    },
  });
  const listCloudBackupsMutation = useMutation({
    mutationFn: () => backupsAPI.listCloudBackups(),
    onSuccess: (response) => {
      setCloudBackups(response.data.backups || []);
      toast.success("Cloud backups loaded successfully!");
    },
    onError: (error: any) => {
      console.error("Failed to list cloud backups:", error);
      toast.error(`Failed to list cloud backups: ${errorText(error)}`);
    },
  });
  const syncToCloudMutation = useMutation({
    mutationFn: (backupId: string) => backupsAPI.syncToCloud(backupId),
    onSuccess: () => {
      toast.success("Backup synced to cloud successfully!");
    },
    onError: (error: any) => {
      console.error("Failed to sync to cloud:", error);
      toast.error(`Failed to sync to cloud: ${errorText(error)}`);
    },
  });

  return (
    <>
      <div className="mt-4 space-y-6">
        {/* Cloud Configuration */}
        <Card className="p-5 rounded-xl border border-border bg-card/70">
          <h2 className="text-lg font-semibold text-foreground mb-2">WebDAV cloud</h2>
          <p className="text-sm text-foreground-muted mb-6">
            Configure WebDAV settings to sync your backups to cloud storage (Nextcloud, ownCloud, etc.)
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="text-sm font-medium text-foreground mb-2 block">
                WebDAV URL
              </label>
              <Input
                type="url"
                placeholder="https://cloud.example.com/remote.php/dav/files/username/"
                value={cloudConfig.webdav_url}
                onChange={(e) =>
                  setCloudConfig({
                    ...cloudConfig,
                    webdav_url: e.target.value,
                  })
                }
              />
              <p className="text-xs text-foreground-muted mt-1">
                Full WebDAV endpoint URL
              </p>
            </div>

            <div>
              <label className="text-sm font-medium text-foreground mb-2 block">
                Username
              </label>
              <Input
                type="text"
                placeholder="username"
                value={cloudConfig.username}
                onChange={(e) =>
                  setCloudConfig({
                    ...cloudConfig,
                    username: e.target.value,
                  })
                }
              />
            </div>

            <div>
              <label className="text-sm font-medium text-foreground mb-2 block">
                Remote folder
              </label>
              <Input
                type="text"
                placeholder="/backups/"
                value={cloudConfig.remote_path}
                onChange={(e) =>
                  setCloudConfig({
                    ...cloudConfig,
                    remote_path: e.target.value,
                  })
                }
              />
              <p className="text-xs text-foreground-muted mt-1">
                Folder path on the WebDAV server
              </p>
            </div>

            <div className="sm:col-span-2">
              <label className="text-sm font-medium text-foreground mb-2 block">
                Cloud backup
              </label>
              <Select
                value={cloudConfig.enabled ? 'yes' : 'no'}
                onValueChange={(value) =>
                  setCloudConfig({
                    ...cloudConfig,
                    enabled: value === 'yes',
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
          </div>

          <div className="mt-4">
            <p className="text-xs text-foreground-muted">
              The password goes in the add-on's settings in Home Assistant (WebDAV password), so it is never stored in MyFinance. Once this is on, each daily automatic backup is also sent here.
            </p>
          </div>

          <Button
            onClick={() => updateCloudConfigMutation.mutate(cloudConfig)}
            disabled={updateCloudConfigMutation.isPending}
            className="w-full mt-4"
          >
            <Cloud className="w-4 h-4 mr-2" />
            Save
          </Button>
        </Card>

        {/* Cloud Backup Actions */}
        <Card className="p-5 rounded-xl border border-border bg-card/70">
          <h2 className="text-lg font-semibold text-foreground mb-2">On the cloud</h2>
          <p className="text-sm text-foreground-muted mb-6">
            View remote backups and sync local backups to the cloud
          </p>

          <div className="flex gap-4 mb-6">
            <Button
              onClick={() => listCloudBackupsMutation.mutate()}
              disabled={listCloudBackupsMutation.isPending || !cloudConfig.enabled}
              variant="outline"
              className="flex-1"
            >
              <RefreshCw className={`w-4 h-4 mr-2 ${listCloudBackupsMutation.isPending ? 'animate-spin' : ''}`} />
              {listCloudBackupsMutation.isPending ? 'Loading...' : 'List Remote Backups'}
            </Button>
          </div>

          {cloudBackups.length > 0 && (
            <div>
              <h3 className="text-sm font-semibold text-foreground mb-3">Backups on the cloud</h3>
              <div className="space-y-2">
                {cloudBackups.map((backup: string, index: number) => (
                  <div key={index} className="p-3 rounded-lg bg-background border border-border flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Cloud className="w-4 h-4 text-foreground-muted" aria-hidden />
                      <span className="text-sm text-foreground font-medium">{backup}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {cloudBackups.length === 0 && listCloudBackupsMutation.isSuccess && (
            <div className="text-center py-8">
              <Cloud className="w-16 h-16 text-foreground-muted mx-auto mb-3" />
              <p className="text-sm text-foreground-muted">No remote backups found</p>
            </div>
          )}
        </Card>

        {/* Sync Local Backups */}
        {backupsData && backupsData.length > 0 && (
          <Card className="p-5 rounded-xl border border-border bg-card/70">
            <h2 className="text-lg font-semibold text-foreground mb-2">Send local backups to the cloud</h2>
            <p className="text-sm text-foreground-muted mb-6">
              Upload your local backups to the configured WebDAV server
            </p>

            <div className="space-y-2">
              {backupsData.slice(0, 10).map((backup: any) => (
                <div key={backup.id} className="p-3 rounded-lg bg-background border border-border flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <Archive className="w-4 h-4 text-foreground-muted" />
                    <div>
                      <p className="text-sm font-medium text-foreground">
                        Backup #{backup.id} - {formatDate(backup.timestamp)}
                      </p>
                      <p className="text-xs text-foreground-muted">
                        {formatSize(backup.size_bytes)} • {backup.type}
                      </p>
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => syncToCloudMutation.mutate(backup.id.toString())}
                    disabled={syncToCloudMutation.isPending || !cloudConfig.enabled}
                  >
                    <CloudUpload className="w-4 h-4 mr-1" />
                    Sync to Cloud
                  </Button>
                </div>
              ))}
            </div>
          </Card>
        )}
      </div>
    </>
  );
}
