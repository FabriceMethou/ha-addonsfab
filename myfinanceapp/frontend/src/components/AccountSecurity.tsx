// Your own sign-in: changing the password, ending every session, and the phone
// keys. A password change ends every other session (the server moves the
// token version on) and hands this one fresh tokens; "Log out everywhere"
// ends this one too. Phone keys are read-only, created by the phone app when
// it is signed in, and stay valid until revoked here.
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { Lock, LogOut, Save, Smartphone } from "lucide-react";
import {
  Button,
  Card,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Switch,
} from "./shadcn";
import { authAPI } from "../services/api";
import { useAuth } from "../contexts/AuthContext";
import { useToast } from "../contexts/ToastContext";

interface DeviceKey {
  id: number;
  name: string;
  key_prefix: string;
  created_at: string;
  last_used_at: string | null;
  username: string;
}

const errorDetail = (error: any) => {
  const detail = error.response?.data?.detail;
  if (Array.isArray(detail)) return detail.map((d: any) => d.msg).join(", ");
  return detail || error.message || "Unknown error";
};

// Stored as UTC by the database.
const when = (stamp: string | null) =>
  stamp ? format(new Date(`${stamp.replace(" ", "T")}Z`), "d MMM yyyy, HH:mm") : "never";

/** "Also disconnect the phones": the keys survive a password change unless asked. */
function RevokePhones({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <div className="flex items-start gap-3">
      <Switch id="revoke-phones" checked={checked} onChange={onChange} />
      <label htmlFor="revoke-phones" className="text-sm text-foreground-muted">
        Also disconnect the phones (revoke their access keys). Do this if your
        password may have been seen by someone else.
      </label>
    </div>
  );
}

export function ChangePasswordCard() {
  const toast = useToast();
  const { applySession, mustChangePassword } = useAuth();
  const queryClient = useQueryClient();
  const [form, setForm] = useState({ old: "", new: "", confirm: "" });
  const [revokePhones, setRevokePhones] = useState(false);

  const mutation = useMutation({
    mutationFn: () => authAPI.changePassword(form.old, form.new, revokePhones),
    onSuccess: (response) => {
      applySession(response.data);
      queryClient.invalidateQueries({ queryKey: ["device-keys"] });
      setForm({ old: "", new: "", confirm: "" });
      setRevokePhones(false);
      toast.success("Password changed. Other sessions are signed out.");
    },
    onError: (error: any) => toast.error(`Password not changed: ${errorDetail(error)}`),
  });

  const submit = () => {
    if (!form.old || !form.new) return toast.error("Fill in both passwords");
    if (form.new !== form.confirm) return toast.error("The new passwords do not match");
    mutation.mutate();
  };

  return (
    <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
      <div className="flex items-center gap-2 mb-1">
        <Lock className="w-5 h-5 text-primary" />
        <h2 className="text-lg font-semibold text-foreground">Change Password</h2>
      </div>
      {mustChangePassword && (
        <p className="text-sm text-warning mb-2">
          Choose a new password before using the app.
        </p>
      )}
      <p className="text-xs text-foreground-muted mb-4">
        Every other session is signed out; this one stays.
      </p>
      <div className="space-y-4">
        <div>
          <label htmlFor="current-password" className="text-sm font-medium text-foreground mb-2 block">
            Current Password
          </label>
          <Input
            id="current-password"
            type="password"
            autoComplete="current-password"
            value={form.old}
            onChange={(e) => setForm({ ...form, old: e.target.value })}
          />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="new-password" className="text-sm font-medium text-foreground mb-2 block">
              New Password
            </label>
            <Input
              id="new-password"
              type="password"
              autoComplete="new-password"
              value={form.new}
              onChange={(e) => setForm({ ...form, new: e.target.value })}
            />
          </div>
          <div>
            <label htmlFor="confirm-password" className="text-sm font-medium text-foreground mb-2 block">
              Confirm New Password
            </label>
            <Input
              id="confirm-password"
              type="password"
              autoComplete="new-password"
              value={form.confirm}
              onChange={(e) => setForm({ ...form, confirm: e.target.value })}
            />
          </div>
        </div>
        <RevokePhones checked={revokePhones} onChange={setRevokePhones} />
        <Button onClick={submit} loading={mutation.isPending}>
          <Save className="w-4 h-4 mr-2" />
          Change Password
        </Button>
      </div>
    </Card>
  );
}

export function SessionsCard() {
  const toast = useToast();
  const { logout } = useAuth();
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const [revokePhones, setRevokePhones] = useState(false);

  const { data: keys = [] } = useQuery<DeviceKey[]>({
    queryKey: ["device-keys"],
    queryFn: async () => (await authAPI.listDeviceKeys()).data.keys,
  });

  const logoutAll = useMutation({
    mutationFn: () => authAPI.logoutEverywhere(revokePhones),
    onSuccess: () => {
      // This session ended with the others.
      logout();
      window.location.href = "/login";
    },
    onError: (error: any) => toast.error(`Could not sign out: ${errorDetail(error)}`),
  });

  const revoke = useMutation({
    mutationFn: (id: number) => authAPI.revokeDeviceKey(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["device-keys"] });
      toast.success("Phone disconnected");
    },
    onError: (error: any) => toast.error(`Could not disconnect: ${errorDetail(error)}`),
  });

  return (
    <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <LogOut className="w-5 h-5 text-primary" />
            <h2 className="text-lg font-semibold text-foreground">Sessions</h2>
          </div>
          <p className="text-sm text-foreground-muted">
            A session lasts at most 30 days. Signing out everywhere ends every
            browser session, this one included.
          </p>
        </div>
        <Button variant="outline" onClick={() => setConfirming(true)}>
          <LogOut className="w-4 h-4 mr-2" />
          Log out everywhere
        </Button>
      </div>

      <div className="mt-6 pt-4 border-t border-border">
        <div className="flex items-center gap-2 mb-1">
          <Smartphone className="w-5 h-5 text-primary" />
          <h3 className="font-semibold text-foreground">Phone access</h3>
        </div>
        <p className="text-sm text-foreground-muted mb-3">
          The phone app gets its own key when you sign in from it once. A key
          can only read, never change anything, and stays valid until you
          disconnect it here or from the phone.
        </p>
        {keys.length === 0 ? (
          <p className="text-sm text-foreground-muted">No phone connected.</p>
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border">
            {keys.map((key) => (
              <li key={key.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="font-medium text-foreground">
                    {key.name}
                    <span className="ml-2 text-xs font-normal text-foreground-muted">
                      {key.username}
                    </span>
                  </p>
                  <p className="text-xs text-foreground-muted">
                    Connected {when(key.created_at)} · last used {when(key.last_used_at)}
                  </p>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  className="text-error border-error hover:bg-error/10"
                  loading={revoke.isPending && revoke.variables === key.id}
                  onClick={() => revoke.mutate(key.id)}
                >
                  Disconnect
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <Dialog open={confirming} onOpenChange={(open) => !open && setConfirming(false)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Log out everywhere</DialogTitle>
            <DialogDescription>
              Every browser signed in to your account is signed out, this one
              included. You will sign in again with your password.
            </DialogDescription>
          </DialogHeader>
          <RevokePhones checked={revokePhones} onChange={setRevokePhones} />
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirming(false)}>
              Cancel
            </Button>
            <Button loading={logoutAll.isPending} onClick={() => logoutAll.mutate()}>
              Log out everywhere
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
