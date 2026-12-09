import { Button, Dialog, DialogContent, DialogHeader, DialogFooter, DialogTitle, DialogDescription } from "../shadcn";
import { AmortizationSchedule } from "./shared";

/** Moved out of the page unchanged; every prop is the page's own. */
export default function ScheduleDialog(props: any) {
  const { scheduleDialog, selectedDebt, setScheduleDialog } = props;
  return (
    <>
      <Dialog open={scheduleDialog} onOpenChange={setScheduleDialog}>
        <DialogContent size="xl">
          <DialogHeader>
            <DialogTitle>
              Amortization Schedule - {selectedDebt?.creditor}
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
            <Button onClick={() => setScheduleDialog(false)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
