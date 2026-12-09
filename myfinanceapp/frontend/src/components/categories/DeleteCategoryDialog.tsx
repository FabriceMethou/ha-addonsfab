import { AlertTriangle } from "lucide-react";
import { Button, Dialog, DialogContent, DialogHeader, DialogFooter, DialogTitle, DialogDescription } from "../shadcn";

/** Moved out of the page unchanged; every prop is the page's own. */
export default function DeleteCategoryDialog(props: any) {
  const { deleteConfirm, deleteSubtypeMutation, deleteTypeMutation, handleConfirmDelete, setDeleteConfirm } = props;
  return (
    <>
      <Dialog open={!!deleteConfirm} onOpenChange={() => setDeleteConfirm(null)}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>Delete this category?</DialogTitle>
            <DialogDescription className="sr-only">
              Confirm deletion of this category or subcategory.
            </DialogDescription>
          </DialogHeader>

          <div className="py-4 space-y-3">
            <div className="flex items-start gap-3 p-4 rounded-lg bg-warning/10 text-warning border border-warning/20">
              <AlertTriangle className="h-5 w-5 flex-shrink-0 mt-0.5" />
              <p className="text-sm">
                Are you sure you want to delete the {deleteConfirm?.type} "{deleteConfirm?.item?.name}"?
              </p>
            </div>
            {deleteConfirm?.warning && (
              <div className="flex items-start gap-3 p-4 rounded-lg bg-error/10 text-error border border-error/20">
                <AlertTriangle className="h-5 w-5 flex-shrink-0 mt-0.5" />
                <p className="text-sm">{deleteConfirm.warning}</p>
              </div>
            )}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteConfirm(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={handleConfirmDelete}
              loading={deleteTypeMutation.isPending || deleteSubtypeMutation.isPending}
            >
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
