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

type Form = { enabled: boolean; accountIds: number[]; usernames: string[]; appUrl: string };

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
  const [form, setForm] = useState<Form>({ enabled: true, accountIds: [], usernames: [], appUrl: "" });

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
        usernames: data.usernames ?? data.people ?? [],
        appUrl: data.app_url || window.location.origin,
      });
    }
  }, [data]);

  const save = useMutation({
    mutationFn: () => monthCloseAPI.saveSettings({
      enabled: form.enabled, account_ids: form.accountIds, usernames: form.usernames,
      app_url: form.appUrl.trim(),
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
        From the 3rd of each month, and every 3 days until it is done, a reminder to close last
        month: every account below checked with its bank statement, and each person's lines added.
        When everything is ticked on the dashboard, the month's review is sent on Signal.
      </p>

      {!isAdmin && (
        <p className="text-sm text-foreground-muted mb-4">Only an administrator can change these settings.</p>
      )}

      <fieldset disabled={!isAdmin} className="space-y-5">
        <div className="flex items-center justify-between">
          <label htmlFor="month-close-on" className="text-sm font-medium text-foreground">Remind us to close each month</label>
          <Switch id="month-close-on" checked={form.enabled} onChange={(enabled: boolean) => setForm({ ...form, enabled })} />
        </div>

        <div>
          <div className="text-sm font-medium text-foreground mb-1">Accounts to check with a bank statement</div>
          <p className="text-xs text-foreground-muted mb-2">
            Each one is done once "Mark as checked" on Import bank statement agrees with the bank
            up to the month's last day. Leave out accounts without a statement, like cash.
          </p>
          {accounts.length === 0 ? (
            <p className="text-sm text-foreground-muted">No account yet: create one on the Accounts page.</p>
          ) : (
            <ul className="grid grid-cols-1 md:grid-cols-2 gap-1">
              {accounts.map((a) => (
                <li key={a.id}>
                  <label className="flex items-center gap-3 min-h-10 text-sm text-foreground cursor-pointer">
                    <input type="checkbox" className="h-4 w-4 accent-primary"
                           checked={form.accountIds.includes(a.id)}
                           onChange={() => setForm({ ...form, accountIds: toggle(form.accountIds, a.id) })} />
                    <span className="truncate">
                      {a.name}
                      <span className="text-foreground-subtle"> · {[a.owner, TYPE[a.type] || a.type].filter(Boolean).join(", ")}</span>
                    </span>
                  </label>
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
