// Notifications Settings Page
import PageHeader from "../components/PageHeader";
import SignalSettings from '../components/SignalSettings';
import MonthCloseSettings from '../components/MonthCloseSettings';
import CollectedNotifications from '../components/CollectedNotifications';
import { AlertHistory, EmailHelp, EmailSettings } from '../components/notifications/EmailAlerts';

export default function NotificationsPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Notifications"
        description="Where alerts are sent: Signal, and email for the daily spending limit"
      />

      <SignalSettings />

      <MonthCloseSettings />

      <CollectedNotifications />

      <EmailSettings />

      <AlertHistory />

      <EmailHelp />
    </div>
  );
}
