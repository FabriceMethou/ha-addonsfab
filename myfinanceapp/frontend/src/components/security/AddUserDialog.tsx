import { Button, Input, Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "../shadcn";
import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { authAPI } from "../../services/api";
import { useToast } from "../../contexts/ToastContext";
import { errorText } from "./shared";

const emptyUser = { username: "", email: "", password: "", is_admin: false };

/** The window that adds a user. */
export default function AddUserDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [newUserForm, setNewUserForm] = useState(emptyUser);
  useEffect(() => {
    if (open) setNewUserForm(emptyUser);
  }, [open]);
  const createUserMutation = useMutation({
    mutationFn: (data: any) => authAPI.registerUser(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["users"] });
      onClose();
      toast.success("User created successfully!");
    },
    onError: (error: any) => {
      console.error("Failed to create user:", error);
      toast.error(`Failed to create user: ${errorText(error)}`);
    },
  });
  const handleCreateUser = () => {
    if (!newUserForm.username || !newUserForm.password) {
      toast.error("Username and password are required");
      return;
    }
    if (newUserForm.password.length < 6) {
      toast.error("Password must be at least 6 characters");
      return;
    }
    createUserMutation.mutate({
      username: newUserForm.username,
      password: newUserForm.password,
      is_admin: newUserForm.is_admin,
      ...(newUserForm.email && { email: newUserForm.email }),
    });
  };

  return (
    <>
      <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add a user</DialogTitle>
            <DialogDescription>
              Create a new user account with specified permissions.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div>
              <label
                htmlFor="new-username"
                className="text-sm font-medium text-foreground mb-2 block"
              >
                Username
              </label>
              <Input
                id="new-username"
                value={newUserForm.username}
                onChange={(e) =>
                  setNewUserForm({ ...newUserForm, username: e.target.value })
                }
                placeholder="Enter username"
              />
            </div>
            <div>
              <label
                htmlFor="new-user-email"
                className="text-sm font-medium text-foreground mb-2 block"
              >
                Email
              </label>
              <Input
                id="new-user-email"
                type="email"
                value={newUserForm.email}
                onChange={(e) =>
                  setNewUserForm({ ...newUserForm, email: e.target.value })
                }
                placeholder="user@example.com (optional)"
              />
              <p className="text-xs text-foreground-muted mt-1">
                Optional - defaults to username@local.app
              </p>
            </div>
            <div>
              <label
                htmlFor="new-user-password"
                className="text-sm font-medium text-foreground mb-2 block"
              >
                Password
              </label>
              <Input
                id="new-user-password"
                type="password"
                value={newUserForm.password}
                onChange={(e) =>
                  setNewUserForm({ ...newUserForm, password: e.target.value })
                }
                placeholder="Enter password (min 6 characters)"
              />
              <p className="text-xs text-foreground-muted mt-1">
                Minimum 6 characters
              </p>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="checkbox"
                id="is_admin"
                checked={newUserForm.is_admin}
                onChange={(e) =>
                  setNewUserForm({ ...newUserForm, is_admin: e.target.checked })
                }
                className="w-4 h-4"
              />
              <label
                htmlFor="is_admin"
                className="text-sm font-medium text-foreground cursor-pointer"
              >
                Administrator
              </label>
            </div>
            <div className="p-4 rounded-lg bg-primary/10 border border-primary/20">
              <p className="text-xs text-foreground">
                <strong>Note:</strong> Administrators can manage users,
                currencies, and all application settings. Regular users can only
                manage their own data and change their password.
              </p>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button
              onClick={handleCreateUser}
              disabled={createUserMutation.isPending}
            >
              Add user
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
