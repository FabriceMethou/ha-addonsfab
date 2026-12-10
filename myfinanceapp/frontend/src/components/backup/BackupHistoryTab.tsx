import { Card, Button, Table, TableHeader, TableBody, TableHead, TableRow, TableCell } from "../shadcn";
import { Trash2, HardDrive, Download } from "lucide-react";
import { backupTypeLabel } from "./backupType";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { backupsAPI } from "../../services/api";
import { useToast } from "../../contexts/ToastContext";
import { downloadBackup, errorText, formatDate, formatSize, useBackups } from "./shared";
import ConfirmDialog from "../ConfirmDialog";

/** Every backup, to download or delete. `onCreate` goes to the Create tab. */
export default function BackupHistoryTab({ onCreate }: { onCreate: () => void }) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const { data: backupsData } = useBackups();
  const [deleteConfirm, setDeleteConfirm] = useState<any>(null);
  const handleDownloadBackup = (backup: any) => downloadBackup(backup, toast.error);
  const deleteMutation = useMutation({
    mutationFn: (id: string) => backupsAPI.delete(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["backups"] });
      setDeleteConfirm(null);
      toast.success("Backup deleted successfully!");
    },
    onError: (error: any) => {
      console.error("Failed to delete backup:", error);
      toast.error(`Failed to delete backup: ${errorText(error)}`);
    },
  });

  return (
    <>
      <div className="mt-4">
        {backupsData && backupsData.length > 0 ? (
          <Card className="overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>ID</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Size</TableHead>
                  <TableHead>Transactions</TableHead>
                  <TableHead>Accounts</TableHead>
                  <TableHead>Description</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {backupsData.map((backup: any) => (
                  <TableRow key={backup.id}>
                    <TableCell>
                      <span className="text-foreground-muted tabular-nums">#{backup.id}</span>
                    </TableCell>
                    <TableCell className="text-sm">{formatDate(backup.timestamp)}</TableCell>
                    <TableCell>
                      <span className="text-foreground-muted">{backupTypeLabel(backup.type)}</span>
                    </TableCell>
                    <TableCell className="font-medium">{formatSize(backup.size_bytes)}</TableCell>
                    <TableCell>
                      <span className="tabular-nums">{backup.stats?.transactions || '?'}</span>
                    </TableCell>
                    <TableCell>
                      <span className="tabular-nums">{backup.stats?.accounts || '?'}</span>
                    </TableCell>
                    <TableCell>
                      <span className="text-sm text-foreground-muted truncate max-w-[200px] block">
                        {backup.description || '-'}
                      </span>
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-2">
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => handleDownloadBackup(backup)}
                          aria-label={`Download backup ${backup.id}`}
                          title="Download"
                          className="text-foreground-muted hover:text-foreground"
                        >
                          <Download className="w-4 h-4" />
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setDeleteConfirm(backup)}
                          aria-label={`Delete backup ${backup.id}`}
                          title="Delete"
                          className="text-foreground-muted hover:text-error"
                        >
                          <Trash2 className="w-4 h-4" />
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
            <p className="text-sm text-foreground-muted mb-6">
              Your backup history will appear here after creating backups
            </p>
            <Button onClick={onCreate}>Create a backup</Button>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={!!deleteConfirm}
        onClose={() => setDeleteConfirm(null)}
        title="Delete this backup?"
        description={deleteConfirm && `Backup #${deleteConfirm.id}, ${deleteConfirm.description || formatDate(deleteConfirm.timestamp)}, is deleted for good.`}
        onConfirm={() => deleteMutation.mutate(deleteConfirm.id)}
        pending={deleteMutation.isPending}
      />
    </>
  );
}
