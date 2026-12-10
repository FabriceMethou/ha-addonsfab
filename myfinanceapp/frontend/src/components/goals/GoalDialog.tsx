import { PiggyBank, TrendingUp } from "lucide-react";
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, FormField, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Textarea } from "../shadcn";
import { AccountOptions } from "../AccountOptions";
import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { envelopesAPI, settingsAPI } from "../../services/api";
import { useToast } from "../../contexts/ToastContext";
import { useAccounts, useCurrencies, useOwners } from "../../hooks/useLists";
import { emptyGoalForm, errorText, useAccountsIn, useRefreshGoals, type Goal, type GoalForm } from "./shared";
import { GrowthField, InvestFields } from "../goals/GoalFields";

/** The window that creates or edits a savings goal or a monthly investment.
 * `goal`: undefined while closed, null for a new one, else the one to edit. */
export default function GoalDialog({
  goal,
  onClose,
}: {
  goal: Goal | null | undefined;
  onClose: () => void;
}) {
  const toast = useToast();
  const refresh = useRefreshGoals();
  const accountsIn = useAccountsIn();
  const { data: accounts } = useAccounts();
  const { data: owners } = useOwners();
  const { data: currencies } = useCurrencies();
  const { data: settings } = useQuery({
    queryKey: ["settings"],
    queryFn: async () => (await settingsAPI.getAll()).data.settings || {},
  });
  const displayCurrency = settings?.display_currency || "EUR";
  const investmentAccounts = (accounts || []).filter(
    (a: any) => a.account_type === "investment",
  );
  const [goalForm, setGoalForm] = useState<GoalForm>(emptyGoalForm(displayCurrency));
  // Each opening starts from the goal being edited, or an empty form.
  useEffect(() => {
    if (goal === undefined) return;
    setGoalForm(
      goal
        ? {
        kind: goal.kind || "save",
        name: goal.name,
        target_amount: goal.target_amount ? String(goal.target_amount) : "",
        current_amount: "",
        deadline: goal.deadline || "",
        owner_id: goal.owner_id ? String(goal.owner_id) : "",
        currency: goal.currency,
        monthly_amount: goal.monthly_amount ? String(goal.monthly_amount) : "",
        auto_put_aside: !!goal.auto_put_aside,
        reminder: !!goal.reminder,
        day: String(goal.day || 1),
        account_id: goal.account_id ? String(goal.account_id) : "",
        description: goal.description || "",
        color: goal.color || "#4ECDC4",
        expected_return:
          goal.expected_return != null ? String(goal.expected_return) : "",
      }
        : emptyGoalForm(displayCurrency),
    );
  }, [goal, displayCurrency]);

  const saveGoal = useMutation({
    mutationFn: ({
      id,
      data,
    }: {
      id?: number;
      data: Record<string, unknown>;
    }) => (id ? envelopesAPI.update(id, data) : envelopesAPI.create(data)),
    onSuccess: (_r, vars) => {
      refresh();
      onClose();
      toast.success(vars.id ? "Savings goal saved" : "Savings goal created");
    },
    onError: (e: any) => toast.error(`Could not save: ${errorText(e)}`),
  });
  const submitGoal = () => {
    const f = goalForm;
    const invest = f.kind === "invest";
    const data: Record<string, unknown> = {
      name: f.name.trim(),
      kind: f.kind,
      // Empty: no amount to reach, the goal keeps going.
      target_amount: invest ? 0 : parseFloat(f.target_amount) || 0,
      deadline: invest ? null : f.deadline || null,
      owner_id: f.owner_id ? Number(f.owner_id) : null,
      currency: f.currency,
      monthly_amount: f.monthly_amount ? parseFloat(f.monthly_amount) : null,
      auto_put_aside: !invest && f.auto_put_aside,
      reminder: f.reminder && (invest || !f.auto_put_aside),
      day: Number(f.day) || 1,
      account_id: f.account_id ? Number(f.account_id) : null,
      description: f.description,
      color: f.color,
      expected_return:
        f.expected_return.trim() === "" ? null : parseFloat(f.expected_return),
    };
    if (invest)
      // Its amounts are those of the account it follows.
      data.currency =
        accounts?.find((a: any) => String(a.id) === f.account_id)?.currency ||
        f.currency;
    if (!invest && !goal && f.current_amount)
      data.current_amount = parseFloat(f.current_amount);
    saveGoal.mutate({ id: goal?.id, data });
  };
  const noTarget = !(parseFloat(goalForm.target_amount) > 0);
  const growth = parseFloat(goalForm.expected_return);
  const goalFormError = !goalForm.name.trim()
    ? "Give the goal a name"
    : goalForm.expected_return.trim() !== "" && !(growth >= -50 && growth <= 50)
      ? "The yearly growth must be between -50 % and 50 %"
      : goalForm.kind === "invest"
        ? !goalForm.account_id
          ? "Choose the investment account"
          : !(parseFloat(goalForm.monthly_amount) > 0)
            ? "Enter how much you want to invest each month"
            : null
        : parseFloat(goalForm.target_amount) < 0
          ? "The amount to save cannot be negative"
          : noTarget && !(parseFloat(goalForm.monthly_amount) > 0)
            ? "Enter the amount you want to save, or how much to put aside each month"
            : goalForm.auto_put_aside &&
                !goalForm.monthly_amount &&
                !goalForm.deadline
              ? "To put money aside automatically, enter a monthly amount or a date"
              : goalForm.auto_put_aside && !goalForm.account_id
                ? "Choose the account the money is put aside on"
                : null;

  return (
    <>
      {/* New / edit goal */}
      <Dialog
        open={goal !== undefined}
        onOpenChange={(o) => !o && onClose()}
      >
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>
              {goal
                ? `Edit "${goal.name}"`
                : goalForm.kind === "invest"
                  ? "New monthly investment"
                  : "New savings goal"}
            </DialogTitle>
            <DialogDescription>
              {goalForm.kind === "invest"
                ? "An amount you invest every month, in one investment account."
                : "Something you save for, how much, and by when."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2 max-h-[65vh] overflow-y-auto pr-1">
            {!goal && (
              <div
                role="radiogroup"
                aria-label="Kind of goal"
                className="grid grid-cols-1 sm:grid-cols-2 gap-2"
              >
                {(
                  [
                    [
                      "save",
                      PiggyBank,
                      "Save money",
                      "Put money aside on an account, for something or to keep going",
                    ],
                    [
                      "invest",
                      TrendingUp,
                      "Invest each month",
                      "An amount that goes into an investment account every month",
                    ],
                  ] as const
                ).map(([kind, Icon, title, hint]) => (
                  <button
                    key={kind}
                    type="button"
                    role="radio"
                    aria-checked={goalForm.kind === kind}
                    onClick={() =>
                      goalForm.kind !== kind &&
                      setGoalForm({
                        ...emptyGoalForm(displayCurrency, kind),
                        name: goalForm.name,
                      })
                    }
                    className={`text-left rounded-lg border p-3 min-h-[40px] ${
                      goalForm.kind === kind
                        ? "border-primary bg-primary/10"
                        : "border-border hover:bg-surface-hover"
                    }`}
                  >
                    <span className="flex items-center gap-2 text-sm font-semibold text-foreground">
                      <Icon className="h-4 w-4" /> {title}
                    </span>
                    <span className="block text-xs text-foreground-muted mt-1">
                      {hint}
                    </span>
                  </button>
                ))}
              </div>
            )}
            <FormField
              label="Name"
              required
              helperText={
                goalForm.kind === "invest"
                  ? "What this money is for"
                  : "What you are saving for"
              }
            >
              <Input
                value={goalForm.name}
                onChange={(e) =>
                  setGoalForm({ ...goalForm, name: e.target.value })
                }
                placeholder={
                  goalForm.kind === "invest"
                    ? "e.g. World fund every month"
                    : "e.g. Summer holidays, New car"
                }
              />
            </FormField>
            {goalForm.kind === "invest" ? (
              <InvestFields
                form={goalForm}
                setForm={setGoalForm}
                accounts={investmentAccounts}
                owners={owners || []}
              />
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <FormField
                    label="Amount to save (optional)"
                    helperText="The total you want to reach. Leave empty to keep saving with no end"
                  >
                    <Input
                      type="number"
                      step="0.01"
                      value={goalForm.target_amount}
                      onChange={(e) =>
                        setGoalForm({
                          ...goalForm,
                          target_amount: e.target.value,
                        })
                      }
                      placeholder="0.00"
                    />
                  </FormField>
                  <FormField
                    label="By when (optional)"
                    helperText={
                      noTarget
                        ? "Only with an amount to save"
                        : "With a date, the app says what to put aside each month"
                    }
                  >
                    <Input
                      type="date"
                      disabled={noTarget}
                      value={noTarget ? "" : goalForm.deadline}
                      onChange={(e) =>
                        setGoalForm({ ...goalForm, deadline: e.target.value })
                      }
                    />
                  </FormField>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <FormField label="Whose goal">
                    <Select
                      value={goalForm.owner_id}
                      onValueChange={(v) =>
                        setGoalForm({ ...goalForm, owner_id: v })
                      }
                    >
                      <SelectTrigger>
                        <SelectValue placeholder="Both of you" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="">Both of you</SelectItem>
                        {owners?.map((o: any) => (
                          <SelectItem key={o.id} value={String(o.id)}>
                            {o.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </FormField>
                  <FormField
                    label="Currency"
                    helperText="That of the accounts the money is kept on"
                  >
                    <Select
                      value={goalForm.currency}
                      onValueChange={(v) =>
                        setGoalForm({
                          ...goalForm,
                          currency: v,
                          account_id: "",
                        })
                      }
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {(currencies || [{ code: goalForm.currency }]).map(
                          (c: any) => (
                            <SelectItem key={c.code} value={c.code}>
                              {c.code}
                            </SelectItem>
                          ),
                        )}
                      </SelectContent>
                    </Select>
                  </FormField>
                </div>
                <FormField
                  label="Account the money is kept on"
                  helperText="Where you put the money aside. Each time, you can choose another one"
                >
                  <Select
                    value={goalForm.account_id}
                    onValueChange={(v) =>
                      setGoalForm({ ...goalForm, account_id: v })
                    }
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Choose an account" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="">No account in particular</SelectItem>
                      <AccountOptions
                        accounts={accountsIn(goalForm.currency)}
                        showBalance
                      />
                    </SelectContent>
                  </Select>
                </FormField>
                {!goal && (
                  <FormField
                    label="Already saved (optional)"
                    helperText="Money already set aside for this goal, on the account above"
                  >
                    <Input
                      type="number"
                      step="0.01"
                      value={goalForm.current_amount}
                      onChange={(e) =>
                        setGoalForm({
                          ...goalForm,
                          current_amount: e.target.value,
                        })
                      }
                      placeholder="0.00"
                    />
                  </FormField>
                )}

                <div className="rounded-lg border border-border p-4 space-y-3">
                  <p className="text-sm font-semibold text-foreground">
                    Each month
                  </p>
                  <FormField
                    label={
                      noTarget
                        ? "Amount to put aside each month"
                        : "Amount to put aside each month (optional)"
                    }
                    required={noTarget}
                    helperText={
                      noTarget
                        ? "With no amount to reach, the goal is this much every month"
                        : goalForm.deadline
                          ? "Leave empty: what is left is spread over the months until the date"
                          : "Without a date, say how much you want to put aside each month"
                    }
                  >
                    <Input
                      type="number"
                      step="0.01"
                      value={goalForm.monthly_amount}
                      onChange={(e) =>
                        setGoalForm({
                          ...goalForm,
                          monthly_amount: e.target.value,
                        })
                      }
                      placeholder="0.00"
                    />
                  </FormField>
                  <label className="flex items-start gap-2 text-sm text-foreground cursor-pointer">
                    <input
                      type="checkbox"
                      checked={goalForm.auto_put_aside}
                      onChange={(e) =>
                        setGoalForm({
                          ...goalForm,
                          auto_put_aside: e.target.checked,
                        })
                      }
                      className="w-4 h-4 mt-0.5 rounded border-border"
                    />
                    <span>
                      Put it aside automatically each month
                      <span className="block text-xs text-foreground-muted">
                        On the day below, the app notes the month's amount as
                        put aside on the account above (no money moves: it stays
                        where it is).
                      </span>
                    </span>
                  </label>
                  <label className="flex items-start gap-2 text-sm text-foreground cursor-pointer">
                    <input
                      type="checkbox"
                      checked={goalForm.reminder && !goalForm.auto_put_aside}
                      disabled={goalForm.auto_put_aside}
                      onChange={(e) =>
                        setGoalForm({ ...goalForm, reminder: e.target.checked })
                      }
                      className="w-4 h-4 mt-0.5 rounded border-border"
                    />
                    <span>
                      Remind me when the month's amount is not put aside
                      <span className="block text-xs text-foreground-muted">
                        Under the bell (and on Signal, if it is set up), on the
                        day below.
                      </span>
                    </span>
                  </label>
                  {(goalForm.auto_put_aside || goalForm.reminder) && (
                    <FormField
                      label="On which day of the month"
                      helperText="1 to 28"
                    >
                      <Input
                        type="number"
                        min={1}
                        max={28}
                        value={goalForm.day}
                        onChange={(e) =>
                          setGoalForm({ ...goalForm, day: e.target.value })
                        }
                        className="w-24"
                      />
                    </FormField>
                  )}
                </div>
                {noTarget && (
                  <GrowthField form={goalForm} setForm={setGoalForm} />
                )}
              </>
            )}

            <FormField label="Note (optional)">
              <Textarea
                value={goalForm.description}
                onChange={(e) =>
                  setGoalForm({ ...goalForm, description: e.target.value })
                }
                placeholder="What it is for, where you want to go…"
                rows={2}
              />
            </FormField>
            <FormField label="Colour">
              <input
                type="color"
                value={goalForm.color}
                onChange={(e) =>
                  setGoalForm({ ...goalForm, color: e.target.value })
                }
                className="w-10 h-10 rounded cursor-pointer border border-border"
                aria-label="Colour of the goal"
              />
            </FormField>
          </div>
          {goalFormError && (
            <p className="text-xs text-foreground-muted">{goalFormError}</p>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button
              onClick={submitGoal}
              disabled={!!goalFormError || saveGoal.isPending}
            >
              {goal ? "Save" : "Create the goal"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
