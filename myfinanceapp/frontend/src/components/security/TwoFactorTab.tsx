import { Card, Button } from "../shadcn";
import { KeyRound, QrCode } from "lucide-react";

/** Moved out of the page unchanged; every prop is the page's own. */
export default function TwoFactorTab(props: any) {
  const { disableMFAMutation, enableMFAMutation, handleDisableMFA, handleSetupMFA, setupMFAMutation, user } = props;
  return (
    <>
      <div className="flex items-center gap-2 mb-4">
        <KeyRound className="w-5 h-5 text-primary" />
        <h2 className="text-lg font-semibold text-foreground">
          Two-Factor Authentication (2FA)
        </h2>
      </div>

      {setupMFAMutation.isSuccess && (
        <div className="mb-4 p-4 rounded-lg bg-success/10 border border-success/20">
          <p className="text-success">
            MFA setup successful! Scan the QR code with your authenticator
            app.
          </p>
        </div>
      )}

      {enableMFAMutation.isSuccess && (
        <div className="mb-4 p-4 rounded-lg bg-success/10 border border-success/20">
          <p className="text-success">
            Two-Factor Authentication is now enabled for your account!
          </p>
        </div>
      )}

      {disableMFAMutation.isSuccess && (
        <div className="mb-4 p-4 rounded-lg bg-warning/10 border border-warning/20">
          <p className="text-warning">
            Two-Factor Authentication has been disabled.
          </p>
        </div>
      )}

      <p className="text-sm text-foreground-muted mb-6">
        Two-factor authentication adds an extra layer of security to your
        account by requiring a verification code from your mobile device
        in addition to your password.
      </p>

      <Card className="p-4 border border-border">
        <div className="flex justify-between items-center">
          <div>
            <p className="font-semibold text-foreground">
              Status: {user?.mfa_enabled ? "Enabled" : "Disabled"}
            </p>
            <p className="text-sm text-foreground-muted">
              {user?.mfa_enabled
                ? "Your account is protected with 2FA"
                : "Enable 2FA to secure your account"}
            </p>
          </div>
          <div>
            {!user?.mfa_enabled ? (
              <Button
                onClick={handleSetupMFA}
                disabled={setupMFAMutation.isPending}
              >
                <QrCode className="w-4 h-4 mr-2" />
                Setup 2FA
              </Button>
            ) : (
              <Button
                variant="outline"
                onClick={handleDisableMFA}
                disabled={disableMFAMutation.isPending}
                className="text-error border-error hover:bg-error/10"
              >
                Disable 2FA
              </Button>
            )}
          </div>
        </div>
      </Card>

      <div className="mt-4 p-4 rounded-lg bg-primary/10 border border-primary/20">
        <p className="text-sm text-foreground">
          <strong>Recommended Apps:</strong>
        </p>
        <ul className="text-sm text-foreground-muted mt-2 space-y-1">
          <li>- Google Authenticator (iOS, Android)</li>
          <li>- Microsoft Authenticator (iOS, Android)</li>
          <li>- Authy (iOS, Android, Desktop)</li>
        </ul>
      </div>
    </>
  );
}
