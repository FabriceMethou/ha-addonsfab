import { Button, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../shadcn";
import { Plus, Edit2, Trash2, Users } from "lucide-react";

/** Moved out of the page unchanged; every prop is the page's own. */
export default function OwnersList(props: any) {
  const { accountsData, displayCurrency, formatCurrency, handleEditOwner, ownersData, resetOwnerForm, setDeleteOwnerConfirm, setEditingOwner, setOwnerDialog, summaryData } = props;
  return (
    <>
      <div className="p-6">
        <div className="flex justify-end mb-4">
          <Button
            onClick={() => {
              setEditingOwner(null);
              resetOwnerForm();
              setOwnerDialog(true);
            }}
          >
            <Plus className="w-4 h-4 mr-2" />
            Add owner
          </Button>
        </div>

        <div className="rounded-lg border border-border overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Owner name</TableHead>
                <TableHead className="text-right">Accounts</TableHead>
                <TableHead className="text-right">Total balance</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {ownersData && ownersData.length > 0 ? (
                ownersData.map((owner: any) => {
                  const ownerAccounts =
                    accountsData?.filter(
                      (a: any) => a.owner_id === owner.id,
                    ) || [];
                  // Use summaryData for total balance - it's already converted to display currency
                  const ownerSummary = summaryData?.find(
                    (s: any) => s.owner_id === owner.id,
                  );
                  const ownerTotalBalance =
                    ownerSummary?.total_balance || 0;

                  return (
                    <TableRow key={owner.id}>
                      <TableCell className="font-medium">
                        {owner.name}
                      </TableCell>
                      <TableCell className="text-right">
                        <span className="tabular-nums text-foreground-muted">{ownerAccounts.length}</span>
                      </TableCell>
                      <TableCell className="text-right font-semibold tabular-nums">
                        {formatCurrency(ownerTotalBalance, displayCurrency)}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex gap-1 justify-end">
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => handleEditOwner(owner)}
                          >
                            <Edit2 className="w-4 h-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => setDeleteOwnerConfirm(owner)}
                            disabled={ownerAccounts.length > 0}
                            title={
                              ownerAccounts.length > 0
                                ? "Cannot delete owner with accounts"
                                : "Delete owner"
                            }
                          >
                            <Trash2 className="w-4 h-4 text-foreground-muted hover:text-error" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })
              ) : (
                <TableRow>
                  <TableCell colSpan={4} className="text-center py-12">
                    <div className="flex flex-col items-center justify-center text-foreground-muted">
                      <Users className="h-12 w-12 mb-2 opacity-50" />
                      <p>No owners found</p>
                      <Button
                        onClick={() => {
                          setEditingOwner(null);
                          resetOwnerForm();
                          setOwnerDialog(true);
                        }}
                        className="mt-4"
                        size="sm"
                      >
                        <Plus className="w-4 h-4 mr-2" />
                        Add Your First Owner
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      </div>
    </>
  );
}
