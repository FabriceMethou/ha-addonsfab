import { Button } from "../shadcn";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { authAPI } from "../../services/api";
import { useToast } from "../../contexts/ToastContext";
import { errorText } from "./shared";
import { useAuth } from "../../contexts/AuthContext";
import ConfirmDialog from "../ConfirmDialog";
import MfaSetupDialog from "./MfaSetupDialog";

/** Two-factor sign-in for the person signed in: turn it on or off. */
export default function TwoFactorTab() {
  const { user } = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [setup, setSetup] = useState<{ secret: string; qr_code: string } | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [disableMfaConfirm, setDisableMfaConfirm] = useState(false);
  const setupMFAMutation = useMutation({
    mutationFn: () => authAPI.setupMFA(),
    onSuccess: (response) => setSetup(response.data),
    onError: (error: any) => {
      console.error("Failed to setup MFA:", error);
      toast.error(`Failed to setup MFA: ${errorText(error)}`);
    },
  });
  const disableMFAMutation = useMutation({
    mutationFn: () => authAPI.disableMFA(),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["current-user"] });
      setDisableMfaConfirm(false);
      toast.success("MFA disabled successfully");
    },
    onError: (error: any) => {
      console.error("Failed to disable MFA:", error);
      toast.error(`Failed to disable MFA: ${errorText(error)}`);
    },
  });

  return (
    <>
      <h2 className="text-lg font-semibold text-foreground mb-1">Two-factor sign-in</h2>

      {setupMFAMutation.isSuccess && (
        <div className="mb-4 p-4 rounded-lg bg-success/10 border border-success/20">
          <p className="text-success">
            Scan the QR code with your authenticator app.
          </p>
        </div>
      )}

      {enabled && (
        <div className="mb-4 p-4 rounded-lg bg-success/10 border border-success/20">
          <p className="text-success">
            Two-factor sign-in is on for your account.
          </p>
        </div>
      )}

      {disableMFAMutation.isSuccess && (
        <div className="mb-4 p-4 rounded-lg bg-warning/10 border border-warning/20">
          <p className="text-warning">
            Two-factor sign-in is off.
          </p>
        </div>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <p className="text-sm text-foreground-muted max-w-2xl">
            {user?.mfa_enabled
              ? "On. Signing in asks for your password and a code from your authenticator app."
              : "Off. Turn it on to ask for a code from an authenticator app, such as Google Authenticator, Microsoft Authenticator or Authy, as well as your password."}
          </p>
          <div>
            {!user?.mfa_enabled ? (
              <Button
                onClick={() => setupMFAMutation.mutate()}
                disabled={setupMFAMutation.isPending}
              >
                Turn on
              </Button>
            ) : (
              <Button
                variant="outline"
                onClick={() => setDisableMfaConfirm(true)}
                disabled={disableMFAMutation.isPending}
              >
                Turn off
              </Button>
            )}
          </div>
      </div>

      <MfaSetupDialog setup={setup} onClose={() => setSetup(null)} onEnabled={() => setEnabled(true)} />

      <ConfirmDialog
        open={disableMfaConfirm}
        onClose={() => setDisableMfaConfirm(false)}
        title="Turn off two-factor sign-in?"
        description="Signing in then needs only your password, which makes your account less safe."
        confirmLabel="Turn off"
        onConfirm={() => disableMFAMutation.mutate()}
        pending={disableMFAMutation.isPending}
      />
    </>
  );
}
