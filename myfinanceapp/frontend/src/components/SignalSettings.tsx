// Signal: the in-app alerts sent to phones through the user's
// signal-cli-rest-api server (see app/signal_notify.py).
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { MessageCircle, Send, ChevronDown, ChevronUp } from "lucide-react";
import { Button, Card, Input, Switch, Badge } from "./shadcn";
import { notificationsAPI } from "../services/api";
import { useToast } from "../contexts/ToastContext";
import { useAuth } from "../contexts/AuthContext";

type Form = { enabled: boolean; url: string; number: string; recipients: string };

const toPayload = (f: Form) => ({
  enabled: f.enabled,
  url: f.url.trim(),
  number: f.number.replace(/\s/g, ""),
  recipients: f.recipients
    .split(/[,;\n]+/)
    .map((r) => r.replace(/\s/g, ""))
    .filter(Boolean),
});

// Always text: FastAPI sends a list of problems for an invalid request, and
// rendering that list would blank the page.
const errorText = (e: any): string => {
  const detail = e?.response?.data?.detail;
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) return detail.map((d: any) => d?.msg ?? String(d)).join("; ");
  return e?.message || "Unknown error";
};

export default function SignalSettings() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const isAdmin = !!user?.is_admin;
  const [form, setForm] = useState<Form>({ enabled: false, url: "", number: "", recipients: "" });
  const [showHelp, setShowHelp] = useState(false);

  const { data } = useQuery({
    queryKey: ["signal-settings"],
    queryFn: async () => (await notificationsAPI.getSignal()).data,
  });

  useEffect(() => {
    if (data) {
      setForm({
        enabled: !!data.enabled,
        url: data.url || "",
        number: data.number || "",
        recipients: (data.recipients || []).join(", "),
      });
    }
  }, [data]);

  const save = useMutation({
    mutationFn: () => notificationsAPI.saveSignal(toPayload(form)),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["signal-settings"] });
      toast.success("Signal settings saved");
    },
    onError: (e: any) => toast.error(errorText(e)),
  });

  const test = useMutation({
    mutationFn: () => notificationsAPI.testSignal({ ...toPayload(form), enabled: false }),
    onSuccess: () => toast.success("Test message sent. Check Signal on the phones."),
    onError: (e: any) => toast.error(errorText(e)),
  });

  const status = data?.last_status;

  return (
    <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
      <div className="flex items-center justify-between mb-1">
        <div className="flex items-center gap-2">
          <MessageCircle className="w-5 h-5 text-primary" />
          <h2 className="text-lg font-semibold text-foreground">Signal</h2>
        </div>
        <Badge variant={data?.enabled ? "success" : "outline"}>
          {data?.enabled ? "On" : "Off"}
        </Badge>
      </div>
      <p className="text-sm text-foreground-muted mb-4">
        The alerts under the bell are also sent to Signal, each one once.
      </p>

      {!isAdmin && (
        <p className="text-sm text-foreground-muted mb-4">
          Only an administrator can change these settings.
        </p>
      )}

      <fieldset disabled={!isAdmin} className="space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="text-sm font-medium text-foreground mb-2 block">Signal server</label>
            <Input
              placeholder="http://truenas.local:8080"
              value={form.url}
              onChange={(e) => setForm({ ...form, url: e.target.value })}
            />
            <p className="text-xs text-foreground-muted mt-1">
              The address of your signal-cli-rest-api
            </p>
          </div>
          <div>
            <label className="text-sm font-medium text-foreground mb-2 block">
              Signal account (sends the messages)
            </label>
            <Input
              placeholder="+4915112345678"
              value={form.number}
              onChange={(e) => setForm({ ...form, number: e.target.value })}
            />
            <p className="text-xs text-foreground-muted mt-1">
              The number linked to the server, with its country code
            </p>
          </div>
        </div>
        <div>
          <label className="text-sm font-medium text-foreground mb-2 block">Send to</label>
          <Input
            placeholder="+4915112345678, +4917698765432"
            value={form.recipients}
            onChange={(e) => setForm({ ...form, recipients: e.target.value })}
          />
          <p className="text-xs text-foreground-muted mt-1">
            Phone numbers or a Signal group (group.…), separated by commas. The account's own
            number can be one of them: its messages arrive in "Note to Self", with a notification.
          </p>
        </div>
        <div className="flex items-center justify-between">
          <div>
            <label className="text-sm font-medium text-foreground">Send alerts to Signal</label>
            <p className="text-xs text-foreground-muted">
              Only alerts from now on; one that cannot be sent is retried for a day
            </p>
          </div>
          <Switch checked={form.enabled} onChange={(enabled: boolean) => setForm({ ...form, enabled })} />
        </div>
      </fieldset>

      {status && (
        <p className={`text-xs mt-4 ${status.ok ? "text-success" : "text-destructive"}`}>
          {status.ok ? "Last sent" : "Last attempt failed"} on{" "}
          {new Date(status.at).toLocaleString()}
          {status.error ? `: ${status.error}` : ""}
        </p>
      )}

      {isAdmin && (
        <div className="flex gap-2 mt-4">
          <Button onClick={() => save.mutate()} disabled={save.isPending} className="flex-1">
            {save.isPending ? "Saving..." : "Save"}
          </Button>
          <Button variant="outline" onClick={() => test.mutate()} disabled={test.isPending}>
            <Send className="w-4 h-4 mr-2" />
            {test.isPending ? "Sending..." : "Send a test"}
          </Button>
        </div>
      )}

      <button
        type="button"
        className="mt-4 text-xs text-primary hover:underline flex items-center gap-1"
        onClick={() => setShowHelp(!showHelp)}
      >
        {showHelp ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
        How to set up the Signal server
      </button>
      {showHelp && (
        <ol className="mt-2 text-xs text-foreground-muted space-y-1 list-decimal pl-5">
          <li>
            Run <code>bbernhard/signal-cli-rest-api</code> (on TrueNAS: a custom app, port 8080,
            environment <code>MODE=native</code>, a storage volume on{" "}
            <code>/home/.local/share/signal-cli</code>).
          </li>
          <li>
            Open <code>http://&lt;server&gt;:8080/v1/qrcodelink?device_name=MyFinance</code> in a
            browser. On your phone: Signal › Settings › Linked devices › + and scan the code.
          </li>
          <li>
            Enter the server address and your number above, then who receives the alerts, and
            press <strong>Send a test</strong>.
          </li>
        </ol>
      )}
    </Card>
  );
}
