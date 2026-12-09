import { format } from "date-fns";
import { Card, Button, Spinner, Table, TableHeader, TableBody, TableHead, TableRow, TableCell } from "../shadcn";
import { UserPlus, Pencil, Trash2, KeyRound as KeyRoundIcon } from "lucide-react";

/** Moved out of the page unchanged; every prop is the page's own. */
export default function UsersTab(props: any) {
  const { usersData, handleEditUser, handleOpenResetPassword, setDeleteUserConfirm, setNewUserForm, setUserDialog, user, usersLoading } = props;
  return (
    <>
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <h2 className="text-lg font-semibold text-foreground">
            Users
          </h2>
        </div>
        <Button
          onClick={() => {
            setNewUserForm({
              username: "",
              email: "",
              password: "",
              is_admin: false,
            });
            setUserDialog(true);
          }}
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
                        onClick={() => handleEditUser(userData)}
                        aria-label={`Edit ${userData.username}`}
                        title="Edit"
                      >
                        <Pencil className="w-4 h-4" />
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          handleOpenResetPassword(userData)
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
    </>
  );
}
