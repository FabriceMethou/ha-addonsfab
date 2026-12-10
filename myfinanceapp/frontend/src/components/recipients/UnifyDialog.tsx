// Recipients Page - add, rename, merge and delete the payees typed on transactions
import { useQuery, useMutation } from '@tanstack/react-query';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Spinner,
} from '../shadcn';
import { recipientsAPI } from '../../services/api';
import { useToast } from '../../contexts/ToastContext';


import { errorDetail, plural, useRefreshRecipients, type DuplicateGroup } from './shared';

/** Unify spellings: each recipient keeps the spelling it uses most. */
export default function UnifyDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const toast = useToast();
  const refreshAll = useRefreshRecipients();
  const { data: duplicates, isLoading: duplicatesLoading } = useQuery({
    queryKey: ['recipient-duplicates'],
    queryFn: async () => {
      const response = await recipientsAPI.getDuplicates();
      return response.data.duplicates as DuplicateGroup[];
    },
    enabled: open,
  });

  const unifyMutation = useMutation({
    mutationFn: () => recipientsAPI.unifyDuplicates(),
    onSuccess: (response) => {
      refreshAll();
      onClose();
      toast.success(response.data.message);
    },
    onError: (error: any) => toast.error(`Failed to unify: ${errorDetail(error)}`),
  });

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle>Unify Spellings</DialogTitle>
          <DialogDescription>
            Each recipient keeps the spelling it uses most. You can rename any of them
            afterwards. Transfers, investments and debt payments are not touched.
          </DialogDescription>
        </DialogHeader>

        <div className="py-4 max-h-[50vh] overflow-y-auto">
          {duplicatesLoading ? (
            <div className="flex justify-center py-8">
              <Spinner className="w-5 h-5" />
            </div>
          ) : duplicates && duplicates.length > 0 ? (
            <ul className="divide-y divide-border rounded-lg border border-border">
              {duplicates.map((group) => (
                <li key={group.id} className="px-4 py-3 space-y-1">
                  <p className="text-sm text-foreground">
                    {group.spellings.map((s, i) => (
                      <span key={s.name}>
                        {i > 0 && <span className="text-foreground-muted">, </span>}"{s.name}"{' '}
                        <span className="text-foreground-muted">({s.transaction_count})</span>
                      </span>
                    ))}
                  </p>
                  <p className="text-xs text-foreground-muted">
                    Keeps <strong className="text-foreground">"{group.keep}"</strong>
                    {group.affected > 0 && ` · ${plural(group.affected, 'transaction')} renamed`}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-foreground-muted text-center py-6">
              Every recipient already uses a single spelling.
            </p>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={() => unifyMutation.mutate()}
            loading={unifyMutation.isPending}
            disabled={!duplicates || duplicates.length === 0}
          >
            {duplicates && duplicates.length > 0
              ? `Unify ${plural(duplicates.reduce((n, g) => n + g.affected, 0), 'transaction')}`
              : 'Unify'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
