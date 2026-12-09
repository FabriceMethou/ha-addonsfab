import { Button, Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "../shadcn";
import { } from "lucide-react";

/** Moved out of the page unchanged; every prop is the page's own. */
export default function DeleteUserDialog(props: any) {
  const { deleteUserConfirm, deleteUserMutation, setDeleteUserConfirm } = props;
  return (
    <>
      <Dialog
        open={!!deleteUserConfirm}
        onOpenChange={() => setDeleteUserConfirm(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete this user?</DialogTitle>
            <DialogDescription className="sr-only">
              Confirm deletion of this user account.
            </DialogDescription>
          </DialogHeader>

          <div className="p-4 rounded-lg bg-warning/10 border border-warning/20 mb-4">
            <p className="text-foreground">
              Are you sure you want to delete user{" "}
              <strong>{deleteUserConfirm?.username}</strong>?
            </p>
          </div>
          <p className="text-sm text-foreground-muted">
            This action cannot be undone. All user data and sessions will be
            permanently removed.
          </p>

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setDeleteUserConfirm(null)}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => deleteUserMutation.mutate(deleteUserConfirm.id)}
              disabled={deleteUserMutation.isPending}
            >
              Delete user
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
