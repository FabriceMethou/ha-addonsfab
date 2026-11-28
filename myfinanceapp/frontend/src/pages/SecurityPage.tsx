// Security Page - MFA, User Management, and Audit Logs
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useToast } from "../contexts/ToastContext";
import {
  Card,
  Button,
  Input,
  Badge,
  Spinner,
  Tabs,
  TabsList,
  TabsTrigger,
  TabsContent,
  Table,
  TableHeader,
  TableBody,
  TableHead,
  TableRow,
  TableCell,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "../components/shadcn";
import {
  Shield,
  KeyRound,
  QrCode,
  User,
  History,
  UserPlus,
  Pencil,
  Trash2,
  KeyRound as KeyRoundIcon,
} from "lucide-react";
import { authAPI } from "../services/api";
import { ChangePasswordCard, SessionsCard } from "../components/AccountSecurity";
import { useAuth } from "../contexts/AuthContext";
import { format } from "date-fns";

export default function SecurityPage() {
  const { user } = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [tabValue, setTabValue] = useState("mfa");

  // MFA State
  const [mfaSetupDialog, setMfaSetupDialog] = useState(false);
  const [mfaSecret, setMfaSecret] = useState("");
  const [mfaQRCode, setMfaQRCode] = useState("");
  const [mfaVerifyToken, setMfaVerifyToken] = useState("");
  const [disableMfaConfirm, setDisableMfaConfirm] = useState(false);

  // User Management State
  const [userDialog, setUserDialog] = useState(false);
  const [editUserDialog, setEditUserDialog] = useState(false);
  const [newUserForm, setNewUserForm] = useState({
    username: "",
    email: "",
    password: "",
    is_admin: false,
  });
  const [editUserForm, setEditUserForm] = useState({
    id: 0,
    email: "",
    is_admin: false,
  });
  const [deleteUserConfirm, setDeleteUserConfirm] = useState<any>(null);
  const [resetPasswordTarget, setResetPasswordTarget] = useState<any>(null);
  const [resetPasswordForm, setResetPasswordForm] = useState({
    newPassword: "",
    confirmPassword: "",
    requireChangeOnLogin: true,
  });

  // Fetch users (admin only)
  const { data: usersData = [], isLoading: usersLoading } = useQuery({
    queryKey: ["users"],
    queryFn: async () => {
      if (!user?.is_admin) return [];
      const response = await authAPI.listUsers();
      return response.data.users || [];
    },
    enabled: !!user?.is_admin,
  });

  // Fetch login history
  const { data: loginHistoryData = [] } = useQuery({
    queryKey: ["login-history"],
    queryFn: async () => {
      const response = await authAPI.getLoginHistory();
      return response.data.history || [];
    },
    initialData: [],
  });

  // MFA Setup Mutation
  const setupMFAMutation = useMutation({
    mutationFn: () => authAPI.setupMFA(),
    onSuccess: (response) => {
      setMfaSecret(response.data.secret);
      setMfaQRCode(response.data.qr_code);
      setMfaSetupDialog(true);
    },
    onError: (error: any) => {
      console.error("Failed to setup MFA:", error);
      const errorMessage =
        error.response?.data?.detail || error.message || "Unknown error";
      toast.error(`Failed to setup MFA: ${errorMessage}`);
    },
  });

  // MFA Enable Mutation
  const enableMFAMutation = useMutation({
    mutationFn: (token: string) => authAPI.enableMFA(token),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["current-user"] });
      setMfaSetupDialog(false);
      setMfaVerifyToken("");
      toast.success("MFA enabled successfully!");
    },
    onError: (error: any) => {
      console.error("Failed to enable MFA:", error);
      const errorMessage =
        error.response?.data?.detail ||
        error.message ||
        "Invalid verification code";
      toast.error(`Failed to enable MFA: ${errorMessage}`);
    },
  });

  // MFA Disable Mutation
  const disableMFAMutation = useMutation({
    mutationFn: () => authAPI.disableMFA(),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["current-user"] });
      toast.success("MFA disabled successfully");
    },
    onError: (error: any) => {
      console.error("Failed to disable MFA:", error);
      const errorMessage =
        error.response?.data?.detail || error.message || "Unknown error";
      toast.error(`Failed to disable MFA: ${errorMessage}`);
    },
  });

  // User mutations
  const createUserMutation = useMutation({
    mutationFn: (data: any) => authAPI.registerUser(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["users"] });
      setUserDialog(false);
      setNewUserForm({
        username: "",
        email: "",
        password: "",
        is_admin: false,
      });
      toast.success("User created successfully!");
    },
    onError: (error: any) => {
      console.error("Failed to create user:", error);
      const errorMessage =
        error.response?.data?.detail || error.message || "Unknown error";
      toast.error(`Failed to create user: ${errorMessage}`);
    },
  });

  const updateUserMutation = useMutation({
    mutationFn: ({ userId, data }: any) => authAPI.updateUser(userId, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["users"] });
      setEditUserDialog(false);
      toast.success("User updated successfully!");
    },
    onError: (error: any) => {
      console.error("Failed to update user:", error);
      const errorMessage =
        error.response?.data?.detail || error.message || "Unknown error";
      toast.error(`Failed to update user: ${errorMessage}`);
    },
  });

  const resetUserPasswordMutation = useMutation({
    mutationFn: ({
      userId,
      newPassword,
      requireChangeOnLogin,
    }: {
      userId: number;
      newPassword: string;
      requireChangeOnLogin: boolean;
    }) => authAPI.resetUserPassword(userId, newPassword, requireChangeOnLogin),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["users"] });
      setResetPasswordTarget(null);
      setResetPasswordForm({
        newPassword: "",
        confirmPassword: "",
        requireChangeOnLogin: true,
      });
      toast.success("Password reset successfully!");
    },
    onError: (error: any) => {
      console.error("Failed to reset password:", error);
      const errorMessage =
        error.response?.data?.detail || error.message || "Unknown error";
      toast.error(`Failed to reset password: ${errorMessage}`);
    },
  });

  const deleteUserMutation = useMutation({
    mutationFn: (userId: number) => authAPI.deleteUser(userId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["users"] });
      setDeleteUserConfirm(null);
      toast.success("User deleted successfully!");
    },
    onError: (error: any) => {
      console.error("Failed to delete user:", error);
      const errorMessage =
        error.response?.data?.detail || error.message || "Unknown error";
      toast.error(`Failed to delete user: ${errorMessage}`);
    },
  });

  const handleSetupMFA = () => {
    setupMFAMutation.mutate();
  };

  const handleEnableMFA = () => {
    if (mfaVerifyToken.length === 6) {
      enableMFAMutation.mutate(mfaVerifyToken);
    }
  };

  const handleDisableMFA = () => {
    setDisableMfaConfirm(true);
  };

  const confirmDisableMFA = () => {
    disableMFAMutation.mutate();
    setDisableMfaConfirm(false);
  };

  const handleCreateUser = () => {
    if (!newUserForm.username || !newUserForm.password) {
      toast.error("Username and password are required");
      return;
    }
    if (newUserForm.password.length < 6) {
      toast.error("Password must be at least 6 characters");
      return;
    }
    const userData = {
      username: newUserForm.username,
      password: newUserForm.password,
      is_admin: newUserForm.is_admin,
      ...(newUserForm.email && { email: newUserForm.email }),
    };
    createUserMutation.mutate(userData);
  };

  const handleEditUser = (userData: any) => {
    setEditUserForm({
      id: userData.id,
      email: userData.email,
      is_admin: userData.role === "admin",
    });
    setEditUserDialog(true);
  };

  const handleSubmitUserUpdate = () => {
    if (!editUserForm.email) {
      toast.error("Email is required");
      return;
    }
    updateUserMutation.mutate({
      userId: editUserForm.id,
      data: {
        email: editUserForm.email,
        is_admin: editUserForm.is_admin,
      },
    });
  };

  const handleOpenResetPassword = (userData: any) => {
    setResetPasswordForm({
      newPassword: "",
      confirmPassword: "",
      requireChangeOnLogin: true,
    });
    setResetPasswordTarget(userData);
  };

  const handleSubmitResetPassword = () => {
    if (!resetPasswordTarget) return;
    if (resetPasswordForm.newPassword.length < 8) {
      toast.error("Password must be at least 8 characters");
      return;
    }
    if (resetPasswordForm.newPassword !== resetPasswordForm.confirmPassword) {
      toast.error("Passwords do not match");
      return;
    }
    resetUserPasswordMutation.mutate({
      userId: resetPasswordTarget.id,
      newPassword: resetPasswordForm.newPassword,
      requireChangeOnLogin: resetPasswordForm.requireChangeOnLogin,
    });
  };

  // Calculate KPI metrics
  const totalUsers = usersData?.length || 0;
  const mfaEnabledUsers =
    usersData?.filter((u: any) => u.mfa_enabled).length || 0;
  const recentLogins =
    loginHistoryData?.filter((log: any) => {
      const logDate = new Date(log.timestamp);
      const yesterday = new Date();
      yesterday.setDate(yesterday.getDate() - 1);
      return logDate >= yesterday;
    }).length || 0;
  const failedLogins =
    loginHistoryData?.filter((log: any) => !log.success).length || 0;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex justify-between items-start">
        <div>
          <h1 className="text-3xl font-bold text-foreground mb-2">
            Security & Access Control
          </h1>
          <p className="text-foreground-muted">
            Manage authentication, user access, and security settings
          </p>
        </div>
        <Badge
          variant={user?.is_admin ? "default" : "outline"}
          className="flex items-center gap-1"
        >
          <Shield className="w-3 h-3" />
          {user?.is_admin ? "Administrator" : "User"}
        </Badge>
      </div>

      {/* Your own sign-in: password, sessions, phones */}
      <ChangePasswordCard />
      <SessionsCard />

      {/* KPI Summary Cards */}
      {user?.is_admin && (
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
          {/* Total Users */}
          <Card className="relative overflow-hidden p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
            <div className="absolute top-0 right-0 w-32 h-32 bg-blue-500 opacity-5 blur-3xl rounded-full" />
            <div className="relative">
              <div className="flex items-start justify-between mb-4">
                <div className="p-3 rounded-lg bg-blue-500 bg-opacity-10">
                  <User className="h-6 w-6 text-blue-500" />
                </div>
              </div>
              <div>
                <p className="text-sm text-foreground-muted mb-1">
                  Total Users
                </p>
                <p className="text-2xl font-bold text-foreground">
                  {totalUsers}
                </p>
              </div>
            </div>
          </Card>

          {/* MFA Enabled */}
          <Card className="relative overflow-hidden p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
            <div className="absolute top-0 right-0 w-32 h-32 bg-emerald-500 opacity-5 blur-3xl rounded-full" />
            <div className="relative">
              <div className="flex items-start justify-between mb-4">
                <div className="p-3 rounded-lg bg-emerald-500 bg-opacity-10">
                  <Shield className="h-6 w-6 text-emerald-500" />
                </div>
              </div>
              <div>
                <p className="text-sm text-foreground-muted mb-1">
                  MFA Enabled
                </p>
                <p className="text-2xl font-bold text-foreground">
                  {mfaEnabledUsers}/{totalUsers}
                </p>
              </div>
            </div>
          </Card>

          {/* Recent Logins */}
          <Card className="relative overflow-hidden p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
            <div className="absolute top-0 right-0 w-32 h-32 bg-violet-500 opacity-5 blur-3xl rounded-full" />
            <div className="relative">
              <div className="flex items-start justify-between mb-4">
                <div className="p-3 rounded-lg bg-violet-500 bg-opacity-10">
                  <History className="h-6 w-6 text-violet-500" />
                </div>
              </div>
              <div>
                <p className="text-sm text-foreground-muted mb-1">
                  Last 24h Logins
                </p>
                <p className="text-2xl font-bold text-foreground">
                  {recentLogins}
                </p>
              </div>
            </div>
          </Card>

          {/* Failed Logins */}
          <Card className="relative overflow-hidden p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
            <div className="absolute top-0 right-0 w-32 h-32 bg-rose-500 opacity-5 blur-3xl rounded-full" />
            <div className="relative">
              <div className="flex items-start justify-between mb-4">
                <div className="p-3 rounded-lg bg-rose-500 bg-opacity-10">
                  <KeyRound className="h-6 w-6 text-rose-500" />
                </div>
              </div>
              <div>
                <p className="text-sm text-foreground-muted mb-1">
                  Failed Logins
                </p>
                <p className="text-2xl font-bold text-foreground">
                  {failedLogins}
                </p>
              </div>
            </div>
          </Card>
        </div>
      )}

      <Card>
        <Tabs
          value={tabValue}
          onValueChange={(value) => setTabValue(value as string)}
        >
          <div className="border-b border-border p-2">
            <TabsList>
              <TabsTrigger value="mfa" className="flex items-center gap-2">
                <KeyRound className="w-4 h-4" />
                Two-Factor Auth
              </TabsTrigger>
              <TabsTrigger value="history" className="flex items-center gap-2">
                <History className="w-4 h-4" />
                Login History
              </TabsTrigger>
              {user?.is_admin && (
                <TabsTrigger value="users" className="flex items-center gap-2">
                  <User className="w-4 h-4" />
                  User Management
                </TabsTrigger>
              )}
            </TabsList>
          </div>

          {/* Two-Factor Authentication Tab */}
          <TabsContent value="mfa" className="p-6">
            <div className="flex items-center gap-2 mb-4">
              <KeyRound className="w-5 h-5 text-primary" />
              <h2 className="text-lg font-semibold text-foreground">
                Two-Factor Authentication (2FA)
              </h2>
            </div>

            {setupMFAMutation.isSuccess && (
              <div className="mb-4 p-4 rounded-lg bg-success/10 border border-success/20">
                <p className="text-success">
                  MFA setup successful! Scan the QR code with your authenticator
                  app.
                </p>
              </div>
            )}

            {enableMFAMutation.isSuccess && (
              <div className="mb-4 p-4 rounded-lg bg-success/10 border border-success/20">
                <p className="text-success">
                  Two-Factor Authentication is now enabled for your account!
                </p>
              </div>
            )}

            {disableMFAMutation.isSuccess && (
              <div className="mb-4 p-4 rounded-lg bg-warning/10 border border-warning/20">
                <p className="text-warning">
                  Two-Factor Authentication has been disabled.
                </p>
              </div>
            )}

            <p className="text-sm text-foreground-muted mb-6">
              Two-factor authentication adds an extra layer of security to your
              account by requiring a verification code from your mobile device
              in addition to your password.
            </p>

            <Card className="p-4 border border-border">
              <div className="flex justify-between items-center">
                <div>
                  <p className="font-semibold text-foreground">
                    Status: {user?.mfa_enabled ? "Enabled" : "Disabled"}
                  </p>
                  <p className="text-sm text-foreground-muted">
                    {user?.mfa_enabled
                      ? "Your account is protected with 2FA"
                      : "Enable 2FA to secure your account"}
                  </p>
                </div>
                <div>
                  {!user?.mfa_enabled ? (
                    <Button
                      onClick={handleSetupMFA}
                      disabled={setupMFAMutation.isPending}
                    >
                      <QrCode className="w-4 h-4 mr-2" />
                      Setup 2FA
                    </Button>
                  ) : (
                    <Button
                      variant="outline"
                      onClick={handleDisableMFA}
                      disabled={disableMFAMutation.isPending}
                      className="text-error border-error hover:bg-error/10"
                    >
                      Disable 2FA
                    </Button>
                  )}
                </div>
              </div>
            </Card>

            <div className="mt-4 p-4 rounded-lg bg-primary/10 border border-primary/20">
              <p className="text-sm text-foreground">
                <strong>Recommended Apps:</strong>
              </p>
              <ul className="text-sm text-foreground-muted mt-2 space-y-1">
                <li>- Google Authenticator (iOS, Android)</li>
                <li>- Microsoft Authenticator (iOS, Android)</li>
                <li>- Authy (iOS, Android, Desktop)</li>
              </ul>
            </div>
          </TabsContent>

          {/* Login History Tab */}
          <TabsContent value="history" className="p-6">
            <div className="flex items-center gap-2 mb-4">
              <History className="w-5 h-5 text-primary" />
              <h2 className="text-lg font-semibold text-foreground">
                Login History
              </h2>
            </div>

            <p className="text-sm text-foreground-muted mb-4">
              View recent login attempts and activity for your account
            </p>

            {Array.isArray(loginHistoryData) && loginHistoryData.length > 0 ? (
              <Card className="overflow-hidden border border-border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Date & Time</TableHead>
                      <TableHead>Username</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>IP Address</TableHead>
                      <TableHead>Details</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {loginHistoryData.map((log: any, index: number) => (
                      <TableRow key={index}>
                        <TableCell>
                          {format(
                            new Date(log.timestamp),
                            "MMM dd, yyyy HH:mm:ss",
                          )}
                        </TableCell>
                        <TableCell>{log.username}</TableCell>
                        <TableCell>
                          <Badge
                            variant={log.success ? "success" : "error"}
                            size="sm"
                          >
                            {log.success ? "Success" : "Failed"}
                          </Badge>
                        </TableCell>
                        <TableCell>{log.ip_address || "N/A"}</TableCell>
                        <TableCell>
                          <span className="text-xs text-foreground-muted">
                            {log.failure_reason || log.user_agent || "-"}
                          </span>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </Card>
            ) : (
              <div className="p-4 rounded-lg bg-primary/10 border border-primary/20">
                <p className="text-foreground-muted">
                  No login history available
                </p>
              </div>
            )}
          </TabsContent>

          {/* User Management Tab (Admin Only) */}
          {user?.is_admin && (
            <TabsContent value="users" className="p-6">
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
            </TabsContent>
          )}
        </Tabs>
      </Card>

      {/* MFA Setup Dialog */}
      <Dialog
        open={mfaSetupDialog}
        onOpenChange={() => setMfaSetupDialog(false)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Setup Two-Factor Authentication</DialogTitle>
            <DialogDescription>
              Add an extra layer of security to your account using an
              authenticator app.
            </DialogDescription>
          </DialogHeader>

          <div className="p-4 rounded-lg bg-primary/10 border border-primary/20 mb-4">
            <p className="text-foreground">
              Scan this QR code with your authenticator app
            </p>
          </div>

          {mfaQRCode && (
            <div className="flex flex-col items-center gap-4">
              <img
                src={mfaQRCode}
                alt="MFA QR Code"
                className="max-w-[250px]"
              />

              <div className="w-full flex items-center gap-4">
                <div className="flex-1 h-px bg-border" />
                <span className="text-sm text-foreground-muted">OR</span>
                <div className="flex-1 h-px bg-border" />
              </div>

              <div className="w-full">
                <label className="text-xs text-foreground-muted">
                  Manual Entry Code:
                </label>
                <div className="mt-1 p-2 rounded-lg bg-surface border border-border text-center font-mono text-sm">
                  {mfaSecret}
                </div>
              </div>

              <div className="w-full">
                <label className="text-sm font-medium text-foreground mb-2 block">
                  Verification Code
                </label>
                <Input
                  value={mfaVerifyToken}
                  onChange={(e) =>
                    setMfaVerifyToken(
                      e.target.value.replace(/\D/g, "").slice(0, 6),
                    )
                  }
                  placeholder="Enter 6-digit code"
                  maxLength={6}
                />
                <p className="text-xs text-foreground-muted mt-1">
                  Enter the 6-digit code from your authenticator app
                </p>
              </div>
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => setMfaSetupDialog(false)}>
              Cancel
            </Button>
            <Button
              onClick={handleEnableMFA}
              disabled={
                mfaVerifyToken.length !== 6 || enableMFAMutation.isPending
              }
            >
              {enableMFAMutation.isPending ? "Verifying..." : "Enable 2FA"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Add User Dialog */}
      <Dialog open={userDialog} onOpenChange={() => setUserDialog(false)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add New User</DialogTitle>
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
                Administrator Role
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
            <Button variant="outline" onClick={() => setUserDialog(false)}>
              Cancel
            </Button>
            <Button
              onClick={handleCreateUser}
              disabled={createUserMutation.isPending}
            >
              Create User
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit User Dialog */}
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

      {/* Reset Password Dialog (Admin) */}
      <Dialog
        open={!!resetPasswordTarget}
        onOpenChange={(open) => {
          if (!open) setResetPasswordTarget(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reset User Password</DialogTitle>
            <DialogDescription>
              Set a new password for{" "}
              <strong>{resetPasswordTarget?.username}</strong>. The user will be
              able to sign in with this password immediately.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div>
              <label
                htmlFor="reset-password-new"
                className="text-sm font-medium text-foreground mb-2 block"
              >
                New Password
              </label>
              <Input
                id="reset-password-new"
                type="password"
                value={resetPasswordForm.newPassword}
                onChange={(e) =>
                  setResetPasswordForm({
                    ...resetPasswordForm,
                    newPassword: e.target.value,
                  })
                }
                placeholder="Enter new password"
                autoComplete="new-password"
              />
              <p className="text-xs text-foreground-muted mt-1">
                Minimum 8 characters, must include uppercase, lowercase and a
                digit.
              </p>
            </div>
            <div>
              <label
                htmlFor="reset-password-confirm"
                className="text-sm font-medium text-foreground mb-2 block"
              >
                Confirm Password
              </label>
              <Input
                id="reset-password-confirm"
                type="password"
                value={resetPasswordForm.confirmPassword}
                onChange={(e) =>
                  setResetPasswordForm({
                    ...resetPasswordForm,
                    confirmPassword: e.target.value,
                  })
                }
                placeholder="Re-enter new password"
                autoComplete="new-password"
              />
            </div>
            <div className="flex items-center gap-2">
              <input
                type="checkbox"
                id="require-change-on-login"
                checked={resetPasswordForm.requireChangeOnLogin}
                onChange={(e) =>
                  setResetPasswordForm({
                    ...resetPasswordForm,
                    requireChangeOnLogin: e.target.checked,
                  })
                }
                className="w-4 h-4"
              />
              <label
                htmlFor="require-change-on-login"
                className="text-sm font-medium text-foreground cursor-pointer"
              >
                Require user to change password on next login
              </label>
            </div>
            <div className="p-4 rounded-lg bg-warning/10 border border-warning/20">
              <p className="text-xs text-foreground">
                <strong>Note:</strong> This will also clear any account lockout
                and failed-attempt counters so the user can sign in right away.
              </p>
            </div>
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setResetPasswordTarget(null)}
            >
              Cancel
            </Button>
            <Button
              onClick={handleSubmitResetPassword}
              disabled={resetUserPasswordMutation.isPending}
            >
              {resetUserPasswordMutation.isPending
                ? "Resetting..."
                : "Reset Password"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete User Confirmation Dialog */}
      <Dialog
        open={!!deleteUserConfirm}
        onOpenChange={() => setDeleteUserConfirm(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete User</DialogTitle>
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
              Delete User
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Disable MFA Confirmation Dialog */}
      <Dialog
        open={disableMfaConfirm}
        onOpenChange={() => setDisableMfaConfirm(false)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Disable Two-Factor Authentication</DialogTitle>
            <DialogDescription className="sr-only">
              Confirm that you want to disable two-factor authentication.
            </DialogDescription>
          </DialogHeader>

          <div className="py-4">
            <p className="text-foreground-muted">
              Are you sure you want to disable Two-Factor Authentication? This
              will make your account less secure.
            </p>
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setDisableMfaConfirm(false)}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={confirmDisableMFA}
              disabled={disableMFAMutation.isPending}
            >
              {disableMFAMutation.isPending ? "Disabling..." : "Disable 2FA"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
