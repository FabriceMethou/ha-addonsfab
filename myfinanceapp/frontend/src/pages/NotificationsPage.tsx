// Notifications Settings Page
import PageHeader from "../components/PageHeader";
import { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Card,
  Button,
  Input,
  Switch,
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
  CardSkeleton,
  StatSkeleton,
  TableSkeleton,
} from '../components/shadcn';
import {
  Eye,
  EyeOff,
} from 'lucide-react';
import { alertsAPI } from '../services/api';
import SignalSettings from '../components/SignalSettings';
import MonthCloseSettings from '../components/MonthCloseSettings';
import CollectedNotifications from '../components/CollectedNotifications';
import { useToast } from '../contexts/ToastContext';
import { format } from 'date-fns';

export default function NotificationsPage() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [testEmail, setTestEmail] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [disableEmailConfirm, setDisableEmailConfirm] = useState(false);

  // Fetch alert configuration
  const { data: config, isLoading } = useQuery({
    queryKey: ['alert-config'],
    queryFn: async () => {
      const response = await alertsAPI.getConfig();
      return response.data;
    },
  });

  // Fetch alert history
  const { data: historyData } = useQuery({
    queryKey: ['alert-history'],
    queryFn: async () => {
      const response = await alertsAPI.getHistory(50);
      return response.data.history;
    },
  });

  // Email settings form state
  const [emailForm, setEmailForm] = useState({
    smtp_server: '',
    smtp_port: 587,
    username: '',
    password: '',
    from_email: '',
    to_email: '',
  });

  // Threshold form state
  const [thresholdForm, setThresholdForm] = useState({
    daily_spending: 0,
    budget_percentage: 90,
    anomaly_detection: true,
  });

  // Initialize forms when config loads
  useEffect(() => {
    if (config) {
      setEmailForm({
        smtp_server: config.email?.smtp_server || '',
        smtp_port: config.email?.smtp_port || 587,
        username: config.email?.username || '',
        password: '', // Don't populate password
        from_email: config.email?.from_email || '',
        to_email: config.email?.to_email || '',
      });
      setThresholdForm({
        daily_spending: config.thresholds?.daily_spending || 0,
        budget_percentage: config.thresholds?.budget_percentage || 90,
        anomaly_detection: config.thresholds?.anomaly_detection ?? true,
      });
      setTestEmail(config.email?.to_email || '');
    }
  }, [config]);

  // Update email settings mutation
  const updateEmailMutation = useMutation({
    mutationFn: (data: any) => alertsAPI.updateEmailSettings(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['alert-config'] });
      toast.success('Email settings saved successfully!');
    },
    onError: (error: any) => {
      console.error('Failed to save email settings:', error);
      const errorMessage = error.response?.data?.detail || error.message || 'Unknown error';
      toast.error(`Failed to save email settings: ${errorMessage}`);
    },
  });

  // Update thresholds mutation
  const updateThresholdsMutation = useMutation({
    mutationFn: (data: any) => alertsAPI.updateThresholds(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['alert-config'] });
      toast.success('Alert thresholds saved successfully!');
    },
    onError: (error: any) => {
      console.error('Failed to save thresholds:', error);
      const errorMessage = error.response?.data?.detail || error.message || 'Unknown error';
      toast.error(`Failed to save thresholds: ${errorMessage}`);
    },
  });

  // Test email mutation
  const testEmailMutation = useMutation({
    mutationFn: (email: string) => alertsAPI.sendTestEmail(email),
    onSuccess: () => {
      toast.success('Test email sent successfully!');
    },
    onError: (error: any) => {
      console.error('Failed to send test email:', error);
      const errorMessage = error.response?.data?.detail || error.message || 'Unknown error';
      toast.error(`Failed to send test email: ${errorMessage}`);
    },
  });

  // Disable email mutation
  const disableEmailMutation = useMutation({
    mutationFn: () => alertsAPI.disableEmail(),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['alert-config'] });
      toast.success('Email notifications disabled');
    },
    onError: (error: any) => {
      console.error('Failed to disable email:', error);
      const errorMessage = error.response?.data?.detail || error.message || 'Unknown error';
      toast.error(`Failed to disable email: ${errorMessage}`);
    },
  });

  const handleSaveEmailSettings = () => {
    updateEmailMutation.mutate(emailForm);
  };

  const handleSaveThresholds = () => {
    updateThresholdsMutation.mutate(thresholdForm);
  };

  const handleTestEmail = () => {
    if (testEmail.trim()) {
      testEmailMutation.mutate(testEmail);
    }
  };

  const handleDisableEmail = () => {
    setDisableEmailConfirm(true);
  };

  const confirmDisableEmail = () => {
    disableEmailMutation.mutate();
    setDisableEmailConfirm(false);
  };

  if (isLoading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <StatSkeleton />
          <StatSkeleton />
          <StatSkeleton />
          <StatSkeleton />
        </div>
        <CardSkeleton showHeader lines={6} />
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <CardSkeleton showHeader lines={4} />
          <CardSkeleton showHeader lines={4} />
        </div>
        <div className="rounded-xl border border-border bg-card overflow-hidden">
          <TableSkeleton rows={5} columns={4} />
        </div>
      </div>
    );
  }

  const emailEnabled = config?.email?.enabled || false;

  // Calculate KPI metrics
  const totalAlerts = historyData?.length || 0;
  const successfulAlerts = historyData?.filter((a: any) => a.status === 'sent').length || 0;
  const failedAlerts = historyData?.filter((a: any) => a.status !== 'sent').length || 0;
  const alertTypes = historyData
    ? [...new Set(historyData.map((a: any) => a.type))].length
    : 0;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Notifications"
        description="Where alerts are sent: Signal, and email for the daily spending limit"
      />

      <SignalSettings />

      <MonthCloseSettings />

      <CollectedNotifications />

      {/* Email Configuration */}
      <Card className="p-5 rounded-xl border border-border bg-card/70">
        <h2 className="text-lg font-semibold text-foreground mb-4">Email</h2>

        {updateEmailMutation.isSuccess && (
          <div className="mb-4 p-4 rounded-lg bg-success/10 border border-success/20">
            <p className="text-success">Email settings saved successfully!</p>
          </div>
        )}
        {updateEmailMutation.isError && (
          <div className="mb-4 p-4 rounded-lg bg-error/10 border border-error/20">
            <p className="text-error">Failed to save email settings. Please check your configuration.</p>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div className="md:col-span-3">
            <label className="text-sm font-medium text-foreground mb-2 block">SMTP server</label>
            <Input
              value={emailForm.smtp_server}
              onChange={(e) => setEmailForm({ ...emailForm, smtp_server: e.target.value })}
              placeholder="smtp.gmail.com"
            />
            <p className="text-xs text-foreground-muted mt-1">Your email provider's SMTP server address</p>
          </div>
          <div>
            <label className="text-sm font-medium text-foreground mb-2 block">SMTP port</label>
            <Input
              type="number"
              value={emailForm.smtp_port}
              onChange={(e) => setEmailForm({ ...emailForm, smtp_port: parseInt(e.target.value) })}
            />
            <p className="text-xs text-foreground-muted mt-1">Usually 587 or 465</p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">
          <div>
            <label className="text-sm font-medium text-foreground mb-2 block">Username</label>
            <Input
              value={emailForm.username}
              onChange={(e) => setEmailForm({ ...emailForm, username: e.target.value })}
              placeholder="your-email@example.com"
            />
            <p className="text-xs text-foreground-muted mt-1">Your email account username</p>
          </div>
          <div>
            <label className="text-sm font-medium text-foreground mb-2 block">Password</label>
            <div className="relative">
              <Input
                type={showPassword ? 'text' : 'password'}
                value={emailForm.password}
                onChange={(e) => setEmailForm({ ...emailForm, password: e.target.value })}
                className="pr-12"
              />
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="absolute right-1 top-1/2 -translate-y-1/2"
                onClick={() => setShowPassword(!showPassword)}
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </Button>
            </div>
            <p className="text-xs text-foreground-muted mt-1">App password or account password</p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">
          <div>
            <label className="text-sm font-medium text-foreground mb-2 block">From</label>
            <Input
              value={emailForm.from_email}
              onChange={(e) => setEmailForm({ ...emailForm, from_email: e.target.value })}
              placeholder="finance-tracker@example.com"
            />
            <p className="text-xs text-foreground-muted mt-1">Email address to send from</p>
          </div>
          <div>
            <label className="text-sm font-medium text-foreground mb-2 block">To</label>
            <Input
              value={emailForm.to_email}
              onChange={(e) => setEmailForm({ ...emailForm, to_email: e.target.value })}
              placeholder="your-email@example.com"
            />
            <p className="text-xs text-foreground-muted mt-1">Email address to receive alerts</p>
          </div>
        </div>

        <div className="flex justify-end gap-2 mt-6">
          <Button
            onClick={handleSaveEmailSettings}
            disabled={updateEmailMutation.isPending}
          >
            {updateEmailMutation.isPending ? 'Saving…' : 'Save'}
          </Button>
          {emailEnabled && (
            <Button
              variant="outline"
              onClick={handleDisableEmail}
              disabled={disableEmailMutation.isPending}
            >
              Turn off email
            </Button>
          )}
        </div>
      </Card>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Alert Thresholds */}
        <Card className="p-5 rounded-xl border border-border bg-card/70">
          <h2 className="text-lg font-semibold text-foreground mb-4">Alert thresholds</h2>

          {updateThresholdsMutation.isSuccess && (
            <div className="mb-4 p-4 rounded-lg bg-success/10 border border-success/20">
              <p className="text-success">Thresholds updated successfully!</p>
            </div>
          )}

          <div className="space-y-4">
            <div>
              <label className="text-sm font-medium text-foreground mb-2 block">Daily spending limit</label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-foreground-muted">€</span>
                <Input
                  type="number"
                  step="0.01"
                  value={thresholdForm.daily_spending}
                  onChange={(e) =>
                    setThresholdForm({ ...thresholdForm, daily_spending: parseFloat(e.target.value) })
                  }
                  className="pl-8"
                />
              </div>
              <p className="text-xs text-foreground-muted mt-1">Alert when daily spending exceeds this amount (0 = disabled)</p>
            </div>

            <div>
              <label className="text-sm font-medium text-foreground mb-2 block">Budget warning at</label>
              <div className="relative">
                <Input
                  type="number"
                  value={thresholdForm.budget_percentage}
                  onChange={(e) =>
                    setThresholdForm({ ...thresholdForm, budget_percentage: parseInt(e.target.value) })
                  }
                  className="pr-8"
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-foreground-muted">%</span>
              </div>
              <p className="text-xs text-foreground-muted mt-1">Every budget alerts under the bell at this percentage, and again when it goes over. Each budget can add its own levels on the Budgets page.</p>
            </div>

            <div className="flex items-center justify-between pt-2">
              <div>
                <label className="text-sm font-medium text-foreground">Unusual spending</label>
                <p className="text-xs text-foreground-muted">
                  Alert on unusual spending patterns
                </p>
              </div>
              <Switch
                checked={thresholdForm.anomaly_detection}
                onChange={(checked: boolean) =>
                  setThresholdForm({ ...thresholdForm, anomaly_detection: checked })
                }
              />
            </div>
          </div>

          <div className="flex justify-end mt-4">
            <Button
              onClick={handleSaveThresholds}
              disabled={updateThresholdsMutation.isPending}
            >
              {updateThresholdsMutation.isPending ? 'Saving…' : 'Save'}
            </Button>
          </div>
        </Card>

        {/* Test Email */}
        <Card className="p-5 rounded-xl border border-border bg-card/70">
          <h2 className="text-lg font-semibold text-foreground mb-4">Test email</h2>

          {testEmailMutation.isSuccess && (
            <div className="mb-4 p-4 rounded-lg bg-success/10 border border-success/20">
              <p className="text-success">Test email sent. Check your inbox.</p>
            </div>
          )}
          {testEmailMutation.isError && (
            <div className="mb-4 p-4 rounded-lg bg-error/10 border border-error/20">
              <p className="text-error">The test email was not sent. Check the settings above.</p>
            </div>
          )}

          <div className="mb-4">
            <label className="text-sm font-medium text-foreground mb-2 block">Send it to</label>
            <Input
              value={testEmail}
              onChange={(e) => setTestEmail(e.target.value)}
              placeholder="test@example.com"
            />
            <p className="text-xs text-foreground-muted mt-1">Checks that the settings above work</p>
          </div>

          <div className="flex justify-end">
            <Button
              variant="outline"
              onClick={handleTestEmail}
              disabled={testEmailMutation.isPending || !testEmail.trim()}
            >
              {testEmailMutation.isPending ? 'Sending…' : 'Send a test'}
            </Button>
          </div>

          {!emailEnabled && (
            <p className="mt-3 text-xs text-foreground-muted">
              Email is off until the settings above are saved.
            </p>
          )}
        </Card>
      </div>

      {/* Alert History */}
      <Card className="p-5 rounded-xl border border-border bg-card/70">
        <h2 className="text-lg font-semibold text-foreground mb-4">Alert history</h2>

        {historyData && historyData.length > 0 ? (
          <>
          <p className="text-sm text-foreground-muted mb-3 tabular-nums">
            {totalAlerts} {totalAlerts === 1 ? 'alert' : 'alerts'}: {successfulAlerts} sent, {failedAlerts} failed, of {alertTypes} {alertTypes === 1 ? 'kind' : 'kinds'}
          </p>
          <Card className="overflow-hidden border border-border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Message</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {historyData.map((alert: any, index: number) => (
                  <TableRow key={index}>
                    <TableCell>
                      {format(new Date(alert.timestamp), 'd MMM yyyy, HH:mm')}
                    </TableCell>
                    <TableCell>
                      <span className="text-foreground-muted">{alert.type}</span>
                    </TableCell>
                    <TableCell>{alert.message}</TableCell>
                    <TableCell>
                      <span className={alert.status === 'sent' ? 'text-foreground-muted' : 'text-error'}>
                        {alert.status === 'sent' ? 'Sent' : 'Failed'}
                      </span>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
          </>
        ) : (
          <p className="text-sm text-foreground-muted">No alert sent yet.</p>
        )}
      </Card>

      {/* Help Information */}
      <Card className="p-5 rounded-xl border border-border bg-card/70">
        <h2 className="text-lg font-semibold text-foreground mb-4">Setting up email</h2>

        <div className="space-y-4">
          <div>
            <p className="font-medium text-foreground mb-2">Gmail</p>
            <div className="text-sm text-foreground-muted space-y-1 pl-4">
              <p>1. Enable 2-factor authentication on your Google account</p>
              <p>2. Generate an App Password at: myaccount.google.com/apppasswords</p>
              <p>3. Use <code className="bg-surface px-1 py-0.5 rounded">smtp.gmail.com</code> as the SMTP server with port 587</p>
              <p>4. Use your app password (not your regular password)</p>
            </div>
          </div>

          <div className="border-t border-border pt-4">
            <p className="font-medium text-foreground mb-2">Other providers</p>
            <p className="text-sm text-foreground-muted">
              Check your email provider's documentation for SMTP settings. Common providers include
              Outlook (smtp-mail.outlook.com:587), Yahoo (smtp.mail.yahoo.com:587), and others.
            </p>
          </div>
        </div>
      </Card>

      {/* Disable Email Confirmation Dialog */}
      <Dialog open={disableEmailConfirm} onOpenChange={() => setDisableEmailConfirm(false)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Disable Email Notifications</DialogTitle>
            <DialogDescription className="sr-only">
              Confirm that you want to disable email notifications.
            </DialogDescription>
          </DialogHeader>

          <div className="py-4">
            <p className="text-foreground-muted">
              Are you sure you want to disable email notifications? You will no longer receive alerts about your finances.
            </p>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setDisableEmailConfirm(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={confirmDisableEmail}
              disabled={disableEmailMutation.isPending}
            >
              {disableEmailMutation.isPending ? 'Disabling...' : 'Disable Notifications'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
