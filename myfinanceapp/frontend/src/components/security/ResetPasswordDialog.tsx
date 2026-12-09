import { Button, Input, Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "../shadcn";
import { } from "lucide-react";

/** Moved out of the page unchanged; every prop is the page's own. */
export default function ResetPasswordDialog(props: any) {
  const { handleSubmitResetPassword, resetPasswordForm, resetPasswordTarget, resetUserPasswordMutation, setResetPasswordForm, setResetPasswordTarget } = props;
  return (
    <>
      <Dialog
        open={!!resetPasswordTarget}
        onOpenChange={(open) => {
          if (!open) setResetPasswordTarget(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reset the password</DialogTitle>
            <DialogDescription>
              Set a new password for{" "}
              <strong>{resetPasswordTarget?.username}</strong>. The user will be
              able to sign in with this password immediately.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div>
              <label
                htmlFor="reset-password-new"
                className="text-sm font-medium text-foreground mb-2 block"
              >
                New password
              </label>
              <Input
                id="reset-password-new"
                type="password"
                value={resetPasswordForm.newPassword}
                onChange={(e) =>
                  setResetPasswordForm({
                    ...resetPasswordForm,
                    newPassword: e.target.value,
                  })
                }
                placeholder="Enter new password"
                autoComplete="new-password"
              />
              <p className="text-xs text-foreground-muted mt-1">
                Minimum 8 characters, must include uppercase, lowercase and a
                digit.
              </p>
            </div>
            <div>
              <label
                htmlFor="reset-password-confirm"
                className="text-sm font-medium text-foreground mb-2 block"
              >
                Confirm the password
              </label>
              <Input
                id="reset-password-confirm"
                type="password"
                value={resetPasswordForm.confirmPassword}
                onChange={(e) =>
                  setResetPasswordForm({
                    ...resetPasswordForm,
                    confirmPassword: e.target.value,
                  })
                }
                placeholder="Re-enter new password"
                autoComplete="new-password"
              />
            </div>
            <div className="flex items-center gap-2">
              <input
                type="checkbox"
                id="require-change-on-login"
                checked={resetPasswordForm.requireChangeOnLogin}
                onChange={(e) =>
                  setResetPasswordForm({
                    ...resetPasswordForm,
                    requireChangeOnLogin: e.target.checked,
                  })
                }
                className="w-4 h-4"
              />
              <label
                htmlFor="require-change-on-login"
                className="text-sm font-medium text-foreground cursor-pointer"
              >
                Require user to change password on next login
              </label>
            </div>
            <div className="p-4 rounded-lg bg-warning/10 border border-warning/20">
              <p className="text-xs text-foreground">
                <strong>Note:</strong> This will also clear any account lockout
                and failed-attempt counters so the user can sign in right away.
              </p>
            </div>
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setResetPasswordTarget(null)}
            >
              Cancel
            </Button>
            <Button
              onClick={handleSubmitResetPassword}
              disabled={resetUserPasswordMutation.isPending}
            >
              {resetUserPasswordMutation.isPending
                ? "Resetting..."
                : "Reset Password"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
