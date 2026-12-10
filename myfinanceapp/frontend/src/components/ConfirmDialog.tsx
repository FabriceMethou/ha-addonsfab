import type { ReactNode } from "react";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./shadcn";

/** The one "are you sure?" window: a question, what it does in one plain
 * sentence, any warning under it, then Cancel and a red button. */
export default function ConfirmDialog({
  open,
  onClose,
  title,
  description,
  children,
  confirmLabel = "Delete",
  onConfirm,
  pending = false,
  size,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description: ReactNode;
  children?: ReactNode;
  confirmLabel?: ReactNode;
  onConfirm: () => void;
  pending?: boolean;
  size?: "sm" | "md";
}) {
  return (
    <Dialog open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
      <DialogContent size={size}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {children}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="destructive" onClick={onConfirm} loading={pending}>
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
