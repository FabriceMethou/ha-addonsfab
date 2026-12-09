import { Button, Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "../shadcn";

/** Moved out of the page unchanged; every prop is the page's own. */
export default function DisableMfaDialog(props: any) {
  const { confirmDisableMFA, disableMFAMutation, disableMfaConfirm, setDisableMfaConfirm } = props;
  return (
    <>
      <Dialog
        open={disableMfaConfirm}
        onOpenChange={() => setDisableMfaConfirm(false)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Disable Two-Factor Authentication</DialogTitle>
            <DialogDescription className="sr-only">
              Confirm that you want to disable two-factor authentication.
            </DialogDescription>
          </DialogHeader>

          <div className="py-4">
            <p className="text-foreground-muted">
              Are you sure you want to disable Two-Factor Authentication? This
              will make your account less secure.
            </p>
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setDisableMfaConfirm(false)}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={confirmDisableMFA}
              disabled={disableMFAMutation.isPending}
            >
              {disableMFAMutation.isPending ? "Disabling..." : "Disable 2FA"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
