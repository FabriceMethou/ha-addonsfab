// Work Hours Calculator Page
import { useState, useEffect } from 'react';
import {
  Info,
} from 'lucide-react';
import {
  Button,
  Card,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../shadcn';
import { workProfilesAPI } from '../../services/api';
import { formatCurrency } from '../../lib/utils';
import { useCurrencies } from "../../hooks/useLists";


import { salaryNote } from "./salaryNote";

/** Work hours › Calculator: what an amount costs in working time. */
export default function CostCalculator({
  profiles,
  displayCurrency,
  onAddProfile,
}: {
  profiles: any[] | undefined;
  displayCurrency: string;
  onAddProfile: () => void;
}) {
  const { data: currenciesData } = useCurrencies();
  const [calculatorAmount, setCalculatorAmount] = useState("");
  const [selectedOwnerId, setSelectedOwnerId] = useState<number | null>(null);
  const [calculationResult, setCalculationResult] = useState<any>(null);
  // Starts in the display currency once the settings are known.
  const [calculatorCurrency, setCalculatorCurrency] = useState(displayCurrency);
  useEffect(() => setCalculatorCurrency(displayCurrency), [displayCurrency]);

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

  return (
    <>
      {profiles && profiles.length > 0 ? (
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
                  {profiles.map((profile: any) => (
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
                      const profile = profiles.find((p: any) => p.owner_id === selectedOwnerId);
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
                      const profile = profiles.find((p: any) => p.owner_id === selectedOwnerId);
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
            onClick={onAddProfile}
          >
            Add a work profile
          </Button>
        </Card>
      )}
    </>
  );
}
