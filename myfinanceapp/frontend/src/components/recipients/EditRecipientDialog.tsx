// Recipients Page - add, rename, merge and delete the payees typed on transactions
import { useMemo, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import {
  AlertTriangle,
} from 'lucide-react';
import {
  Autocomplete,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
} from '../shadcn';
import { recipientsAPI } from '../../services/api';
import { useToast } from '../../contexts/ToastContext';


import { useEffect } from 'react';
import { errorDetail, plural, useRefreshRecipients, type EditMode, type Recipient, type RenamePreview } from './shared';

/** Rename a recipient, or merge it into another: nothing changes until the
 * preview is confirmed. `editing`: null while closed. */
export default function EditRecipientDialog({
  editing,
  recipients,
  onClose,
}: {
  editing: { recipient: Recipient; mode: EditMode } | null;
  recipients: Recipient[];
  onClose: () => void;
}) {
  const toast = useToast();
  const refreshAll = useRefreshRecipients();
  const [newName, setNewName] = useState('');
  const [preview, setPreview] = useState<RenamePreview | null>(null);
  // Each opening starts from the name (to rename) or empty (to merge).
  useEffect(() => {
    if (!editing) return;
    setNewName(editing.mode === 'rename' ? editing.recipient.name : '');
    setPreview(null);
  }, [editing]);

  const previewMutation = useMutation({
    mutationFn: ({ id, name }: { id: number; name: string }) =>
      recipientsAPI.rename(id, name, false),
    onSuccess: (response) => setPreview(response.data),
    onError: (error: any) => toast.error(`Could not check that change: ${errorDetail(error)}`),
  });

  const applyMutation = useMutation({
    mutationFn: ({ id, name }: { id: number; name: string }) =>
      recipientsAPI.rename(id, name, true),
    onSuccess: (response) => {
      refreshAll();
      onClose();
      toast.success(response.data.message);
    },
    onError: (error: any) => toast.error(`Failed to rename: ${errorDetail(error)}`),
  });

  const mergeTargets = useMemo(
    () => recipients.filter((r) => r.id !== editing?.recipient.id).map((r) => r.name),
    [recipients, editing],
  );

  const unchanged =
    !editing || !newName.trim() || newName.trim() === editing.recipient.name;

  return (
    <Dialog open={!!editing} onOpenChange={(open) => !open && onClose()}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>
            {editing?.mode === 'merge' ? 'Merge Recipient' : 'Rename Recipient'}
          </DialogTitle>
          <DialogDescription>
            {editing?.mode === 'merge'
              ? `Every transaction of "${editing?.recipient.name}" moves to the recipient you pick, and "${editing?.recipient.name}" is removed.`
              : `Every transaction of "${editing?.recipient.name}" will carry the new name.`}
          </DialogDescription>
        </DialogHeader>

        <div className="py-4 space-y-4">
          <div className="space-y-2">
            <Label htmlFor="recipient-new-name">
              {editing?.mode === 'merge' ? 'Merge into' : 'New name'}
            </Label>
            {editing?.mode === 'merge' ? (
              <Autocomplete
                id="recipient-new-name"
                options={mergeTargets}
                value={newName}
                // Autocomplete re-reports its value on any click outside it,
                // the Merge button included: only a real change voids the preview.
                onChange={(value) => {
                  if (value === newName) return;
                  setNewName(value);
                  setPreview(null);
                }}
                placeholder="Search recipient..."
              />
            ) : (
              <Input
                id="recipient-new-name"
                value={newName}
                onChange={(e) => {
                  setNewName(e.target.value);
                  setPreview(null);
                }}
                autoFocus
              />
            )}
          </div>

          {preview && (
            <div className="rounded-lg border border-warning/20 bg-warning/10 p-4 space-y-2">
              <p className="flex items-start gap-2 text-sm font-medium text-warning">
                <AlertTriangle className="h-4 w-4 mt-0.5 flex-shrink-0" />
                Confirm before this goes ahead
              </p>
              <p className="text-sm text-foreground">
                <strong>{plural(preview.affected, 'transaction')}</strong> will move from "
                {preview.old_name}" to "{preview.new_name}".
              </p>
              {preview.merges_into_existing && (
                <p className="text-sm text-foreground">
                  "{preview.new_name}" already has{' '}
                  <strong>{plural(preview.existing_count, 'transaction')}</strong>: the two
                  recipients become one.
                </p>
              )}
              <p className="text-sm text-foreground-muted">
                This cannot be undone. Amounts, accounts and balances are not affected.
              </p>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          {!preview ? (
            <Button
              onClick={() =>
                editing &&
                previewMutation.mutate({ id: editing.recipient.id, name: newName.trim() })
              }
              loading={previewMutation.isPending}
              disabled={unchanged}
            >
              Review change
            </Button>
          ) : (
            <Button
              onClick={() =>
                editing &&
                applyMutation.mutate({ id: editing.recipient.id, name: newName.trim() })
              }
              loading={applyMutation.isPending}
            >
              {preview.merges_into_existing ? 'Merge' : 'Rename'}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
