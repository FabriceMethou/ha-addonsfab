import { Button, Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "../shadcn";
import { RotateCcw, AlertTriangle } from "lucide-react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { backupsAPI } from "../../services/api";
import { useToast } from "../../contexts/ToastContext";
import { errorText, formatDate, formatSize } from "./shared";

/** "Restore this backup?": a backup of today's data is taken first.
 * `restoreConfirm`: the backup, null while closed. */
export default function RestoreConfirmDialog({ restoreConfirm, onClose }: { restoreConfirm: any | null; onClose: () => void }) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const restoreMutation = useMutation({
    mutationFn: (id: string) => backupsAPI.restore(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["backups"] });
      onClose();
      toast.success("Backup restored successfully! Please refresh the page.");
    },
    onError: (error: any) => {
      console.error("Failed to restore backup:", error);
      toast.error(`Failed to restore backup: ${errorText(error)}`);
    },
  });

  return (
    <>
      <Dialog open={!!restoreConfirm} onOpenChange={() => onClose()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-warning" />
              Restore this backup?
            </DialogTitle>
            <DialogDescription>
              Review the backup details before restoring your database.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="p-4 rounded-lg bg-warning/10 border border-warning/20">
              <p className="font-semibold text-warning">
                This action will replace your current database!
              </p>
              <p className="text-sm text-foreground-muted mt-1">
                A pre-restore backup will be automatically created before proceeding.
              </p>
            </div>

            {restoreConfirm && (
              <div>
                <p className="font-medium text-foreground mb-2">This backup</p>
                <ul className="text-sm text-foreground-muted space-y-1 pl-4">
                  <li>ID: #{restoreConfirm.id}</li>
                  <li>Date: {formatDate(restoreConfirm.timestamp)}</li>
                  <li>Type: {restoreConfirm.type}</li>
                  <li>Size: {formatSize(restoreConfirm.size_bytes)}</li>
                  {restoreConfirm.description && (
                    <li>Description: {restoreConfirm.description}</li>
                  )}
                </ul>
              </div>
            )}

            <p className="text-error font-semibold">Are you sure you want to proceed?</p>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => onClose()}>
              Cancel
            </Button>
            <Button
              variant="warning"
              onClick={() => restoreMutation.mutate(restoreConfirm.id)}
              disabled={restoreMutation.isPending}
            >
              <RotateCcw className="w-4 h-4 mr-2" />
              {restoreMutation.isPending ? 'Restoring...' : 'Restore Backup'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
