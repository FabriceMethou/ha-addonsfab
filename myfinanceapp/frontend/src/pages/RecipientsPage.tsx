// Recipients Page - add, rename, merge and delete the payees typed on transactions
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useMutation } from '@tanstack/react-query';
import { formatDate } from '../lib/utils';
import {
  AlertTriangle,
  Contact,
  ExternalLink,
  Merge,
  Pencil,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  Input,
  KPICard,
  Label,
  PageHeader,
  QueryError,
  Spinner,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tabs,
  TabsList,
  TabsTrigger,
} from '../components/shadcn';
import { recipientsAPI } from '../services/api';
import { useToast } from '../contexts/ToastContext';
import ConfirmDialog from "../components/ConfirmDialog";
import EditRecipientDialog from "../components/recipients/EditRecipientDialog";
import UnifyDialog from "../components/recipients/UnifyDialog";
import { errorDetail, plural, useRefreshRecipients, type EditMode, type Recipient } from "../components/recipients/shared";


export default function RecipientsPage() {
  const toast = useToast();
  const navigate = useNavigate();

  const [search, setSearch] = useState('');
  const [filterTab, setFilterTab] = useState<number | string>('all');
  const [addOpen, setAddOpen] = useState(false);
  const [newRecipient, setNewRecipient] = useState('');
  const [editing, setEditing] = useState<{ recipient: Recipient; mode: EditMode } | null>(null);
  const [deleting, setDeleting] = useState<Recipient | null>(null);
  const [unifyOpen, setUnifyOpen] = useState(false);

  const {
    data: recipients = [],
    isLoading,
    isError,
    refetch,
  } = useQuery({
    queryKey: ['recipients-manage'],
    queryFn: async () => {
      const response = await recipientsAPI.getAll();
      return response.data.recipients as Recipient[];
    },
  });


  const refreshAll = useRefreshRecipients();

  const createMutation = useMutation({
    mutationFn: (name: string) => recipientsAPI.create(name),
    onSuccess: (response) => {
      refreshAll();
      setAddOpen(false);
      setNewRecipient('');
      toast.success(`Recipient "${response.data.name}" added`);
    },
    onError: (error: any) => toast.error(`Failed to add recipient: ${errorDetail(error)}`),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => recipientsAPI.delete(id),
    onSuccess: () => {
      refreshAll();
      toast.success(`Recipient "${deleting?.name}" deleted`);
      setDeleting(null);
    },
    onError: (error: any) => toast.error(`Failed to delete recipient: ${errorDetail(error)}`),
  });

  const viewTransactions = (recipient: Recipient) =>
    navigate('/transactions', { state: { presetFilters: { recipient: recipient.name } } });

  const inUse = recipients.filter((r) => r.transaction_count > 0).length;
  const unused = recipients.length - inUse;
  const withVariants = recipients.filter((r) => r.variant_count > 0).length;

  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return recipients.filter(
      (r) =>
        (filterTab === 'all' || r.transaction_count === 0) &&
        (!needle || r.name.toLowerCase().includes(needle)),
    );
  }, [recipients, search, filterTab]);

  if (isError) {
    return <QueryError message="Failed to load recipients." onRetry={() => refetch()} />;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Recipients"
        description="Who you pay and who pays you. Transfers, investments and debt payments carry their own names and are not listed here."
        actions={
          <Button onClick={() => setAddOpen(true)}>
            <Plus className="h-4 w-4 mr-2" />
            Add recipient
          </Button>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 sm:gap-6">
        <KPICard
          title="Recipients"
          value={recipients.length.toString()}
          loading={isLoading}
        />
        <KPICard
          title="In use"
          value={inUse.toString()}
          loading={isLoading}
        />
        <KPICard
          title="Unused (can be deleted)"
          value={unused.toString()}
          loading={isLoading}
        />
      </div>

      {withVariants > 0 && (
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 p-4 rounded-lg bg-warning/10 border border-warning/20">
          <AlertTriangle className="h-5 w-5 text-warning flex-shrink-0" />
          <p className="text-sm text-foreground flex-1">
            {plural(withVariants, 'recipient')} {withVariants !== 1 ? 'have' : 'has'} older
            transactions saved with a different capitalisation, like "Lidl" and "LIDL".
            They already count as one recipient; unifying makes every transaction use
            the same spelling.
          </p>
          <Button variant="outline" size="sm" onClick={() => setUnifyOpen(true)}>
            Review and unify
          </Button>
        </div>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <Tabs value={filterTab} onValueChange={setFilterTab}>
          <TabsList>
            <TabsTrigger value="all">All ({recipients.length})</TabsTrigger>
            <TabsTrigger value="unused">Unused ({unused})</TabsTrigger>
          </TabsList>
        </Tabs>
        <div className="relative sm:w-72">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-foreground-muted" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Find a recipient..."
            className="pl-9"
            aria-label="Find a recipient"
          />
        </div>
      </div>

      <Card className="p-2 sm:p-4 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
        {isLoading ? (
          <div className="flex justify-center py-16">
            <Spinner className="w-6 h-6" />
          </div>
        ) : visible.length === 0 ? (
          <EmptyState
            icon={Contact}
            title={recipients.length === 0 ? 'No recipients yet' : 'No recipient matches'}
            description={
              recipients.length === 0
                ? 'Recipients appear here as you add transactions, or you can add one now.'
                : 'Try another search or filter.'
            }
            action={
              recipients.length === 0
                ? { label: 'Add Recipient', onClick: () => setAddOpen(true) }
                : undefined
            }
          />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead className="text-right">Transactions</TableHead>
                <TableHead hiddenOnMobile>Last used</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.map((r) => (
                <TableRow key={r.id}>
                  <TableCell>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-foreground">{r.name}</span>
                      {r.variant_count > 0 && (
                        <Badge variant="warning" size="sm">
                          {r.variant_count} spelled differently
                        </Badge>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {r.transaction_count > 0 ? (
                      r.transaction_count
                    ) : (
                      <span className="text-foreground-muted">Unused</span>
                    )}
                  </TableCell>
                  <TableCell hiddenOnMobile className="text-foreground-muted">
                    {r.last_used ? formatDate(r.last_used) : '-'}
                  </TableCell>
                  <TableCell className="text-right whitespace-nowrap">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => viewTransactions(r)}
                      disabled={r.transaction_count === 0}
                      title="View transactions"
                      aria-label={`View transactions for ${r.name}`}
                    >
                      <ExternalLink className="h-4 w-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setEditing({ recipient: r, mode: 'rename' })}
                      title="Rename"
                      aria-label={`Rename ${r.name}`}
                    >
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setEditing({ recipient: r, mode: 'merge' })}
                      disabled={recipients.length < 2}
                      title="Merge into another recipient"
                      aria-label={`Merge ${r.name} into another recipient`}
                    >
                      <Merge className="h-4 w-4" />
                    </Button>
                    {/* A disabled button shows no tooltip, so the reason sits on a wrapper. */}
                    <span
                      className="inline-block"
                      title={
                        r.transaction_count > 0
                          ? `Used by ${plural(r.transaction_count, 'transaction')}. Merge it into another recipient first.`
                          : 'Delete'
                      }
                    >
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setDeleting(r)}
                        disabled={r.transaction_count > 0}
                        className="text-error hover:text-error"
                        aria-label={`Delete ${r.name}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </span>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>

      {/* Add Dialog */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>Add Recipient</DialogTitle>
            <DialogDescription>
              It will be offered in the recipient field of new transactions.
            </DialogDescription>
          </DialogHeader>
          <form
            className="py-4 space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (newRecipient.trim()) createMutation.mutate(newRecipient);
            }}
          >
            <Label htmlFor="recipient-name">Name</Label>
            <Input
              id="recipient-name"
              value={newRecipient}
              onChange={(e) => setNewRecipient(e.target.value)}
              placeholder="e.g., Lidl, Landlord, Employer"
              autoFocus
            />
          </form>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAddOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={() => createMutation.mutate(newRecipient)}
              loading={createMutation.isPending}
              disabled={!newRecipient.trim()}
            >
              Add
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <EditRecipientDialog editing={editing} recipients={recipients} onClose={() => setEditing(null)} />

      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        title="Delete this recipient?"
        description={deleting && `"${deleting.name}" is deleted. No transaction uses it, so nothing else changes.`}
        onConfirm={() => deleting && deleteMutation.mutate(deleting.id)}
        pending={deleteMutation.isPending}
        size="sm"
      />


      <UnifyDialog open={unifyOpen} onClose={() => setUnifyOpen(false)} />
    </div>
  );
}
