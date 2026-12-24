// The payment-app notifications the phone app collected (Google and Samsung
// Wallet, Trade Republic), shown as they came. The payments among them are
// reviewed on Phone payments before they become lines.
import { Link } from "react-router-dom";
import { format } from "date-fns";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { Button, Card } from "./shadcn";
import { captureAPI } from "../services/api";
import { useToast } from "../contexts/ToastContext";
import { useAuth } from "../contexts/AuthContext";

const when = (utc: string) => format(new Date(utc.replace(" ", "T") + "Z"), "d MMM yyyy, HH:mm");

export default function CollectedNotifications() {
  const { user } = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [confirmClear, setConfirmClear] = useState(false);
  const isAdmin = !!user?.is_admin;

  const { data } = useQuery({
    queryKey: ["captured-notifications"],
    queryFn: async () => (await captureAPI.list()).data.notifications,
    enabled: isAdmin,
    refetchInterval: 60 * 1000,
  });

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["captured-notifications"] });
  const removeOne = useMutation({
    mutationFn: (id: number) => captureAPI.remove(id),
    onSuccess: refresh,
  });
  const clear = useMutation({
    mutationFn: () => captureAPI.clear(),
    onSuccess: () => {
      setConfirmClear(false);
      refresh();
      toast.success("Collected notifications deleted");
    },
  });

  if (!isAdmin) return null;
  const items: any[] = data || [];

  return (
    <Card className="p-5 rounded-xl border border-border bg-card/70">
      <div className="flex items-center justify-between mb-1">
        <h2 className="text-lg font-semibold text-foreground">Payments seen by the phones</h2>
        <span className="text-sm text-foreground-muted tabular-nums">{items.length}</span>
      </div>
      <p className="text-sm text-foreground-muted mb-4">
        The notifications of Google Wallet, Samsung Wallet and Trade Republic, as the phone app
        received them. The payments among them wait on{" "}
        <Link to="/phone-payments" className="text-primary hover:underline">Phone payments</Link>:
        none is added until you accept it. Turn it on in the phone app's settings.
      </p>

      {items.length === 0 ? (
        <p className="text-sm text-foreground-muted">Nothing collected yet.</p>
      ) : (
        <div className="divide-y divide-border border border-border rounded-lg max-h-[28rem] overflow-y-auto">
          {items.map((n) => (
            <div key={n.id} className="p-3 flex items-start gap-3">
              <div className="flex-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-xs text-foreground-muted mb-1">
                  <span className="font-medium text-foreground">{n.app}</span>
                  <span>{when(n.posted_at)}</span>
                  <span>· {n.username}</span>
                </div>
                {n.title && <p className="text-sm font-medium text-foreground">{n.title}</p>}
                {n.text && <p className="text-sm text-foreground">{n.text}</p>}
                {n.big_text && n.big_text !== n.text && (
                  <p className="text-xs text-foreground-muted whitespace-pre-line mt-1">{n.big_text}</p>
                )}
                {n.sub_text && <p className="text-xs text-foreground-muted mt-1">{n.sub_text}</p>}
              </div>
              <button
                type="button"
                className="p-1 text-foreground-muted hover:text-destructive"
                aria-label="Delete"
                onClick={() => removeOne.mutate(n.id)}
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      )}

      {items.length > 0 && (
        <div className="flex justify-end gap-2 mt-3">
          {confirmClear ? (
            <>
              <Button variant="outline" size="sm" onClick={() => setConfirmClear(false)}>
                Cancel
              </Button>
              <Button variant="destructive" size="sm" onClick={() => clear.mutate()} disabled={clear.isPending}>
                Delete all {items.length}
              </Button>
            </>
          ) : (
            <Button variant="outline" size="sm" onClick={() => setConfirmClear(true)}>
              Delete all
            </Button>
          )}
        </div>
      )}
    </Card>
  );
}
