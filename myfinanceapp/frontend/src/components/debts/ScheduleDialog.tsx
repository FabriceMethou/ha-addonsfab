import { Button, Dialog, DialogContent, DialogHeader, DialogFooter, DialogTitle, DialogDescription } from "../shadcn";
import { AmortizationSchedule } from "./shared";

/** A debt's repayment schedule. `selectedDebt`: null while closed. */
export default function ScheduleDialog({ selectedDebt, onClose }: { selectedDebt: any | null; onClose: () => void }) {
  return (
    <>
      <Dialog open={!!selectedDebt} onOpenChange={(open) => !open && onClose()}>
        <DialogContent size="xl">
          <DialogHeader>
            <DialogTitle>
              Payment schedule for {selectedDebt?.creditor}
            </DialogTitle>
            <DialogDescription>
              Month-by-month breakdown of payments, interest, and principal.
            </DialogDescription>
          </DialogHeader>

          <div className="py-4">
            <AmortizationSchedule
              debtId={selectedDebt?.id}
              currency={selectedDebt?.currency}
            />
          </div>

          <DialogFooter>
            <Button onClick={onClose}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
