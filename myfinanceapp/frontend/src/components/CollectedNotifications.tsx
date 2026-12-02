// The payment-app notifications the phone app collected (Google and Samsung
// Wallet, Trade Republic), shown as they came. Step 1: they are only kept,
// so their real wording can be read before they become lines.
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Smartphone, Trash2 } from "lucide-react";
import { Badge, Button, Card } from "./shadcn";
import { captureAPI } from "../services/api";
import { useToast } from "../contexts/ToastContext";
import { useAuth } from "../contexts/AuthContext";

const when = (utc: string) => new Date(utc.replace(" ", "T") + "Z").toLocaleString();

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
    <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
      <div className="flex items-center justify-between mb-1">
        <div className="flex items-center gap-2">
          <Smartphone className="w-5 h-5 text-primary" />
          <h2 className="text-lg font-semibold text-foreground">Payments seen by the phones</h2>
        </div>
        <Badge variant="outline">{items.length}</Badge>
      </div>
      <p className="text-sm text-foreground-muted mb-4">
        The notifications of Google Wallet, Samsung Wallet and Trade Republic, as the phone app
        received them. They are only collected for now, to learn their wording: no line is
        added from them yet. Turn it on in the phone app's settings.
      </p>

      {items.length === 0 ? (
        <p className="text-sm text-foreground-muted">Nothing collected yet.</p>
      ) : (
        <div className="divide-y divide-border border border-border rounded-lg max-h-[28rem] overflow-y-auto">
          {items.map((n) => (
            <div key={n.id} className="p-3 flex items-start gap-3">
              <div className="flex-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-xs text-foreground-muted mb-1">
                  <Badge variant="secondary" size="sm">{n.app}</Badge>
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
