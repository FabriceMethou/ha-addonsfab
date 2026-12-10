import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Pencil } from "lucide-react";
import { Button, Input } from "./shadcn";
import { useToast } from "../contexts/ToastContext";
import { debtsAPI, transactionsAPI } from "../services/api";

/** A note shown with a way to change it in place: click it, type, Save. The
 * one note editor, wherever a line's note shows (but the reports). */
export default function NoteEditor({
  value,
  save,
  label = "Note",
  className = "",
}: {
  value?: string | null;
  save: (text: string | null) => Promise<unknown>;
  label?: string;
  className?: string;
}) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  const queryClient = useQueryClient();
  const toast = useToast();
  const mutation = useMutation({
    mutationFn: () => save(text.trim() || null),
    onSuccess: () => {
      queryClient.invalidateQueries();
      setEditing(false);
      toast.success("Note saved");
    },
    onError: (error: any) =>
      toast.error(`Could not save: ${error.response?.data?.detail || error.message}`),
  });

  if (editing)
    return (
      <form
        className={`flex flex-wrap items-center gap-2 ${className}`}
        onSubmit={(e) => {
          e.preventDefault();
          mutation.mutate();
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <Input
          autoFocus
          aria-label={label}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === "Escape" && setEditing(false)}
          placeholder="Anything to remember about it"
          className="flex-1 min-w-48"
        />
        <Button type="submit" size="sm" loading={mutation.isPending}>
          Save
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(false)}>
          Cancel
        </Button>
      </form>
    );
  return (
    <button
      type="button"
      className={`group inline-flex items-center gap-1.5 text-left text-sm hover:text-primary ${
        value ? "text-foreground" : "text-foreground-muted"
      } ${className}`}
      onClick={(e) => {
        e.stopPropagation();
        setText(value || "");
        setEditing(true);
      }}
      aria-label={value ? `${label}: ${value}. Change it` : `Add a ${label.toLowerCase()}`}
    >
      <span>{value || `Add a ${label.toLowerCase()}`}</span>
      <Pencil className="w-3.5 h-3.5 shrink-0 opacity-60 group-hover:opacity-100" />
    </button>
  );
}

/** A transaction's note: its description, which changes alone on any line. */
export const TransactionNote = ({ transaction, className }: { transaction: any; className?: string }) => (
  <NoteEditor
    value={transaction.description}
    save={(text) => transactionsAPI.update(transaction.id, { description: text ?? "" })}
    className={className}
  />
);

/** A loan payment's own note (the Debts page). */
export const PaymentNote = ({ payment, className }: { payment: any; className?: string }) => (
  <NoteEditor
    value={payment.notes}
    save={(text) => debtsAPI.updatePayment(payment.id, { notes: text })}
    className={className}
  />
);
