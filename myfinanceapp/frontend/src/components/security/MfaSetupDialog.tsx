import { Button, Input, Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "../shadcn";
import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { authAPI } from "../../services/api";
import { useToast } from "../../contexts/ToastContext";


/** The window that turns on two-factor sign-in: scan the QR code, type a
 * code. `setup`: the secret and QR code, null while closed. */
export default function MfaSetupDialog({
  setup,
  onClose,
  onEnabled,
}: {
  setup: { secret: string; qr_code: string } | null;
  onClose: () => void;
  onEnabled: () => void;
}) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [mfaVerifyToken, setMfaVerifyToken] = useState("");
  useEffect(() => setMfaVerifyToken(""), [setup]);
  const mfaSecret = setup?.secret ?? "";
  const mfaQRCode = setup?.qr_code ?? "";
  const enableMFAMutation = useMutation({
    mutationFn: (token: string) => authAPI.enableMFA(token),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["current-user"] });
      onEnabled();
      onClose();
      toast.success("MFA enabled successfully!");
    },
    onError: (error: any) => {
      console.error("Failed to enable MFA:", error);
      toast.error(`Failed to enable MFA: ${error.response?.data?.detail || error.message || "Invalid verification code"}`);
    },
  });
  const handleEnableMFA = () => {
    if (mfaVerifyToken.length === 6) enableMFAMutation.mutate(mfaVerifyToken);
  };

  return (
    <>
      <Dialog
        open={!!setup}
        onOpenChange={(open) => !open && onClose()}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Turn on two-factor sign-in</DialogTitle>
            <DialogDescription>
              Add an extra layer of security to your account using an
              authenticator app.
            </DialogDescription>
          </DialogHeader>

          <div className="p-4 rounded-lg bg-primary/10 border border-primary/20 mb-4">
            <p className="text-foreground">
              Scan this QR code with your authenticator app
            </p>
          </div>

          {mfaQRCode && (
            <div className="flex flex-col items-center gap-4">
              <img
                src={mfaQRCode}
                alt="MFA QR Code"
                className="max-w-[250px]"
              />

              <div className="w-full flex items-center gap-4">
                <div className="flex-1 h-px bg-border" />
                <span className="text-sm text-foreground-muted">OR</span>
                <div className="flex-1 h-px bg-border" />
              </div>

              <div className="w-full">
                <label className="text-xs text-foreground-muted">
                  Or type this code:
                </label>
                <div className="mt-1 p-2 rounded-lg bg-surface border border-border text-center font-mono text-sm">
                  {mfaSecret}
                </div>
              </div>

              <div className="w-full">
                <label className="text-sm font-medium text-foreground mb-2 block">
                  Code from the app
                </label>
                <Input
                  value={mfaVerifyToken}
                  onChange={(e) =>
                    setMfaVerifyToken(
                      e.target.value.replace(/\D/g, "").slice(0, 6),
                    )
                  }
                  placeholder="Enter 6-digit code"
                  maxLength={6}
                />
                <p className="text-xs text-foreground-muted mt-1">
                  Enter the 6-digit code from your authenticator app
                </p>
              </div>
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button
              onClick={handleEnableMFA}
              disabled={
                mfaVerifyToken.length !== 6 || enableMFAMutation.isPending
              }
            >
              {enableMFAMutation.isPending ? "Verifying..." : "Enable 2FA"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
