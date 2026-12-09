import { Button, Input, Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "../shadcn";

/** Moved out of the page unchanged; every prop is the page's own. */
export default function MfaSetupDialog(props: any) {
  const { enableMFAMutation, handleEnableMFA, mfaQRCode, mfaSecret, mfaSetupDialog, mfaVerifyToken, setMfaSetupDialog, setMfaVerifyToken } = props;
  return (
    <>
      <Dialog
        open={mfaSetupDialog}
        onOpenChange={() => setMfaSetupDialog(false)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Setup Two-Factor Authentication</DialogTitle>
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
                  Manual Entry Code:
                </label>
                <div className="mt-1 p-2 rounded-lg bg-surface border border-border text-center font-mono text-sm">
                  {mfaSecret}
                </div>
              </div>

              <div className="w-full">
                <label className="text-sm font-medium text-foreground mb-2 block">
                  Verification Code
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
            <Button variant="outline" onClick={() => setMfaSetupDialog(false)}>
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
