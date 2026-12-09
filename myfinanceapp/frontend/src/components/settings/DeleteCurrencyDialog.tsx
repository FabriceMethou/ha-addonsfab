import { Button, Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "../shadcn";

/** Moved out of the page unchanged; every prop is the page's own. */
export default function DeleteCurrencyDialog(props: any) {
  const { deleteCurrencyConfirm, deleteCurrencyMutation, setDeleteCurrencyConfirm } = props;
  return (
    <>
      {/* Delete Currency Confirmation Dialog */}
      <Dialog
        open={!!deleteCurrencyConfirm}
        onOpenChange={() => setDeleteCurrencyConfirm(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete this currency?</DialogTitle>
            <DialogDescription className="sr-only">
              Confirm deletion of this currency from your available options.
            </DialogDescription>
          </DialogHeader>

          <div className="p-4 rounded-lg bg-warning/10 border border-warning/20 mb-4">
            <p className="text-foreground">
              Are you sure you want to delete{" "}
              <strong>{deleteCurrencyConfirm?.code}</strong> -{" "}
              {deleteCurrencyConfirm?.name}?
            </p>
          </div>
          <p className="text-sm text-foreground-muted">
            This currency will be deactivated and no longer available for new
            accounts. Existing accounts using this currency will not be
            affected.
          </p>

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setDeleteCurrencyConfirm(null)}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() =>
                deleteCurrencyMutation.mutate(deleteCurrencyConfirm.code)
              }
              disabled={deleteCurrencyMutation.isPending}
            >
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
