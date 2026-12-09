import { Button } from "../shadcn";

/** Moved out of the page unchanged; every prop is the page's own. */
export default function TwoFactorTab(props: any) {
  const { disableMFAMutation, enableMFAMutation, handleDisableMFA, handleSetupMFA, setupMFAMutation, user } = props;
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

      {enableMFAMutation.isSuccess && (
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
                onClick={handleSetupMFA}
                disabled={setupMFAMutation.isPending}
              >
                Turn on
              </Button>
            ) : (
              <Button
                variant="outline"
                onClick={handleDisableMFA}
                disabled={disableMFAMutation.isPending}
              >
                Turn off
              </Button>
            )}
          </div>
      </div>
    </>
  );
}
