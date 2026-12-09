// Backup & Restore Page
import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useToast } from '../contexts/ToastContext';
import {
  Card,
  Tabs,
  TabsList,
  TabsTrigger,
  TabsContent,
  StatSkeleton,
  TableSkeleton,
} from '../components/shadcn';
import {
  ShieldCheck,
  Archive,
  RotateCcw,
  HardDrive,
  Settings,
  CheckCircle,
  Download,
  Cloud,
} from 'lucide-react';
import DataCheck from "../components/DataCheck";
import { backupsAPI } from '../services/api';
import { format } from 'date-fns';

import CreateBackupTab from "../components/backup/CreateBackupTab";
import RestoreTab from "../components/backup/RestoreTab";
import BackupHistoryTab from "../components/backup/BackupHistoryTab";
import CloudBackupTab from "../components/backup/CloudBackupTab";
import BackupSettingsTab from "../components/backup/BackupSettingsTab";
import RestoreConfirmDialog from "../components/backup/RestoreConfirmDialog";
import DeleteBackupDialog from "../components/backup/DeleteBackupDialog";

export default function BackupPage() {
  const toast = useToast();
  const [tabValue, setTabValue] = useState('create');
  const [description, setDescription] = useState('');
  const [restoreConfirm, setRestoreConfirm] = useState<any>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<any>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [backupSettings, setBackupSettings] = useState({
    auto_backup_enabled: true,
    retention_days: 30,
    max_backups: 50,
    compress_backups: true,
  });
  const [cloudConfig, setCloudConfig] = useState({
    webdav_url: '',
    username: '',
    remote_path: '/backups/',
    enabled: false,
  });
  const [cloudBackups, setCloudBackups] = useState<string[]>([]);

  const queryClient = useQueryClient();

  // Fetch backups
  const { data: backupsData, isLoading } = useQuery({
    queryKey: ['backups'],
    queryFn: async () => {
      const response = await backupsAPI.getAll();
      return response.data.backups;
    },
  });

  // Create backup mutation
  const createMutation = useMutation({
    mutationFn: (data: { backup_type: string; description: string }) => backupsAPI.create(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['backups'] });
      setDescription('');
      toast.success('Backup created successfully!');
    },
    onError: (error: any) => {
      console.error('Failed to create backup:', error);
      const errorMessage = error.response?.data?.detail || error.message || 'Unknown error';
      toast.error(`Failed to create backup: ${errorMessage}`);
    },
  });

  // Upload backup mutation
  const uploadMutation = useMutation({
    mutationFn: (file: File) => backupsAPI.upload(file),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['backups'] });
      setSelectedFile(null);
      toast.success('Backup imported successfully!');
    },
    onError: (error: any) => {
      console.error('Failed to upload backup:', error);
      const errorMessage = error.response?.data?.detail || error.message || 'Unknown error';
      toast.error(`Failed to upload backup: ${errorMessage}`);
    },
  });

  // Restore backup mutation
  const restoreMutation = useMutation({
    mutationFn: (id: string) => backupsAPI.restore(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['backups'] });
      setRestoreConfirm(null);
      toast.success('Backup restored successfully! Please refresh the page.');
    },
    onError: (error: any) => {
      console.error('Failed to restore backup:', error);
      const errorMessage = error.response?.data?.detail || error.message || 'Unknown error';
      toast.error(`Failed to restore backup: ${errorMessage}`);
    },
  });

  // Delete backup mutation
  const deleteMutation = useMutation({
    mutationFn: (id: string) => backupsAPI.delete(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['backups'] });
      setDeleteConfirm(null);
      toast.success('Backup deleted successfully!');
    },
    onError: (error: any) => {
      console.error('Failed to delete backup:', error);
      const errorMessage = error.response?.data?.detail || error.message || 'Unknown error';
      toast.error(`Failed to delete backup: ${errorMessage}`);
    },
  });

  // Fetch backup settings
  const { data: settingsData } = useQuery({
    queryKey: ['backup-settings'],
    queryFn: async () => {
      const response = await backupsAPI.getSettings();
      setBackupSettings(response.data.settings);
      return response.data;
    },
  });

  // Update settings mutation
  const updateSettingsMutation = useMutation({
    mutationFn: (data: any) => backupsAPI.updateSettings(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['backup-settings'] });
      toast.success('Backup settings updated successfully!');
    },
    onError: (error: any) => {
      console.error('Failed to update backup settings:', error);
      const errorMessage = error.response?.data?.detail || error.message || 'Unknown error';
      toast.error(`Failed to update backup settings: ${errorMessage}`);
    },
  });

  // Cleanup mutation
  const cleanupMutation = useMutation({
    mutationFn: () => backupsAPI.cleanup(),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['backups'] });
      queryClient.invalidateQueries({ queryKey: ['backup-settings'] });
      toast.success('Backup cleanup completed!');
    },
    onError: (error: any) => {
      console.error('Failed to cleanup backups:', error);
      const errorMessage = error.response?.data?.detail || error.message || 'Unknown error';
      toast.error(`Failed to cleanup backups: ${errorMessage}`);
    },
  });

  // Fetch cloud config
  useQuery({
    queryKey: ['cloud-config'],
    queryFn: async () => {
      const response = await backupsAPI.getCloudConfig();
      setCloudConfig(response.data);
      return response.data;
    },
  });

  // Update cloud config mutation
  const updateCloudConfigMutation = useMutation({
    mutationFn: (data: any) => backupsAPI.updateCloudConfig(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['cloud-config'] });
      toast.success('Cloud backup configuration updated successfully!');
    },
    onError: (error: any) => {
      console.error('Failed to update cloud config:', error);
      const errorMessage = error.response?.data?.detail || error.message || 'Unknown error';
      toast.error(`Failed to update cloud config: ${errorMessage}`);
    },
  });

  // List cloud backups mutation
  const listCloudBackupsMutation = useMutation({
    mutationFn: () => backupsAPI.listCloudBackups(),
    onSuccess: (response) => {
      setCloudBackups(response.data.backups || []);
      toast.success('Cloud backups loaded successfully!');
    },
    onError: (error: any) => {
      console.error('Failed to list cloud backups:', error);
      const errorMessage = error.response?.data?.detail || error.message || 'Unknown error';
      toast.error(`Failed to list cloud backups: ${errorMessage}`);
    },
  });

  // Sync to cloud mutation
  const syncToCloudMutation = useMutation({
    mutationFn: (backupId: string) => backupsAPI.syncToCloud(backupId),
    onSuccess: () => {
      toast.success('Backup synced to cloud successfully!');
    },
    onError: (error: any) => {
      console.error('Failed to sync to cloud:', error);
      const errorMessage = error.response?.data?.detail || error.message || 'Unknown error';
      toast.error(`Failed to sync to cloud: ${errorMessage}`);
    },
  });

  const handleCreateBackup = () => {
    createMutation.mutate({
      backup_type: 'manual',
      description: description || 'Manual backup',
    });
  };

  const handleFileSelect = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      // Validate file extension
      if (file.name.endsWith('.db') || file.name.endsWith('.db.gz')) {
        setSelectedFile(file);
      } else {
        toast.error('Invalid file type. Please select a .db or .db.gz file.');
        event.target.value = '';
      }
    }
  };

  const handleUploadBackup = () => {
    if (selectedFile) {
      uploadMutation.mutate(selectedFile);
    }
  };

  const formatDate = (dateString: string) => {
    try {
      return format(new Date(dateString), 'MMM dd, yyyy HH:mm:ss');
    } catch {
      return dateString;
    }
  };

  const formatSize = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(2)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  };

  const handleDownloadBackup = async (backup: any) => {
    try {
      const response = await backupsAPI.download(backup.id);

      // Create a blob from the response data
      const blob = new Blob([response.data], { type: 'application/octet-stream' });

      // Create a temporary URL for the blob
      const url = window.URL.createObjectURL(blob);

      // Create a temporary anchor element and trigger download
      const link = document.createElement('a');
      link.href = url;
      link.download = `backup_${backup.id}_${formatDate(backup.timestamp).replace(/[,:]/g, '-')}.db${backup.compressed ? '.gz' : ''}`;
      document.body.appendChild(link);
      link.click();

      // Clean up
      document.body.removeChild(link);
      window.URL.revokeObjectURL(url);
    } catch (error: any) {
      console.error('Failed to download backup:', error);
      const errorMessage = error.response?.data?.detail || error.message || 'Unknown error';
      toast.error(`Failed to download backup: ${errorMessage}`);
    }
  };

  const [exporting, setExporting] = useState(false);
  const handleExportAll = async () => {
    setExporting(true);
    try {
      const response = await backupsAPI.exportAll();
      const disposition: string = response.headers?.['content-disposition'] || '';
      const name = /filename="([^"]+)"/.exec(disposition)?.[1] || 'myfinance-data.zip';
      const url = window.URL.createObjectURL(new Blob([response.data], { type: 'application/zip' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = name;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(url);
    } catch (error: any) {
      // A blob response carries the server's message as text.
      let detail = error.message;
      try {
        detail = JSON.parse(await error.response?.data?.text())?.detail || detail;
      } catch {
        // keep the generic message
      }
      toast.error(`Could not download your data: ${detail}`);
    } finally {
      setExporting(false);
    }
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
        <div className="rounded-xl border border-border bg-card overflow-hidden">
          <TableSkeleton rows={5} columns={6} />
        </div>
      </div>
    );
  }

  // Calculate KPI metrics
  const totalBackups = backupsData?.length || 0;
  const totalSize = backupsData?.reduce((sum: number, b: any) => sum + b.size_bytes, 0) || 0;
  const totalSizeMB = (totalSize / (1024 * 1024)).toFixed(2);
  const autoBackups = backupsData?.filter((b: any) => b.type === 'auto').length || 0;
  const manualBackups = backupsData?.filter((b: any) => b.type === 'manual').length || 0;
  const latestBackup = backupsData && backupsData.length > 0
    ? formatDate(backupsData[0].timestamp)
    : 'N/A';

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-3xl font-bold text-foreground mb-2">Backup & Restore</h1>
        <p className="text-foreground-muted">
          {totalBackups} backup{totalBackups !== 1 ? 's' : ''}, {totalSizeMB} MB total • Protect your financial data
        </p>
      </div>

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
        {/* Total Backups */}
        <Card className="relative overflow-hidden p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
          <div className="absolute top-0 right-0 w-32 h-32 bg-blue-500 opacity-5 blur-3xl rounded-full" />
          <div className="relative">
            <div className="flex items-start justify-between mb-4">
              <div className="p-3 rounded-lg bg-blue-500 bg-opacity-10">
                <Archive className="h-6 w-6 text-blue-500" />
              </div>
            </div>
            <div>
              <p className="text-sm text-foreground-muted mb-1">Total Backups</p>
              <p className="text-2xl font-bold text-foreground">{totalBackups}</p>
            </div>
          </div>
        </Card>

        {/* Total Size */}
        <Card className="relative overflow-hidden p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
          <div className="absolute top-0 right-0 w-32 h-32 bg-violet-500 opacity-5 blur-3xl rounded-full" />
          <div className="relative">
            <div className="flex items-start justify-between mb-4">
              <div className="p-3 rounded-lg bg-violet-500 bg-opacity-10">
                <HardDrive className="h-6 w-6 text-violet-500" />
              </div>
            </div>
            <div>
              <p className="text-sm text-foreground-muted mb-1">Total Size</p>
              <p className="text-2xl font-bold text-foreground">{totalSizeMB} MB</p>
            </div>
          </div>
        </Card>

        {/* Auto Backups */}
        <Card className="relative overflow-hidden p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
          <div className="absolute top-0 right-0 w-32 h-32 bg-emerald-500 opacity-5 blur-3xl rounded-full" />
          <div className="relative">
            <div className="flex items-start justify-between mb-4">
              <div className="p-3 rounded-lg bg-emerald-500 bg-opacity-10">
                <CheckCircle className="h-6 w-6 text-emerald-500" />
              </div>
            </div>
            <div>
              <p className="text-sm text-foreground-muted mb-1">Auto / Manual</p>
              <p className="text-2xl font-bold text-foreground">{autoBackups} / {manualBackups}</p>
            </div>
          </div>
        </Card>

        {/* Latest Backup */}
        <Card className="relative overflow-hidden p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
          <div className="absolute top-0 right-0 w-32 h-32 bg-cyan-500 opacity-5 blur-3xl rounded-full" />
          <div className="relative">
            <div className="flex items-start justify-between mb-4">
              <div className="p-3 rounded-lg bg-cyan-500 bg-opacity-10">
                <Download className="h-6 w-6 text-cyan-500" />
              </div>
            </div>
            <div>
              <p className="text-sm text-foreground-muted mb-1">Latest Backup</p>
              <p className="text-sm font-semibold text-foreground truncate">{latestBackup}</p>
            </div>
          </div>
        </Card>
      </div>

      <Tabs value={tabValue} onValueChange={(value) => setTabValue(value as string)}>
        <TabsList>
          <TabsTrigger value="create" className="flex items-center gap-2">
            <Archive className="w-4 h-4" />
            Create Backup
          </TabsTrigger>
          <TabsTrigger value="restore" className="flex items-center gap-2">
            <RotateCcw className="w-4 h-4" />
            Restore
          </TabsTrigger>
          <TabsTrigger value="history" className="flex items-center gap-2">
            <HardDrive className="w-4 h-4" />
            Backup History
          </TabsTrigger>
          <TabsTrigger value="cloud" className="flex items-center gap-2">
            <Cloud className="w-4 h-4" />
            Cloud Backup
          </TabsTrigger>
          <TabsTrigger value="settings" className="flex items-center gap-2">
            <Settings className="w-4 h-4" />
            Settings
          </TabsTrigger>
          <TabsTrigger value="data-check" className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4" />
            Data check
          </TabsTrigger>
        </TabsList>

        {/* Create Backup Tab */}
        <TabsContent value="create">
          <CreateBackupTab
            createMutation={createMutation}
            description={description}
            exporting={exporting}
            handleCreateBackup={handleCreateBackup}
            handleExportAll={handleExportAll}
            handleFileSelect={handleFileSelect}
            handleUploadBackup={handleUploadBackup}
            selectedFile={selectedFile}
            setDescription={setDescription}
            uploadMutation={uploadMutation}
          />
        </TabsContent>

        {/* Restore Tab */}
        <TabsContent value="restore">
          <RestoreTab
            backupsData={backupsData}
            formatDate={formatDate}
            formatSize={formatSize}
            handleDownloadBackup={handleDownloadBackup}
            setRestoreConfirm={setRestoreConfirm}
          />
        </TabsContent>

        {/* Backup History Tab */}
        <TabsContent value="history">
          <BackupHistoryTab
            backupsData={backupsData}
            formatDate={formatDate}
            formatSize={formatSize}
            handleDownloadBackup={handleDownloadBackup}
            setDeleteConfirm={setDeleteConfirm}
            setTabValue={setTabValue}
          />
        </TabsContent>

        {/* Cloud Backup Tab */}
        <TabsContent value="cloud">
          <CloudBackupTab
            backupsData={backupsData}
            cloudBackups={cloudBackups}
            cloudConfig={cloudConfig}
            formatDate={formatDate}
            formatSize={formatSize}
            listCloudBackupsMutation={listCloudBackupsMutation}
            setCloudConfig={setCloudConfig}
            syncToCloudMutation={syncToCloudMutation}
            updateCloudConfigMutation={updateCloudConfigMutation}
          />
        </TabsContent>

        {/* Settings Tab */}
        <TabsContent value="data-check">
          <DataCheck />
        </TabsContent>

        <TabsContent value="settings">
          <BackupSettingsTab
            backupSettings={backupSettings}
            cleanupMutation={cleanupMutation}
            setBackupSettings={setBackupSettings}
            settingsData={settingsData}
            updateSettingsMutation={updateSettingsMutation}
          />
        </TabsContent>
      </Tabs>

      {/* Restore Confirmation Dialog */}
      <RestoreConfirmDialog
        formatDate={formatDate}
        formatSize={formatSize}
        restoreConfirm={restoreConfirm}
        restoreMutation={restoreMutation}
        setRestoreConfirm={setRestoreConfirm}
      />

      {/* Delete Confirmation Dialog */}
      <DeleteBackupDialog
        deleteConfirm={deleteConfirm}
        deleteMutation={deleteMutation}
        formatDate={formatDate}
        setDeleteConfirm={setDeleteConfirm}
      />
    </div>
  );
}
