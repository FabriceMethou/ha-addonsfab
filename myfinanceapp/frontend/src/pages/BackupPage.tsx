// Backup & Restore Page
import KPICard from "../components/KPICard";
import PageHeader from "../components/PageHeader";
import { useState } from 'react';
import {
  Tabs,
  TabsList,
  TabsTrigger,
  TabsContent,
  StatSkeleton,
  TableSkeleton,
} from '../components/shadcn';
import DataCheck from "../components/DataCheck";
import { format } from 'date-fns';

import CreateBackupTab from "../components/backup/CreateBackupTab";
import RestoreTab from "../components/backup/RestoreTab";
import BackupHistoryTab from "../components/backup/BackupHistoryTab";
import CloudBackupTab from "../components/backup/CloudBackupTab";
import BackupSettingsTab from "../components/backup/BackupSettingsTab";
import { useBackups } from "../components/backup/shared";

export default function BackupPage() {
  const [tabValue, setTabValue] = useState('create');
  const { data: backupsData, isLoading } = useBackups();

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
  const latest = backupsData && backupsData.length > 0 ? new Date(backupsData[0].timestamp) : null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Backup"
        description={
          latest && !isNaN(latest.getTime())
            ? `Last backup ${format(latest, 'd MMM yyyy')} at ${format(latest, 'HH:mm')}`
            : 'No backup yet'
        }
      />

      <div className="grid grid-cols-2 gap-4 max-w-2xl">
        <KPICard
          title="Backups"
          value={String(totalBackups)}
          subtitle={`${autoBackups} automatic, ${manualBackups} by hand`}
        />
        <KPICard title="Total size" value={`${totalSizeMB} MB`} />
      </div>

      <Tabs value={tabValue} onValueChange={(value) => setTabValue(value as string)}>
        <TabsList className="flex-nowrap overflow-x-auto [&>*]:shrink-0 [&>*]:whitespace-nowrap">
          <TabsTrigger value="create">Create</TabsTrigger>
          <TabsTrigger value="restore">Restore</TabsTrigger>
          <TabsTrigger value="history">History</TabsTrigger>
          <TabsTrigger value="cloud">Cloud</TabsTrigger>
          <TabsTrigger value="settings">Settings</TabsTrigger>
          <TabsTrigger value="data-check">Data check</TabsTrigger>
        </TabsList>

        {/* Create Backup Tab */}
        <TabsContent value="create">
          <CreateBackupTab />
        </TabsContent>

        {/* Restore Tab */}
        <TabsContent value="restore">
          <RestoreTab />
        </TabsContent>

        {/* Backup History Tab */}
        <TabsContent value="history">
          <BackupHistoryTab onCreate={() => setTabValue('create')} />
        </TabsContent>

        {/* Cloud Backup Tab */}
        <TabsContent value="cloud">
          <CloudBackupTab />
        </TabsContent>

        {/* Settings Tab */}
        <TabsContent value="data-check">
          <DataCheck />
        </TabsContent>

        <TabsContent value="settings">
          <BackupSettingsTab />
        </TabsContent>
      </Tabs>

    </div>
  );
}
