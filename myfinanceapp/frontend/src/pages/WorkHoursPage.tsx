// Work Hours Calculator Page
import PageHeader from "../components/PageHeader";
import KPICard from "../components/KPICard";
import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useToast } from '../contexts/ToastContext';
import {
  Plus,
  Pencil,
  Trash2,
} from 'lucide-react';
import {
  Button,
  Card,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tabs,
  TabsList,
  TabsTrigger,
  TabsContent,
  ListSkeleton,
  StatSkeleton,
} from '../components/shadcn';
import { workProfilesAPI, settingsAPI } from '../services/api';
import { formatCurrency } from '../lib/utils';
import ConfirmDialog from "../components/ConfirmDialog";
import ProfileDialog from "../components/work/ProfileDialog";
import CostCalculator from "../components/work/CostCalculator";
import { salaryNote } from "../components/work/salaryNote";

export default function WorkHoursPage() {
  const toast = useToast();
  const [tabValue, setTabValue] = useState<number | string>(0);
  const [deleteConfirm, setDeleteConfirm] = useState<any>(null);
  // The profile window: undefined while closed, null to add a profile.
  const [dialogProfile, setDialogProfile] = useState<any>(undefined);


  const queryClient = useQueryClient();

  // Fetch settings to get display currency (needed before work profiles query)
  const { data: settingsData } = useQuery({
    queryKey: ['settings'],
    queryFn: async () => {
      const response = await settingsAPI.getAll();
      return response.data.settings;
    },
  });

  // Get display currency from settings or fallback to EUR
  const displayCurrency = settingsData?.display_currency || 'EUR';

  // Fetch work profiles with currency conversion
  const { data: profilesData, isLoading } = useQuery({
    queryKey: ['work-profiles', displayCurrency],
    queryFn: async () => {
      const response = await workProfilesAPI.getAll(displayCurrency);
      return response.data.work_profiles;
    },
  });

  // Delete mutation
  const deleteMutation = useMutation({
    mutationFn: (ownerId: number) => workProfilesAPI.delete(ownerId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['work-profiles'] });
      setDeleteConfirm(null);
      toast.success('Work profile deleted successfully!');
    },
    onError: (error: any) => {
      console.error('Failed to delete work profile:', error);
      const errorMessage = error.response?.data?.detail || error.message || 'Unknown error';
      toast.error(`Failed to delete work profile: ${errorMessage}`);
    },
  });

  const handleEdit = (profile: any) => setDialogProfile(profile);



  if (isLoading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <StatSkeleton />
          <StatSkeleton />
          <StatSkeleton />
          <StatSkeleton />
        </div>
        <div className="rounded-xl border border-border bg-card p-6">
          <ListSkeleton items={5} showAction />
        </div>
      </div>
    );
  }

  // Calculate KPI metrics using converted rates (all in display currency)
  const totalProfiles = profilesData?.length || 0;
  const avgHourlyRate =
    totalProfiles > 0
      ? profilesData.reduce((sum: number, p: any) => sum + (p.hourly_rate_converted || p.hourly_rate), 0) / totalProfiles
      : 0;
  const highestRate =
    totalProfiles > 0 ? Math.max(...profilesData.map((p: any) => p.hourly_rate_converted || p.hourly_rate)) : 0;
  const lowestRate =
    totalProfiles > 0 ? Math.min(...profilesData.map((p: any) => p.hourly_rate_converted || p.hourly_rate)) : 0;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Work hours"
        description={
          totalProfiles > 0
            ? `${formatCurrency(avgHourlyRate, displayCurrency)} an hour on average, across ${totalProfiles} ${totalProfiles === 1 ? 'profile' : 'profiles'}`
            : 'What a purchase costs in working time'
        }
      />

      {/* Rates side by side; one profile is already in the line above */}
      {totalProfiles > 1 && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <KPICard title="Average rate" value={`${formatCurrency(avgHourlyRate, displayCurrency)}/h`} />
          <KPICard title="Highest rate" value={`${formatCurrency(highestRate, displayCurrency)}/h`} />
          <KPICard title="Lowest rate" value={`${formatCurrency(lowestRate, displayCurrency)}/h`} />
        </div>
      )}

      <Tabs value={tabValue} onValueChange={setTabValue}>
        <TabsList>
          <TabsTrigger value={0}>Calculator</TabsTrigger>
          <TabsTrigger value={1}>Work profiles</TabsTrigger>
        </TabsList>

        {/* Calculator Tab */}
        <TabsContent value={0}>
          <CostCalculator profiles={profilesData} displayCurrency={displayCurrency} onAddProfile={() => setDialogProfile(null)} />
        </TabsContent>

        {/* Work Profiles Tab */}
        <TabsContent value={1}>
          <div className="mb-4 flex justify-end">
            <Button
              onClick={() => setDialogProfile(null)}
            >
              <Plus className="h-4 w-4 mr-2" />
              Add profile
            </Button>
          </div>

          {profilesData && profilesData.length > 0 ? (
            <Card className="overflow-hidden">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Owner</TableHead>
                    <TableHead className="text-right">Monthly salary</TableHead>
                    <TableHead className="text-right" hiddenOnMobile>Hours a month</TableHead>
                    <TableHead className="text-right">Hourly rate</TableHead>
                    <TableHead className="text-right"><span className="sr-only">Actions</span></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {profilesData.map((profile: any) => (
                    <TableRow key={profile.owner_id}>
                      <TableCell className="font-medium">{profile.owner_name}</TableCell>
                      <TableCell className="text-right">
                        {formatCurrency(profile.monthly_salary, profile.currency)}
                        <span className="block text-xs text-foreground-muted">
                          {profile.salary_info ? salaryNote(profile) : 'Typed by hand'}
                        </span>
                      </TableCell>
                      <TableCell className="text-right" hiddenOnMobile>{profile.working_hours_per_month}h</TableCell>
                      <TableCell className="text-right font-semibold tabular-nums">
                        {formatCurrency(profile.hourly_rate, profile.currency)}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-1">
                          <Button variant="ghost" size="sm" onClick={() => handleEdit(profile)} aria-label={`Edit the profile of ${profile.owner_name}`} title="Edit">
                            <Pencil className="h-4 w-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setDeleteConfirm(profile)}
                            aria-label={`Delete the profile of ${profile.owner_name}`}
                            title="Delete"
                            className="text-foreground-muted hover:text-error"
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Card>
          ) : (
            <div className="flex flex-col items-center justify-center min-h-[200px] text-center">
              <p className="text-foreground-muted">
                No work profiles yet. Create your first profile to start calculating work hours.
              </p>
            </div>
          )}
        </TabsContent>
      </Tabs>

      <ProfileDialog profile={dialogProfile} onClose={() => setDialogProfile(undefined)} displayCurrency={displayCurrency} />

      <ConfirmDialog
        open={!!deleteConfirm}
        onClose={() => setDeleteConfirm(null)}
        title="Delete this work profile?"
        description={deleteConfirm && `The work profile of ${deleteConfirm.owner_name} is deleted. Your transactions do not change.`}
        onConfirm={() => deleteMutation.mutate(deleteConfirm.owner_id)}
        pending={deleteMutation.isPending}
        size="sm"
      />
    </div>
  );
}

