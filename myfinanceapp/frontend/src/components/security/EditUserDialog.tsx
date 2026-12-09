import { Button, Input, Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "../shadcn";
import { } from "lucide-react";

/** Moved out of the page unchanged; every prop is the page's own. */
export default function EditUserDialog(props: any) {
  const { editUserDialog, editUserForm, handleSubmitUserUpdate, setEditUserDialog, setEditUserForm, updateUserMutation } = props;
  return (
    <>
      <Dialog
        open={editUserDialog}
        onOpenChange={() => setEditUserDialog(false)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit User</DialogTitle>
            <DialogDescription>
              Update the user's email and permissions.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div>
              <label
                htmlFor="edit-user-email"
                className="text-sm font-medium text-foreground mb-2 block"
              >
                Email
              </label>
              <Input
                id="edit-user-email"
                type="email"
                value={editUserForm.email}
                onChange={(e) =>
                  setEditUserForm({ ...editUserForm, email: e.target.value })
                }
                placeholder="user@example.com"
              />
            </div>
            <div className="flex items-center gap-2">
              <input
                type="checkbox"
                id="edit_is_admin"
                checked={editUserForm.is_admin}
                onChange={(e) =>
                  setEditUserForm({
                    ...editUserForm,
                    is_admin: e.target.checked,
                  })
                }
                className="w-4 h-4"
              />
              <label
                htmlFor="edit_is_admin"
                className="text-sm font-medium text-foreground cursor-pointer"
              >
                Administrator Role
              </label>
            </div>
            <div className="p-4 rounded-lg bg-primary/10 border border-primary/20">
              <p className="text-xs text-foreground">
                <strong>Note:</strong> You cannot edit the username. To change
                passwords, users must use the "Change Password" section.
              </p>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setEditUserDialog(false)}>
              Cancel
            </Button>
            <Button
              onClick={handleSubmitUserUpdate}
              disabled={updateUserMutation.isPending}
            >
              Update User
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
