import { Button, Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "../shadcn";

/** Moved out of the page unchanged; every prop is the page's own. */
export default function DeleteBackupDialog(props: any) {
  const { deleteConfirm, deleteMutation, formatDate, setDeleteConfirm } = props;
  return (
    <>
      <Dialog open={!!deleteConfirm} onOpenChange={() => setDeleteConfirm(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete Backup</DialogTitle>
            <DialogDescription className="sr-only">
              Confirm deletion of this backup file.
            </DialogDescription>
          </DialogHeader>

          <div className="p-4 rounded-lg bg-primary/10 border border-primary/20">
            <p className="text-foreground">
              Are you sure you want to delete backup #{deleteConfirm?.id}?
            </p>
            <p className="text-sm text-foreground-muted mt-1">
              {deleteConfirm?.description || formatDate(deleteConfirm?.timestamp)}
            </p>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteConfirm(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => deleteMutation.mutate(deleteConfirm.id)}
              disabled={deleteMutation.isPending}
            >
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
