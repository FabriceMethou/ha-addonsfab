// Work Hours Calculator Page
import { useState, useEffect } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useToast } from '../../contexts/ToastContext';
import {
  Button,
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
  FormField,
} from '../shadcn';
import { workProfilesAPI } from '../../services/api';
import { useCurrencies, useOwners } from "../../hooks/useLists";


const emptyProfile = (currency: string) => ({
  owner_id: "",
  // 'lines': the salary is the average of the salary lines recorded.
  salary_source: "lines",
  salary_months: "12",
  monthly_salary: "",
  working_hours_per_month: "",
  currency,
  tax_rate: "0",
});

/** The window that adds or edits a work profile. `profile`: undefined while
 * closed, null to add one, else the one to edit. */
export default function ProfileDialog({
  profile,
  onClose,
  displayCurrency,
}: {
  profile: any | null | undefined;
  onClose: () => void;
  displayCurrency: string;
}) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const { data: ownersData } = useOwners();
  const { data: currenciesData } = useCurrencies();
  const [formData, setFormData] = useState(emptyProfile(displayCurrency));
  // Each opening starts from the profile being edited, or an empty form.
  useEffect(() => {
    if (profile === undefined) return;
    setFormData(
      profile
        ? {
            owner_id: profile.owner_id.toString(),
            salary_source: profile.salary_source || "manual",
            salary_months: String(profile.salary_months || 12),
            monthly_salary: profile.monthly_salary.toString(),
            working_hours_per_month: profile.working_hours_per_month.toString(),
            currency: profile.currency || "EUR",
            tax_rate: profile.tax_rate?.toString() || "0",
          }
        : emptyProfile(displayCurrency),
    );
  }, [profile, displayCurrency]);

  // Create mutation (for new profiles)
  const createMutation = useMutation({
    mutationFn: (data: any) => workProfilesAPI.create(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['work-profiles'] });
      onClose();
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
      onClose();
      toast.success('Work profile updated successfully!');
    },
    onError: (error: any) => {
      console.error('Failed to update work profile:', error);
      const errorMessage = error.response?.data?.detail || error.message || 'Unknown error';
      toast.error(`Failed to update work profile: ${errorMessage}`);
    },
  });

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

    if (profile) {
      // Use PUT for updates
      updateMutation.mutate({ ownerId: data.owner_id, data });
    } else {
      // Use POST for creates
      createMutation.mutate(data);
    }
  };

  return (
    <Dialog
      open={profile !== undefined}
      onOpenChange={(isOpen) => !isOpen && onClose()}
    >
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>{profile ? 'Edit work profile' : 'Add a work profile'}</DialogTitle>
          <DialogDescription>
            {profile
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
              disabled={!!profile}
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
            onClick={onClose}
          >
            Cancel
          </Button>
          <Button onClick={handleSubmit} disabled={createMutation.isPending || updateMutation.isPending}>
            {createMutation.isPending || updateMutation.isPending ? 'Saving…' : profile ? 'Save' : 'Add profile'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
