import { Card, Button, Input, Badge, Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "../shadcn";
import { Archive, Cloud, CloudUpload, RefreshCw } from "lucide-react";

/** Moved out of the page unchanged; every prop is the page's own. */
export default function CloudBackupTab(props: any) {
  const { backupsData, cloudBackups, cloudConfig, formatDate, formatSize, listCloudBackupsMutation, setCloudConfig, syncToCloudMutation, updateCloudConfigMutation } = props;
  return (
    <>
      <div className="mt-4 space-y-6">
        {/* Cloud Configuration */}
        <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
          <h2 className="text-lg font-semibold text-foreground mb-2">WebDAV Cloud Configuration</h2>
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
                Remote Path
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
                Enable Cloud Backup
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

          <div className="mt-4 p-4 rounded-lg bg-primary/10 border border-primary/20">
            <p className="text-sm text-foreground">
              <strong>Security Note:</strong> The password must be set via the <code className="bg-background px-2 py-1 rounded">WEBDAV_PASSWORD</code> environment variable on the backend server. This ensures credentials are never stored in the database.
            </p>
          </div>

          <Button
            onClick={() => updateCloudConfigMutation.mutate(cloudConfig)}
            disabled={updateCloudConfigMutation.isPending}
            className="w-full mt-4"
          >
            <Cloud className="w-4 h-4 mr-2" />
            Save Cloud Configuration
          </Button>
        </Card>

        {/* Cloud Backup Actions */}
        <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
          <h2 className="text-lg font-semibold text-foreground mb-2">Cloud Backup Operations</h2>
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
              <h3 className="text-sm font-semibold text-foreground mb-3">Remote Backups:</h3>
              <div className="space-y-2">
                {cloudBackups.map((backup: string, index: number) => (
                  <div key={index} className="p-3 rounded-lg bg-background border border-border flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Cloud className="w-4 h-4 text-primary" />
                      <span className="text-sm text-foreground font-medium">{backup}</span>
                    </div>
                    <Badge variant="outline">Remote</Badge>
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
          <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
            <h2 className="text-lg font-semibold text-foreground mb-2">Sync Local Backups to Cloud</h2>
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
