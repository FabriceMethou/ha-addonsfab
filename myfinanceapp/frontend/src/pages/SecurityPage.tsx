// Security Page - MFA, User Management, and Audit Logs
import KPICard from "../components/KPICard";
import PageHeader from "../components/PageHeader";
import { useState } from "react";
import {
  Card,
  Tabs,
  TabsList,
  TabsTrigger,
  TabsContent,
} from "../components/shadcn";
import { ChangePasswordCard, SessionsCard } from "../components/AccountSecurity";
import { useAuth } from "../contexts/AuthContext";

import TwoFactorTab from "../components/security/TwoFactorTab";
import LoginHistoryTab from "../components/security/LoginHistoryTab";
import UsersTab from "../components/security/UsersTab";
import { useLoginHistory, useUsers } from "../components/security/shared";

export default function SecurityPage() {
  const { user } = useAuth();
  const [tabValue, setTabValue] = useState("mfa");
  const { data: usersData = [] } = useUsers();
  const { data: loginHistoryData = [] } = useLoginHistory();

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
            <TwoFactorTab />
          </TabsContent>

          {/* Login History Tab */}
          <TabsContent value="history" className="p-6">
            <LoginHistoryTab />
          </TabsContent>

          {/* User Management Tab (Admin Only) */}
          {user?.is_admin && (
            <TabsContent value="users" className="p-6">
              <UsersTab />
            </TabsContent>
          )}
        </Tabs>
      </Card>

    </div>
  );
}
