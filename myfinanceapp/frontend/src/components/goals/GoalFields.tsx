import { Link } from "react-router-dom";
import { FormField, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../shadcn";
import { AccountOptions } from "../AccountOptions";
import { type GoalForm } from "./shared";

/** "Expected growth per year": for "In 20 years" only. */
export function GrowthField({
  form,
  setForm,
}: {
  form: GoalForm;
  setForm: (f: GoalForm) => void;
}) {
  return (
    <FormField
      label="Expected growth per year, in % (optional)"
      helperText="Only for the estimate in 20 years. A guess, not a promise: for shares, people often count 4 to 6 % a year; for a savings account, its interest rate. Empty: no growth"
    >
      <Input
        type="number"
        step="0.1"
        value={form.expected_return}
        onChange={(e) => setForm({ ...form, expected_return: e.target.value })}
        placeholder="e.g. 5"
        className="w-32"
      />
    </FormField>
  );
}

/** The fields of a monthly investment (2.45.0). */
export function InvestFields({
  form,
  setForm,
  accounts,
  owners,
}: {
  form: GoalForm;
  setForm: (f: GoalForm) => void;
  accounts: any[];
  owners: any[];
}) {
  if (accounts.length === 0)
    return (
      <p className="text-sm text-foreground-muted">
        No investment account yet: create one on the{" "}
        <Link to="/accounts" className="text-primary underline">
          Accounts
        </Link>{" "}
        page (type "Investment"), then come back.
      </p>
    );
  return (
    <>
      <FormField
        label="Investment account"
        required
        helperText="Where the money is invested. Its purchases count towards the goal"
      >
        <Select
          value={form.account_id || undefined}
          onValueChange={(v) => setForm({ ...form, account_id: v })}
        >
          <SelectTrigger>
            <SelectValue placeholder="Choose the investment account" />
          </SelectTrigger>
          <SelectContent>
            <AccountOptions accounts={accounts} showBalance />
          </SelectContent>
        </Select>
      </FormField>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <FormField
          label="Amount to invest each month"
          required
          helperText="In the account's currency, fees included"
        >
          <Input
            type="number"
            step="0.01"
            value={form.monthly_amount}
            onChange={(e) =>
              setForm({ ...form, monthly_amount: e.target.value })
            }
            placeholder="0.00"
          />
        </FormField>
        <FormField label="Whose goal">
          <Select
            value={form.owner_id}
            onValueChange={(v) => setForm({ ...form, owner_id: v })}
          >
            <SelectTrigger>
              <SelectValue placeholder="Both of you" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="">Both of you</SelectItem>
              {owners.map((o: any) => (
                <SelectItem key={o.id} value={String(o.id)}>
                  {o.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormField>
      </div>
      <label className="flex items-start gap-2 text-sm text-foreground cursor-pointer">
        <input
          type="checkbox"
          checked={form.reminder}
          onChange={(e) => setForm({ ...form, reminder: e.target.checked })}
          className="w-4 h-4 mt-0.5 rounded border-border"
        />
        <span>
          Remind me when the month's amount is not invested
          <span className="block text-xs text-foreground-muted">
            Under the bell (and on Signal, if it is set up), on the day below.
          </span>
        </span>
      </label>
      {form.reminder && (
        <FormField label="On which day of the month" helperText="1 to 28">
          <Input
            type="number"
            min={1}
            max={28}
            value={form.day}
            onChange={(e) => setForm({ ...form, day: e.target.value })}
            className="w-24"
          />
        </FormField>
      )}
      <GrowthField form={form} setForm={setForm} />
    </>
  );
}
