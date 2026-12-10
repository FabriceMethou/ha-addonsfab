import { Button, Input, Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "../shadcn";
import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { authAPI } from "../../services/api";
import { useToast } from "../../contexts/ToastContext";
import { errorText } from "./shared";

/** The window that changes a user's email and role. `editing`: the user,
 * null while closed. */
export default function EditUserDialog({ editing, onClose }: { editing: any | null; onClose: () => void }) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [editUserForm, setEditUserForm] = useState({ id: 0, email: "", is_admin: false });
  useEffect(() => {
    if (editing) setEditUserForm({ id: editing.id, email: editing.email, is_admin: editing.role === "admin" });
  }, [editing]);
  const updateUserMutation = useMutation({
    mutationFn: ({ userId, data }: any) => authAPI.updateUser(userId, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["users"] });
      onClose();
      toast.success("User updated successfully!");
    },
    onError: (error: any) => {
      console.error("Failed to update user:", error);
      toast.error(`Failed to update user: ${errorText(error)}`);
    },
  });
  const handleSubmitUserUpdate = () => {
    if (!editUserForm.email) {
      toast.error("Email is required");
      return;
    }
    updateUserMutation.mutate({
      userId: editUserForm.id,
      data: { email: editUserForm.email, is_admin: editUserForm.is_admin },
    });
  };

  return (
    <>
      <Dialog
        open={!!editing}
        onOpenChange={(o) => !o && onClose()}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit user</DialogTitle>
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
                Administrator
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
            <Button variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button
              onClick={handleSubmitUserUpdate}
              disabled={updateUserMutation.isPending}
            >
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
