// Month close settings (2.48.0), on the Notifications page: which accounts are
// stamped with a bank statement, who ticks "I've added all my lines", and the
// address used in the link of the review sent on Signal (app/month_close.py).
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarCheck } from "lucide-react";
import { Badge, Button, Card, Input, Switch } from "./shadcn";
import { monthCloseAPI } from "../services/api";
import { useToast } from "../contexts/ToastContext";
import { useAuth } from "../contexts/AuthContext";

interface Option { id: number; name: string; type: string; owner: string | null; bank: string | null; default: boolean }

type Form = {
  enabled: boolean; accountIds: number[]; manualIds: number[]; usernames: string[]; appUrl: string;
  reminders: boolean; startDay: string; everyDays: string; pausedUntil: string;
};

const errorText = (e: any): string => {
  const detail = e?.response?.data?.detail;
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) return detail.map((d: any) => d?.msg ?? String(d)).join("; ");
  return e?.message || "Unknown error";
};

const TYPE = { checking: "current account", savings: "savings", cash: "cash", investment: "investment" } as Record<string, string>;

export default function MonthCloseSettings() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const isAdmin = !!user?.is_admin;
  const [form, setForm] = useState<Form>({
    enabled: true, accountIds: [], manualIds: [], usernames: [], appUrl: "",
    reminders: true, startDay: "3", everyDays: "3", pausedUntil: "",
  });

  const { data } = useQuery({
    queryKey: ["month-close-settings"],
    queryFn: async () => (await monthCloseAPI.getSettings()).data,
  });

  useEffect(() => {
    if (data) {
      const accounts: Option[] = data.accounts || [];
      setForm({
        enabled: !!data.enabled,
        accountIds: data.account_ids ?? accounts.filter((a) => a.default).map((a) => a.id),
        manualIds: data.manual_account_ids ?? [],
        usernames: data.usernames ?? data.people ?? [],
        appUrl: data.app_url || window.location.origin,
        reminders: data.reminders !== false,
        startDay: String(data.start_day ?? 3),
        everyDays: String(data.every_days ?? 3),
        pausedUntil: data.paused_until || "",
      });
    }
  }, [data]);

  const save = useMutation({
    mutationFn: () => monthCloseAPI.saveSettings({
      enabled: form.enabled, account_ids: form.accountIds, usernames: form.usernames,
      manual_account_ids: form.manualIds.filter((id) => form.accountIds.includes(id)),
      app_url: form.appUrl.trim(),
      reminders: form.reminders,
      start_day: Number(form.startDay),
      every_days: Number(form.everyDays),
      paused_until: form.pausedUntil || null,
    }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["month-close-settings"] });
      queryClient.invalidateQueries({ queryKey: ["month-close"] });
      toast.success("Month close settings saved");
    },
    onError: (e: any) => toast.error(`Could not save: ${errorText(e)}`),
  });

  const toggle = <T,>(list: T[], item: T) =>
    list.includes(item) ? list.filter((x) => x !== item) : [...list, item];
  const accounts: Option[] = data?.accounts || [];
  const people: string[] = data?.people || [];

  return (
    <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
      <div className="flex items-center justify-between mb-1">
        <div className="flex items-center gap-2">
          <CalendarCheck className="w-5 h-5 text-primary" />
          <h2 className="text-lg font-semibold text-foreground">Month close</h2>
        </div>
        <Badge variant={data?.enabled ? "success" : "outline"}>{data?.enabled ? "On" : "Off"}</Badge>
      </div>
      <p className="text-sm text-foreground-muted mb-4">
        A card on the dashboard to close last month together: every account below checked, and
        each person's lines added. When everything is ticked, the month's review is sent on Signal.
      </p>

      {!isAdmin && (
        <p className="text-sm text-foreground-muted mb-4">Only an administrator can change these settings.</p>
      )}

      <fieldset disabled={!isAdmin} className="space-y-5">
        <div className="flex items-center justify-between">
          <label htmlFor="month-close-on" className="text-sm font-medium text-foreground">Close each month (card, reminders and review)</label>
          <Switch id="month-close-on" checked={form.enabled} onChange={(enabled: boolean) => setForm({ ...form, enabled })} />
        </div>

        <div>
          <div className="text-sm font-medium text-foreground mb-1">Accounts to check</div>
          <p className="text-xs text-foreground-muted mb-2">
            <strong className="font-semibold">With its bank statement</strong>: done once "Mark as checked" on Import bank
            statement agrees with the bank up to the month's last day.{" "}
            <strong className="font-semibold">By hand</strong>: for an account whose statement does not end with the month
            (a credit card paid in one go early the next month); done once someone presses "I've checked it" on
            the dashboard. Leave out accounts you do not check, like cash.
          </p>
          {accounts.length === 0 ? (
            <p className="text-sm text-foreground-muted">No account yet: create one on the Accounts page.</p>
          ) : (
            <ul className="flex flex-col gap-1 max-w-2xl">
              {accounts.map((a) => (
                <li key={a.id} className="flex items-center gap-3 min-h-10">
                  <label className="flex flex-1 min-w-0 items-center gap-3 text-sm text-foreground cursor-pointer">
                    <input type="checkbox" className="h-4 w-4 accent-primary"
                           checked={form.accountIds.includes(a.id)}
                           onChange={() => setForm({ ...form, accountIds: toggle(form.accountIds, a.id) })} />
                    <span className="truncate">
                      {a.name}
                      <span className="text-foreground-subtle"> · {[a.owner, TYPE[a.type] || a.type].filter(Boolean).join(", ")}</span>
                    </span>
                  </label>
                  {form.accountIds.includes(a.id) && (
                    <select
                      aria-label={`How ${a.name} is checked`}
                      className="h-10 rounded-lg border border-border bg-card px-2 text-sm text-foreground"
                      value={form.manualIds.includes(a.id) ? "hand" : "statement"}
                      onChange={(e) => setForm({
                        ...form,
                        manualIds: e.target.value === "hand"
                          ? [...form.manualIds.filter((id) => id !== a.id), a.id]
                          : form.manualIds.filter((id) => id !== a.id),
                      })}
                    >
                      <option value="statement">With its bank statement</option>
                      <option value="hand">By hand</option>
                    </select>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>

        <div>
          <div className="text-sm font-medium text-foreground mb-1">Who ticks "I've added all my lines"</div>
          <ul className="flex flex-wrap gap-x-6">
            {people.map((name) => (
              <li key={name}>
                <label className="flex items-center gap-3 min-h-10 text-sm text-foreground cursor-pointer">
                  <input type="checkbox" className="h-4 w-4 accent-primary"
                         checked={form.usernames.includes(name)}
                         onChange={() => setForm({ ...form, usernames: toggle(form.usernames, name) })} />
                  {name}
                </label>
              </li>
            ))}
          </ul>
        </div>

        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <label htmlFor="month-close-reminders" className="text-sm font-medium text-foreground">Send reminders</label>
              <p className="text-xs text-foreground-muted">
                Under the bell and on Signal, saying what is left, until the month is closed.
                Off: the card and the review still work.
              </p>
            </div>
            <Switch id="month-close-reminders" checked={form.reminders}
                    onChange={(reminders: boolean) => setForm({ ...form, reminders })} />
          </div>
          {form.reminders && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label htmlFor="month-close-start" className="text-sm font-medium text-foreground mb-2 block">
                  First reminder on day
                </label>
                <Input id="month-close-start" type="number" min={1} max={28} value={form.startDay}
                       onChange={(e) => setForm({ ...form, startDay: e.target.value })} />
                <p className="text-xs text-foreground-muted mt-1">Of the month, from 1 to 28</p>
              </div>
              <div>
                <label htmlFor="month-close-every" className="text-sm font-medium text-foreground mb-2 block">
                  Then every
                </label>
                <Input id="month-close-every" type="number" min={1} max={14} value={form.everyDays}
                       onChange={(e) => setForm({ ...form, everyDays: e.target.value })} />
                <p className="text-xs text-foreground-muted mt-1">Days, from 1 to 14</p>
              </div>
              <div>
                <label htmlFor="month-close-pause" className="text-sm font-medium text-foreground mb-2 block">
                  Pause until
                </label>
                <div className="flex gap-2">
                  <Input id="month-close-pause" type="date" value={form.pausedUntil}
                         onChange={(e) => setForm({ ...form, pausedUntil: e.target.value })} />
                  {form.pausedUntil && (
                    <Button variant="outline" onClick={() => setForm({ ...form, pausedUntil: "" })}>
                      Resume
                    </Button>
                  )}
                </div>
                <p className="text-xs text-foreground-muted mt-1">
                  No reminder up to this day, included. Empty: not paused
                </p>
              </div>
            </div>
          )}
        </div>

        <div>
          <label htmlFor="month-close-url" className="text-sm font-medium text-foreground mb-2 block">
            Address of MyFinance
          </label>
          <Input id="month-close-url" placeholder="https://finance.example.org" value={form.appUrl}
                 onChange={(e) => setForm({ ...form, appUrl: e.target.value })} />
          <p className="text-xs text-foreground-muted mt-1">
            The address you open MyFinance at, for the link to the review in the Signal message
          </p>
        </div>
      </fieldset>

      {isAdmin && (
        <Button onClick={() => save.mutate()} disabled={save.isPending} className="w-full mt-5">
          {save.isPending ? "Saving..." : "Save"}
        </Button>
      )}
    </Card>
  );
}
