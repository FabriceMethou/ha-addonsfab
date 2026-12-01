// "Value from your statement": what a savings contract (a fonds euros, a gold
// savings plan) is worth according to its provider, copied with its date.
// Until the next one, the payments made after that date are added to it.
// One dialog for every such line, wherever it is opened from.
import { useState } from "react";
import { format } from "date-fns";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  FormField,
  Input,
} from "./shadcn";
import { useToast } from "../contexts/ToastContext";
import { formatCurrency } from "../lib/utils";

export interface StatementTarget {
  /** Shown in the title: "Fonds euros", "Geiger Gold". */
  name: string;
  currency: string;
  /** The value last typed, if any. */
  value?: number | null;
  date?: string | null;
  /** Where to copy it from, in the provider's words. */
  hint: string;
  save: (value: number | null, date: string | null) => Promise<unknown>;
}

export function StatementValueDialog({
  target,
  onClose,
}: {
  target: StatementTarget | null;
  onClose: () => void;
}) {
  const today = format(new Date(), "yyyy-MM-dd");
  const [value, setValue] = useState("");
  const [date, setDate] = useState(today);
  const [openedFor, setOpenedFor] = useState<StatementTarget | null>(null);
  const queryClient = useQueryClient();
  const toast = useToast();

  // Start from the target's last value each time the dialog opens.
  if (target !== openedFor) {
    setOpenedFor(target);
    setValue(target?.value != null ? String(target.value) : "");
    setDate(target?.date || today);
  }

  const mutation = useMutation({
    mutationFn: ({ v, d }: { v: number | null; d: string | null }) =>
      target!.save(v, d),
    onSuccess: (_data, { v }) => {
      // Balances, net worth, holdings and reports all move.
      queryClient.invalidateQueries();
      toast.success(v === null ? "Value cleared" : "Value saved");
      onClose();
    },
    onError: (error: any) =>
      toast.error(
        `Could not save: ${error.response?.data?.detail || error.message}`,
      ),
  });

  const amount = parseFloat(value);
  const valid = value !== "" && amount >= 0 && !!date && date <= today;

  return (
    <Dialog open={!!target} onOpenChange={(open) => !open && onClose()}>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>Value from your statement</DialogTitle>
          <DialogDescription>
            What {target?.name} is worth, as your provider shows it. Payments
            made after this date are added to it until you enter the next one.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-4">
          <FormField label="Value" required helperText={target?.hint}>
            <Input
              type="number"
              step="0.01"
              min="0"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder={`0.00 ${target?.currency ?? ""}`}
              autoFocus
            />
          </FormField>
          <FormField
            label="Date of that value"
            required
            helperText="The date shown next to it on the statement, or today"
          >
            <Input
              type="date"
              value={date}
              max={today}
              onChange={(e) => setDate(e.target.value)}
            />
          </FormField>
          {target?.value != null && target.date && (
            <p className="text-xs text-foreground-muted">
              Last entered: {formatCurrency(target.value, target.currency)} on{" "}
              {format(new Date(`${target.date}T00:00:00`), "d MMM yyyy")}.
            </p>
          )}
        </div>

        <DialogFooter>
          {target?.value != null && (
            <Button
              type="button"
              variant="outline"
              onClick={() => mutation.mutate({ v: null, d: null })}
              disabled={mutation.isPending}
              title="Go back to valuing it at what was paid in"
            >
              Clear
            </Button>
          )}
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="button"
            onClick={() => mutation.mutate({ v: amount, d: date })}
            disabled={!valid}
            loading={mutation.isPending}
          >
            Save value
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** "From your statement of 1 Dec 2026 + €150.00 paid since". */
export function statementNote(line: {
  statement_date: string;
  paid_since_statement?: number | null;
  currency?: string;
}) {
  const since = line.paid_since_statement || 0;
  return (
    `From your statement of ${format(new Date(`${line.statement_date}T00:00:00`), "d MMM yyyy")}` +
    (since > 0
      ? ` + ${formatCurrency(since, line.currency || "EUR")} paid since`
      : since < 0
        ? ` − ${formatCurrency(-since, line.currency || "EUR")} taken out since`
        : "")
  );
}
