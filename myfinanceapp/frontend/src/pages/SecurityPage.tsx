// Security Page - MFA, User Management, and Audit Logs
import KPICard from "../components/KPICard";
import PageHeader from "../components/PageHeader";
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useToast } from "../contexts/ToastContext";
import {
  Card,
  Tabs,
  TabsList,
  TabsTrigger,
  TabsContent,
} from "../components/shadcn";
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
import ConfirmDialog from "../components/ConfirmDialog";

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
      <PageHeader title="Security" />

      {/* Your own sign-in: password, sessions, phones */}
      <ChangePasswordCard />
      <SessionsCard />

      {/* Everyone's sign-ins, for the administrator */}
      {user?.is_admin && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <KPICard title="Users" value={String(totalUsers)} />
          <KPICard title="With two-factor on" value={`${mfaEnabledUsers} of ${totalUsers}`} />
          <KPICard title="Sign-ins, last 24 hours" value={String(recentLogins)} />
          <KPICard
            title="Failed sign-ins"
            value={String(failedLogins)}
            valueClassName={failedLogins > 0 ? "text-error" : "text-foreground"}
          />
        </div>
      )}

      <Card>
        <Tabs
          value={tabValue}
          onValueChange={(value) => setTabValue(value as string)}
        >
          <div className="border-b border-border p-2">
            <TabsList className="flex-nowrap overflow-x-auto [&>*]:shrink-0 [&>*]:whitespace-nowrap">
              <TabsTrigger value="mfa">Two-factor</TabsTrigger>
              <TabsTrigger value="history">Login history</TabsTrigger>
              {user?.is_admin && <TabsTrigger value="users">Users</TabsTrigger>}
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

      {/* Disable MFA Confirmation Dialog */}
      <ConfirmDialog
        open={disableMfaConfirm}
        onClose={() => setDisableMfaConfirm(false)}
        title="Turn off two-factor sign-in?"
        description="Signing in then needs only your password, which makes your account less safe."
        confirmLabel="Turn off"
        onConfirm={confirmDisableMFA}
        pending={disableMFAMutation.isPending}
      />
    </div>
  );
}
