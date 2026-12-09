// Security Page - MFA, User Management, and Audit Logs
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useToast } from "../contexts/ToastContext";
import {
  Card,
  Badge,
  Tabs,
  TabsList,
  TabsTrigger,
  TabsContent,
} from "../components/shadcn";
import {
  Shield,
  KeyRound,
  User,
  History,
} from "lucide-react";
import { authAPI } from "../services/api";
import { ChangePasswordCard, SessionsCard } from "../components/AccountSecurity";
import { useAuth } from "../contexts/AuthContext";

import TwoFactorTab from "../components/security/TwoFactorTab";
import LoginHistoryTab from "../components/security/LoginHistoryTab";
import UsersTab from "../components/security/UsersTab";
import MfaSetupDialog from "../components/security/MfaSetupDialog";
import AddUserDialog from "../components/security/AddUserDialog";
import EditUserDialog from "../components/security/EditUserDialog";
import ResetPasswordDialog from "../components/security/ResetPasswordDialog";
import DeleteUserDialog from "../components/security/DeleteUserDialog";
import DisableMfaDialog from "../components/security/DisableMfaDialog";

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
            <TwoFactorTab
              disableMFAMutation={disableMFAMutation}
              enableMFAMutation={enableMFAMutation}
              handleDisableMFA={handleDisableMFA}
              handleSetupMFA={handleSetupMFA}
              setupMFAMutation={setupMFAMutation}
              user={user}
            />
          </TabsContent>

          {/* Login History Tab */}
          <TabsContent value="history" className="p-6">
            <LoginHistoryTab loginHistoryData={loginHistoryData} />
          </TabsContent>

          {/* User Management Tab (Admin Only) */}
          {user?.is_admin && (
            <TabsContent value="users" className="p-6">
              <UsersTab
                usersData={usersData}
                handleEditUser={handleEditUser}
                handleOpenResetPassword={handleOpenResetPassword}
                setDeleteUserConfirm={setDeleteUserConfirm}
                setNewUserForm={setNewUserForm}
                setUserDialog={setUserDialog}
                user={user}
                usersLoading={usersLoading}
              />
            </TabsContent>
          )}
        </Tabs>
      </Card>

      {/* MFA Setup Dialog */}
      <MfaSetupDialog
        enableMFAMutation={enableMFAMutation}
        handleEnableMFA={handleEnableMFA}
        mfaQRCode={mfaQRCode}
        mfaSecret={mfaSecret}
        mfaSetupDialog={mfaSetupDialog}
        mfaVerifyToken={mfaVerifyToken}
        setMfaSetupDialog={setMfaSetupDialog}
        setMfaVerifyToken={setMfaVerifyToken}
      />

      {/* Add User Dialog */}
      <AddUserDialog
        createUserMutation={createUserMutation}
        handleCreateUser={handleCreateUser}
        newUserForm={newUserForm}
        setNewUserForm={setNewUserForm}
        setUserDialog={setUserDialog}
        userDialog={userDialog}
      />

      {/* Edit User Dialog */}
      <EditUserDialog
        editUserDialog={editUserDialog}
        editUserForm={editUserForm}
        handleSubmitUserUpdate={handleSubmitUserUpdate}
        setEditUserDialog={setEditUserDialog}
        setEditUserForm={setEditUserForm}
        updateUserMutation={updateUserMutation}
      />

      {/* Reset Password Dialog (Admin) */}
      <ResetPasswordDialog
        handleSubmitResetPassword={handleSubmitResetPassword}
        resetPasswordForm={resetPasswordForm}
        resetPasswordTarget={resetPasswordTarget}
        resetUserPasswordMutation={resetUserPasswordMutation}
        setResetPasswordForm={setResetPasswordForm}
        setResetPasswordTarget={setResetPasswordTarget}
      />

      {/* Delete User Confirmation Dialog */}
      <DeleteUserDialog
        deleteUserConfirm={deleteUserConfirm}
        deleteUserMutation={deleteUserMutation}
        setDeleteUserConfirm={setDeleteUserConfirm}
      />

      {/* Disable MFA Confirmation Dialog */}
      <DisableMfaDialog
        confirmDisableMFA={confirmDisableMFA}
        disableMFAMutation={disableMFAMutation}
        disableMfaConfirm={disableMfaConfirm}
        setDisableMfaConfirm={setDisableMfaConfirm}
      />
    </div>
  );
}
