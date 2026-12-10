import { format } from "date-fns";
import { Card, Button, Spinner, Table, TableHeader, TableBody, TableHead, TableRow, TableCell } from "../shadcn";
import { UserPlus, Pencil, Trash2, KeyRound as KeyRoundIcon } from "lucide-react";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { authAPI } from "../../services/api";
import { useToast } from "../../contexts/ToastContext";
import { errorText, useUsers } from "./shared";
import { useAuth } from "../../contexts/AuthContext";
import ConfirmDialog from "../ConfirmDialog";
import AddUserDialog from "./AddUserDialog";
import EditUserDialog from "./EditUserDialog";
import ResetPasswordDialog from "./ResetPasswordDialog";

/** The users, for an administrator: add, edit, reset a password, delete. */
export default function UsersTab() {
  const { user } = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();
  const { data: usersData = [], isLoading: usersLoading } = useUsers();
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<any>(null);
  const [resetPasswordTarget, setResetPasswordTarget] = useState<any>(null);
  const [deleteUserConfirm, setDeleteUserConfirm] = useState<any>(null);
  const deleteUserMutation = useMutation({
    mutationFn: (userId: number) => authAPI.deleteUser(userId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["users"] });
      setDeleteUserConfirm(null);
      toast.success("User deleted successfully!");
    },
    onError: (error: any) => {
      console.error("Failed to delete user:", error);
      toast.error(`Failed to delete user: ${errorText(error)}`);
    },
  });

  return (
    <>
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <h2 className="text-lg font-semibold text-foreground">
            Users
          </h2>
        </div>
        <Button
          onClick={() => setAdding(true)}
        >
          <UserPlus className="w-4 h-4 mr-2" />
          Add user
        </Button>
      </div>

      <p className="text-sm text-foreground-muted mb-4">
        Manage user accounts and their roles
      </p>

      {usersLoading ? (
        <div className="flex justify-center p-6">
          <Spinner />
        </div>
      ) : Array.isArray(usersData) && usersData.length > 0 ? (
        <Card className="overflow-hidden border border-border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Username</TableHead>
                <TableHead>Email</TableHead>
                <TableHead>Role</TableHead>
                <TableHead className="text-center">Status</TableHead>
                <TableHead className="text-center">Two-factor</TableHead>
                <TableHead>Last sign-in</TableHead>
                <TableHead className="text-right"><span className="sr-only">Actions</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {usersData.map((userData: any) => (
                <TableRow key={userData.id}>
                  <TableCell className="font-semibold">
                    {userData.username}
                  </TableCell>
                  <TableCell>{userData.email}</TableCell>
                  <TableCell>
                    {userData.role === "admin" ? "Administrator" : "User"}
                  </TableCell>
                  <TableCell className="text-center">
                    <span className="text-foreground-muted">{userData.is_active ? "Active" : "Inactive"}</span>
                  </TableCell>
                  <TableCell className="text-center">
                    <span className="text-foreground-muted">{userData.mfa_enabled ? "On" : "Off"}</span>
                  </TableCell>
                  <TableCell>
                    {userData.last_login
                      ? format(new Date(userData.last_login), "d MMM yyyy, HH:mm")
                      : "Never"}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-1">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setEditing(userData)}
                        aria-label={`Edit ${userData.username}`}
                        title="Edit"
                      >
                        <Pencil className="w-4 h-4" />
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          setResetPasswordTarget(userData)
                        }
                        title="Reset password"
                        aria-label={`Reset the password of ${userData.username}`}
                      >
                        <KeyRoundIcon className="w-4 h-4" />
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setDeleteUserConfirm(userData)}
                        disabled={userData.username === user?.username}
                        aria-label={`Delete ${userData.username}`}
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
        <div>
          <p className="text-sm text-foreground-muted">No users yet</p>
        </div>
      )}

      <AddUserDialog open={adding} onClose={() => setAdding(false)} />
      <EditUserDialog editing={editing} onClose={() => setEditing(null)} />
      <ResetPasswordDialog resetPasswordTarget={resetPasswordTarget} onClose={() => setResetPasswordTarget(null)} />
      <ConfirmDialog
        open={!!deleteUserConfirm}
        onClose={() => setDeleteUserConfirm(null)}
        title="Delete this user?"
        description={deleteUserConfirm &&
          `${deleteUserConfirm.username} is deleted, with their sign-ins. This cannot be undone.`}
        confirmLabel="Delete user"
        onConfirm={() => deleteUserMutation.mutate(deleteUserConfirm.id)}
        pending={deleteUserMutation.isPending}
      />
    </>
  );
}
