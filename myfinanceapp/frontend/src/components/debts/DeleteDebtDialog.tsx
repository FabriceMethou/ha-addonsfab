import { AlertTriangle } from "lucide-react";
import { Button, Dialog, DialogContent, DialogHeader, DialogFooter, DialogTitle, DialogDescription } from "../shadcn";

/** Moved out of the page unchanged; every prop is the page's own. */
export default function DeleteDebtDialog(props: any) {
  const { deleteConfirm, deleteMutation, setDeleteConfirm } = props;
  return (
    <>
      <Dialog
        open={!!deleteConfirm}
        onOpenChange={() => setDeleteConfirm(null)}
      >
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>Delete this debt?</DialogTitle>
            <DialogDescription className="sr-only">
              Confirm deletion of this debt and all associated payment history.
            </DialogDescription>
          </DialogHeader>

          <div className="py-4">
            <div className="flex items-start gap-3 p-4 rounded-lg bg-warning/10 text-warning border border-warning/20">
              <AlertTriangle className="h-5 w-5 flex-shrink-0 mt-0.5" />
              <p className="text-sm">
                Are you sure you want to delete the debt "
                {deleteConfirm?.creditor}"? This will also delete all payment
                history for this debt.
              </p>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteConfirm(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => deleteMutation.mutate(deleteConfirm.id)}
              loading={deleteMutation.isPending}
            >
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
