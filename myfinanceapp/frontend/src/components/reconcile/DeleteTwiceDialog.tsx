import { Button, Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "../shadcn";
import { Trash2 } from "lucide-react";

/** Moved out of the page unchanged; every prop is the page's own. */
export default function DeleteTwiceDialog(props: any) {
  const { deleteCandidate, deleteMutation, formatCurrency, formatDay, setDeleteCandidate } = props;
  return (
    <>
      <Dialog open={deleteCandidate !== null} onOpenChange={(open) => { if (!open) setDeleteCandidate(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete this line?</DialogTitle>
            <DialogDescription>
              {deleteCandidate &&
                `${formatDay(deleteCandidate.transaction_date)} · ${deleteCandidate.destinataire || deleteCandidate.description || ''} · ${formatCurrency(deleteCandidate.amount)}. The same line stays in the app once. A transfer is deleted on both accounts.`}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteCandidate(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => deleteCandidate && deleteMutation.mutate(deleteCandidate.id)}
              disabled={deleteMutation.isPending}
            >
              <Trash2 className="w-4 h-4 mr-2" /> Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
