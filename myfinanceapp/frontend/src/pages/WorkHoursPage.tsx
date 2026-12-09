// Work Hours Calculator Page
import PageHeader from "../components/PageHeader";
import KPICard from "../components/KPICard";
import { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useToast } from '../contexts/ToastContext';
import {
  Plus,
  Pencil,
  Trash2,
  AlertTriangle,
  Info,
} from 'lucide-react';
import {
  Button,
  Card,
  Input,
  Label,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogFooter,
  DialogTitle,
  DialogDescription,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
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
  FormField,
} from '../components/shadcn';
import { workProfilesAPI, accountsAPI, currenciesAPI, settingsAPI } from '../services/api';
import { formatCurrency as formatCurrencyUtil } from '../lib/utils';

export default function WorkHoursPage() {
  const toast = useToast();
  const [tabValue, setTabValue] = useState<number | string>(0);
  const [openDialog, setOpenDialog] = useState(false);
  const [editingProfile, setEditingProfile] = useState<any>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<any>(null);
  const [calculatorAmount, setCalculatorAmount] = useState('');
  const [selectedOwnerId, setSelectedOwnerId] = useState<number | null>(null);
  const [calculationResult, setCalculationResult] = useState<any>(null);
  const [calculatorCurrency, setCalculatorCurrency] = useState<string>('EUR');

  const [formData, setFormData] = useState({
    owner_id: '',
    // 'lines': the salary is the average of the salary lines recorded.
    salary_source: 'lines',
    salary_months: '12',
    monthly_salary: '',
    working_hours_per_month: '',
    currency: 'EUR',
    tax_rate: '0',
  });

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

  // Initialize calculator currency from display currency on first load
  useEffect(() => {
    if (settingsData?.display_currency && calculatorCurrency === 'EUR') {
      setCalculatorCurrency(settingsData.display_currency);
    }
    // Seeds the calculator once, when settings arrive. Depending on
    // calculatorCurrency would re-run this on every manual change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settingsData?.display_currency]);

  // Fetch work profiles with currency conversion
  const { data: profilesData, isLoading } = useQuery({
    queryKey: ['work-profiles', displayCurrency],
    queryFn: async () => {
      const response = await workProfilesAPI.getAll(displayCurrency);
      return response.data.work_profiles;
    },
  });

  // Fetch owners (from accounts API)
  const { data: ownersData } = useQuery({
    queryKey: ['owners'],
    queryFn: async () => {
      const response = await accountsAPI.getOwners();
      return response.data.owners;
    },
    staleTime: 30 * 60 * 1000,
  });

  // Fetch currencies from API
  const { data: currenciesData } = useQuery({
    queryKey: ['currencies'],
    queryFn: async () => {
      const response = await currenciesAPI.getAll();
      return response.data.currencies;
    },
    staleTime: 30 * 60 * 1000,
  });

  // Create mutation (for new profiles)
  const createMutation = useMutation({
    mutationFn: (data: any) => workProfilesAPI.create(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['work-profiles'] });
      setOpenDialog(false);
      resetForm();
      setEditingProfile(null);
      toast.success('Work profile created successfully!');
    },
    onError: (error: any) => {
      console.error('Failed to create work profile:', error);
      const errorMessage = error.response?.data?.detail || error.message || 'Unknown error';
      toast.error(`Failed to create work profile: ${errorMessage}`);
    },
  });

  // Update mutation (for existing profiles)
  const updateMutation = useMutation({
    mutationFn: ({ ownerId, data }: { ownerId: number; data: any }) => workProfilesAPI.update(ownerId, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['work-profiles'] });
      setOpenDialog(false);
      resetForm();
      setEditingProfile(null);
      toast.success('Work profile updated successfully!');
    },
    onError: (error: any) => {
      console.error('Failed to update work profile:', error);
      const errorMessage = error.response?.data?.detail || error.message || 'Unknown error';
      toast.error(`Failed to update work profile: ${errorMessage}`);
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

  const resetForm = () => {
    setFormData({
      owner_id: '',
      salary_source: 'lines',
      salary_months: '12',
      monthly_salary: '',
      working_hours_per_month: '',
      currency: displayCurrency,
      tax_rate: '0',
    });
  };

  const handleEdit = (profile: any) => {
    setEditingProfile(profile);
    setFormData({
      owner_id: profile.owner_id.toString(),
      salary_source: profile.salary_source || 'manual',
      salary_months: String(profile.salary_months || 12),
      monthly_salary: profile.monthly_salary.toString(),
      working_hours_per_month: profile.working_hours_per_month.toString(),
      currency: profile.currency || 'EUR',
      tax_rate: profile.tax_rate?.toString() || '0',
    });
    setOpenDialog(true);
  };

  const handleSubmit = () => {
    // Validation
    const salary = parseFloat(formData.monthly_salary);
    const hours = parseFloat(formData.working_hours_per_month);

    if (!formData.owner_id) {
      toast.error('Please select an owner');
      return;
    }
    const fromLines = formData.salary_source === 'lines';
    if (!fromLines && (isNaN(salary) || salary <= 0)) {
      toast.error('Monthly salary must be greater than 0');
      return;
    }
    if (isNaN(hours) || hours <= 0) {
      toast.error('Working hours must be greater than 0');
      return;
    }
    if (hours > 744) {
      toast.error('Working hours cannot exceed 744 (31 days x 24 hours)');
      return;
    }

    const data = {
      owner_id: parseInt(formData.owner_id),
      salary_source: formData.salary_source,
      salary_months: parseInt(formData.salary_months) || 12,
      ...(fromLines ? {} : { monthly_salary: salary }),
      working_hours_per_month: hours,
      currency: formData.currency,
      tax_rate: parseFloat(formData.tax_rate) || 0,
    };

    if (editingProfile) {
      // Use PUT for updates
      updateMutation.mutate({ ownerId: data.owner_id, data });
    } else {
      // Use POST for creates
      createMutation.mutate(data);
    }
  };

  const handleCalculate = async () => {
    if (!calculatorAmount || !selectedOwnerId) return;

    try {
      const amount = parseFloat(calculatorAmount);
      const response = await workProfilesAPI.calculate(amount, selectedOwnerId, calculatorCurrency);
      setCalculationResult(response.data);
    } catch (error) {
      console.error('Calculation failed:', error);
    }
  };

  const formatCurrency = (amount: number, currency: string = 'EUR') => {
    return formatCurrencyUtil(amount, currency);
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
          {profilesData && profilesData.length > 0 ? (
            <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="space-y-2">
                  <Label htmlFor="calc-owner">Owner</Label>
                  <Select
                    value={selectedOwnerId?.toString() || ''}
                    onValueChange={(value) => {
                      setSelectedOwnerId(Number(value));
                      setCalculationResult(null);
                    }}
                  >
                    <SelectTrigger id="calc-owner">
                      <SelectValue placeholder="Choose the owner" />
                    </SelectTrigger>
                    <SelectContent>
                      {profilesData.map((profile: any) => (
                        <SelectItem key={profile.owner_id} value={profile.owner_id.toString()}>
                          {profile.owner_name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {selectedOwnerId && (
                  <>
                    <div className="md:col-span-2">
                      <div className="flex gap-2 flex-wrap">
                        {(() => {
                          const profile = profilesData.find((p: any) => p.owner_id === selectedOwnerId);
                          return (
                            <p className="text-sm text-foreground-muted tabular-nums">
                              {formatCurrency(profile?.monthly_salary, profile?.currency)} a month
                              {profile?.salary_info && ` (${salaryNote(profile)})`}
                              {' · '}{profile?.working_hours_per_month} hours a month
                              {' · '}<span className="font-medium text-foreground">{formatCurrency(profile?.hourly_rate, profile?.currency)} an hour</span>
                            </p>
                          );
                        })()}
                      </div>
                    </div>

                    <div className="md:col-span-2 grid grid-cols-1 md:grid-cols-5 gap-4">
                      <div className="space-y-2">
                        <Label htmlFor="calc-currency">Currency</Label>
                        <Select
                          value={calculatorCurrency}
                          onValueChange={(value) => {
                            setCalculatorCurrency(value);
                            setCalculationResult(null);
                          }}
                        >
                          <SelectTrigger id="calc-currency">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {currenciesData && currenciesData.length > 0
                              ? currenciesData.map((curr: any) => (
                                  <SelectItem key={curr.code} value={curr.code}>
                                    {curr.code}
                                  </SelectItem>
                                ))
                              : ['EUR', 'USD', 'GBP', 'DKK', 'SEK', 'CHF'].map((curr) => (
                                  <SelectItem key={curr} value={curr}>
                                    {curr}
                                  </SelectItem>
                                ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="md:col-span-3 space-y-2">
                        <Label htmlFor="amount">Amount</Label>
                        <Input
                          id="amount"
                          type="number"
                          step="0.01"
                          value={calculatorAmount}
                          onChange={(e) => setCalculatorAmount(e.target.value)}
                          placeholder="1500.00"
                        />
                      </div>
                      <div className="flex items-end">
                        <Button
                          onClick={handleCalculate}
                          disabled={!calculatorAmount}
                          className="w-full"
                        >
                          Calculate
                        </Button>
                      </div>
                    </div>

                    {calculationResult && (
                      <div className="md:col-span-2">
                        <Card className="p-5 rounded-xl border border-border bg-surface">
                          <h3 className="text-base font-semibold text-foreground mb-4">What it costs</h3>

                          {/* Show conversion info if currencies differ */}
                          {calculationResult.original_currency !== calculationResult.profile_currency && (
                            <div className="mb-4 p-3 rounded-lg bg-background/50 text-sm">
                              <p className="text-foreground-muted">
                                {formatCurrency(calculationResult.original_amount, calculationResult.original_currency)}
                                {' = '}
                                <span className="font-semibold text-foreground">
                                  {formatCurrency(calculationResult.converted_amount, calculationResult.profile_currency)}
                                </span>
                                {' '}
                                <span className="text-foreground-muted">
                                  (rate: {calculationResult.exchange_rate.toFixed(4)})
                                </span>
                              </p>
                            </div>
                          )}

                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                            <div>
                              <p className="text-sm text-foreground-muted">Hours</p>
                              <p className="text-2xl font-semibold tabular-nums text-foreground">
                                {calculationResult.work_hours.toFixed(1)}h
                              </p>
                            </div>
                            <div className="cursor-help" title="Based on an 8-hour workday">
                              <p className="text-sm text-foreground-muted flex items-center gap-1">
                                Workdays
                                <Info className="h-3 w-3" />
                              </p>
                              <p className="text-2xl font-semibold tabular-nums text-foreground">
                                {calculationResult.work_days.toFixed(1)} days
                              </p>
                            </div>
                            <div className="cursor-help" title="Based on a 5-day workweek">
                              <p className="text-sm text-foreground-muted flex items-center gap-1">
                                Work weeks
                                <Info className="h-3 w-3" />
                              </p>
                              <p className="text-2xl font-semibold tabular-nums text-foreground">
                                {calculationResult.work_weeks.toFixed(2)} weeks
                              </p>
                            </div>
                            <div>
                              <p className="text-sm text-foreground-muted">Minutes</p>
                              <p className="text-2xl font-semibold tabular-nums text-foreground">
                                {calculationResult.minutes.toFixed(0)} min
                              </p>
                            </div>
                          </div>

                          <div className="mt-4 p-3 rounded-lg bg-background/50">
                            <p className="text-sm">
                              {calculationResult.work_hours < 1
                                ? `This costs you ${calculationResult.minutes.toFixed(0)} minutes of work`
                                : calculationResult.work_hours < 8
                                ? `This costs you ${calculationResult.work_hours.toFixed(
                                    1
                                  )} hours, that's ${((calculationResult.work_hours / 8) * 100).toFixed(
                                    0
                                  )}% of a workday`
                                : calculationResult.work_days < 5
                                ? `This costs you ${calculationResult.work_days.toFixed(
                                    1
                                  )} workdays, almost ${calculationResult.work_weeks.toFixed(1)} weeks of work`
                                : `This costs you ${calculationResult.work_weeks.toFixed(1)} weeks of work`}
                            </p>
                          </div>
                        </Card>
                      </div>
                    )}

                    {/* Quick Reference */}
                    <div className="md:col-span-2">
                      <h3 className="text-sm font-medium text-foreground mb-2">At a glance</h3>
                      <div className="flex gap-x-6 gap-y-1 flex-wrap text-sm text-foreground-muted tabular-nums">
                        {[100, 500, 1000, 5000].map((amt) => {
                          const profile = profilesData.find((p: any) => p.owner_id === selectedOwnerId);
                          const hours = amt / (profile?.hourly_rate || 1);
                          return (
                            <span key={amt}>
                              {formatCurrency(amt, profile?.currency)} = {hours.toFixed(1)}h
                            </span>
                          );
                        })}
                      </div>
                    </div>
                  </>
                )}
              </div>
            </Card>
          ) : (
            <Card className="p-5 rounded-xl border border-border bg-card/70 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <p className="text-sm text-foreground-muted">
                Add a work profile with your salary and hours to see what a purchase costs in working time.
              </p>
              <Button
                className="flex-shrink-0"
                onClick={() => {
                  setEditingProfile(null);
                  resetForm();
                  setOpenDialog(true);
                }}
              >
                Add a work profile
              </Button>
            </Card>
          )}
        </TabsContent>

        {/* Work Profiles Tab */}
        <TabsContent value={1}>
          <div className="mb-4 flex justify-end">
            <Button
              onClick={() => {
                setEditingProfile(null);
                resetForm();
                setOpenDialog(true);
              }}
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

      {/* Add/Edit Dialog */}
      <Dialog
        open={openDialog}
        onOpenChange={(open) => {
          setOpenDialog(open);
          if (!open) {
            setEditingProfile(null);
            resetForm();
          }
        }}
      >
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>{editingProfile ? 'Edit work profile' : 'Add a work profile'}</DialogTitle>
            <DialogDescription>
              {editingProfile
                ? 'Update your work profile details.'
                : 'Create a new work profile to calculate work hours.'}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="profile-owner">Owner</Label>
              <Select
                value={formData.owner_id}
                onValueChange={(value) => setFormData({ ...formData, owner_id: value })}
                disabled={!!editingProfile}
              >
                <SelectTrigger id="profile-owner">
                  <SelectValue placeholder="Choose the owner" />
                </SelectTrigger>
                <SelectContent>
                  {ownersData?.map((owner: any) => (
                    <SelectItem key={owner.id} value={owner.id.toString()}>
                      {owner.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <FormField
              label="Salary"
              helperText={
                formData.salary_source === 'lines'
                  ? 'The average pay received per month, from the Salary lines of this person (bonus and overtime included, reimbursements left out). It follows your raises by itself.'
                  : 'For someone without salary lines in the app.'
              }
            >
              <Select
                value={formData.salary_source}
                onValueChange={(value) => setFormData({ ...formData, salary_source: value })}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="lines">From my salary lines</SelectItem>
                  <SelectItem value="manual">Typed by hand</SelectItem>
                </SelectContent>
              </Select>
            </FormField>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {formData.salary_source === 'lines' ? (
                <FormField
                  label="Over the last"
                  helperText="12 months smooths out variable pay and holiday pay"
                >
                  <Select
                    value={formData.salary_months}
                    onValueChange={(value) => setFormData({ ...formData, salary_months: value })}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {['3', '6', '12', '24'].map((n) => (
                        <SelectItem key={n} value={n}>
                          {n} months
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </FormField>
              ) : (
                <div className="space-y-2">
                  <Label htmlFor="salary">Monthly salary (net)</Label>
                  <Input
                    id="salary"
                    type="number"
                    step="0.01"
                    value={formData.monthly_salary}
                    onChange={(e) => setFormData({ ...formData, monthly_salary: e.target.value })}
                  />
                </div>
              )}
              <div className="space-y-2">
                <Label htmlFor="hours">Working hours a month</Label>
                <Input
                  id="hours"
                  type="number"
                  value={formData.working_hours_per_month}
                  onChange={(e) => setFormData({ ...formData, working_hours_per_month: e.target.value })}
                />
                <p className="text-xs text-foreground-muted">e.g., 160 hours</p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="profile-currency">Currency</Label>
                <Select
                  value={formData.currency}
                  onValueChange={(value) => setFormData({ ...formData, currency: value })}
                >
                  <SelectTrigger id="profile-currency">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {currenciesData && currenciesData.length > 0
                      ? currenciesData.map((curr: any) => (
                          <SelectItem key={curr.code} value={curr.code}>
                            {curr.code} - {curr.name}
                          </SelectItem>
                        ))
                      : ['EUR', 'USD', 'GBP', 'DKK', 'SEK', 'CHF'].map((curr) => (
                          <SelectItem key={curr} value={curr}>
                            {curr}
                          </SelectItem>
                        ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="taxRate">Tax rate % (optional)</Label>
                <Input
                  id="taxRate"
                  type="number"
                  step="0.1"
                  min="0"
                  max="100"
                  value={formData.tax_rate}
                  onChange={(e) => setFormData({ ...formData, tax_rate: e.target.value })}
                />
              </div>
            </div>
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setOpenDialog(false);
                setEditingProfile(null);
                resetForm();
              }}
            >
              Cancel
            </Button>
            <Button onClick={handleSubmit} disabled={createMutation.isPending || updateMutation.isPending}>
              {createMutation.isPending || updateMutation.isPending ? 'Saving…' : editingProfile ? 'Save' : 'Add profile'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <Dialog open={!!deleteConfirm} onOpenChange={() => setDeleteConfirm(null)}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>Delete this profile?</DialogTitle>
            <DialogDescription className="sr-only">
              Confirm deletion of this work profile.
            </DialogDescription>
          </DialogHeader>

          <div className="py-4">
            <div className="flex items-start gap-3 p-4 rounded-lg bg-warning/10 text-warning">
              <AlertTriangle className="h-5 w-5 flex-shrink-0 mt-0.5" />
              <p className="text-sm">
                Are you sure you want to delete the work profile for "{deleteConfirm?.owner_name}"?
              </p>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteConfirm(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => deleteMutation.mutate(deleteConfirm.owner_id)}
              disabled={deleteMutation.isPending}
            >
              {deleteMutation.isPending ? 'Deleting...' : 'Delete'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** "3 811 € a month on average: 11 payments, Jan – Nov 2026". */
function salaryNote(profile: any) {
  const info = profile.salary_info;
  if (!info || !info.payments) return `No salary lines in the last ${info?.months ?? 12} months`;
  const month = (d: string) =>
    new Date(`${d}T00:00:00`).toLocaleDateString(undefined, { month: 'short', year: 'numeric' });
  return `Average of ${info.payments} payment${info.payments !== 1 ? 's' : ''}, ${month(info.first_date)} – ${month(info.last_date)}`;
}
