import { Card, Button, Table, TableHeader, TableBody, TableHead, TableRow, TableCell } from "../shadcn";
import { RotateCcw, HardDrive, AlertTriangle, Download } from "lucide-react";
import { backupTypeLabel } from "./backupType";
import { useState } from "react";
import { useToast } from "../../contexts/ToastContext";
import { downloadBackup, formatDate, formatSize, useBackups } from "./shared";
import RestoreConfirmDialog from "./RestoreConfirmDialog";

/** Pick a backup to restore. */
export default function RestoreTab() {
  const toast = useToast();
  const { data: backupsData } = useBackups();
  const [restoreConfirm, setRestoreConfirm] = useState<any>(null);
  const handleDownloadBackup = (backup: any) => downloadBackup(backup, toast.error);

  return (
    <>
      <div className="mt-4 space-y-4">
        <div className="p-4 rounded-lg bg-warning/10 border border-warning/20">
          <div className="flex items-center gap-2 text-warning">
            <AlertTriangle className="w-5 h-5" />
            <span className="font-semibold">Warning: Restoring a backup will replace your current database.</span>
          </div>
          <p className="text-sm text-foreground-muted mt-1">
            A pre-restore backup will be automatically created before restoration.
          </p>
        </div>

        {backupsData && backupsData.length > 0 ? (
          <Card className="overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>ID</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Size</TableHead>
                  <TableHead>Description</TableHead>
                  <TableHead className="text-center"><span className="sr-only">Action</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {backupsData.map((backup: any) => (
                  <TableRow key={backup.id}>
                    <TableCell>
                      <span className="text-foreground-muted tabular-nums">#{backup.id}</span>
                    </TableCell>
                    <TableCell>{formatDate(backup.timestamp)}</TableCell>
                    <TableCell>
                      <span className="text-foreground-muted">{backupTypeLabel(backup.type)}</span>
                    </TableCell>
                    <TableCell>{formatSize(backup.size_bytes)}</TableCell>
                    <TableCell>
                      <span className="text-sm text-foreground-muted truncate max-w-[200px] block">
                        {backup.description || '-'}
                      </span>
                    </TableCell>
                    <TableCell className="text-center">
                      <div className="flex items-center justify-center gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => handleDownloadBackup(backup)}
                        >
                          <Download className="w-4 h-4 mr-1" />
                          Download
                        </Button>
                        <Button
                          size="sm"
                          variant="warning"
                          onClick={() => setRestoreConfirm(backup)}
                        >
                          <RotateCcw className="w-4 h-4 mr-1" />
                          Restore
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
        ) : (
          <div className="text-center py-16">
            <HardDrive className="w-20 h-20 text-foreground-muted mx-auto mb-4" />
            <h3 className="text-lg font-semibold text-foreground-muted mb-2">No backups yet</h3>
            <p className="text-sm text-foreground-muted">
              Create your first backup in the 'Create Backup' tab
            </p>
          </div>
        )}
      </div>

      <RestoreConfirmDialog restoreConfirm={restoreConfirm} onClose={() => setRestoreConfirm(null)} />
    </>
  );
}
