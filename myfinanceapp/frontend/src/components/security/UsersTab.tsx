import { Card, Button, Badge, Spinner, Table, TableHeader, TableBody, TableHead, TableRow, TableCell } from "../shadcn";
import { Shield, User, UserPlus, Pencil, Trash2, KeyRound as KeyRoundIcon } from "lucide-react";

/** Moved out of the page unchanged; every prop is the page's own. */
export default function UsersTab(props: any) {
  const { usersData, handleEditUser, handleOpenResetPassword, setDeleteUserConfirm, setNewUserForm, setUserDialog, user, usersLoading } = props;
  return (
    <>
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <User className="w-5 h-5 text-primary" />
          <h2 className="text-lg font-semibold text-foreground">
            User Management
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
          Add User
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
                <TableHead className="text-center">MFA</TableHead>
                <TableHead>Last Login</TableHead>
                <TableHead className="text-right">Actions</TableHead>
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
                    <div className="flex items-center gap-1">
                      {userData.role === "admin" && (
                        <Shield className="w-3 h-3 text-primary" />
                      )}
                      <span
                        className={
                          userData.role === "admin"
                            ? "text-primary font-semibold"
                            : ""
                        }
                      >
                        {userData.role === "admin"
                          ? "Administrator"
                          : "User"}
                      </span>
                    </div>
                  </TableCell>
                  <TableCell className="text-center">
                    <Badge
                      variant={
                        userData.is_active ? "success" : "outline"
                      }
                      size="sm"
                    >
                      {userData.is_active ? "Active" : "Inactive"}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-center">
                    <Badge
                      variant={
                        userData.mfa_enabled ? "success" : "outline"
                      }
                      size="sm"
                    >
                      {userData.mfa_enabled ? "Enabled" : "Disabled"}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    {userData.last_login
                      ? new Date(userData.last_login).toLocaleString()
                      : "Never"}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-1">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => handleEditUser(userData)}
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
                      >
                        <KeyRoundIcon className="w-4 h-4" />
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setDeleteUserConfirm(userData)}
                        disabled={userData.username === user?.username}
                        className="text-error hover:text-error hover:bg-error/10"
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
        <div className="p-4 rounded-lg bg-primary/10 border border-primary/20">
          <p className="text-foreground-muted">No users found</p>
        </div>
      )}
    </>
  );
}
