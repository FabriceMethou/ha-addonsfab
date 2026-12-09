import { Button, Badge, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../shadcn";
import { Plus, Edit2, Trash2, Building2 } from "lucide-react";

/** Moved out of the page unchanged; every prop is the page's own. */
export default function BanksList(props: any) {
  const { accountsData, banksData, handleEditBank, resetBankForm, setBankDialog, setDeleteBankConfirm, setEditingBank } = props;
  return (
    <>
      <div className="p-6">
        <div className="flex justify-end mb-4">
          <Button
            onClick={() => {
              setEditingBank(null);
              resetBankForm();
              setBankDialog(true);
            }}
          >
            <Plus className="w-4 h-4 mr-2" />
            Add Bank
          </Button>
        </div>

        <div className="rounded-lg border border-border overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Bank Name</TableHead>
                <TableHead className="text-right">Accounts</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {banksData && banksData.length > 0 ? (
                banksData.map((bank: any) => {
                  const bankAccountCount =
                    accountsData?.filter((a: any) => a.bank_id === bank.id)
                      .length || 0;
                  return (
                    <TableRow key={bank.id}>
                      <TableCell className="font-medium">
                        {bank.name}
                      </TableCell>
                      <TableCell className="text-right">
                        <Badge variant="default" size="sm">
                          {bankAccountCount}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex gap-1 justify-end">
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => handleEditBank(bank)}
                          >
                            <Edit2 className="w-4 h-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => setDeleteBankConfirm(bank)}
                            disabled={bankAccountCount > 0}
                            title={
                              bankAccountCount > 0
                                ? "Cannot delete bank with accounts"
                                : "Delete bank"
                            }
                          >
                            <Trash2 className="w-4 h-4 text-error" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })
              ) : (
                <TableRow>
                  <TableCell colSpan={3} className="text-center py-12">
                    <div className="flex flex-col items-center justify-center text-foreground-muted">
                      <Building2 className="h-12 w-12 mb-2 opacity-50" />
                      <p>No banks found</p>
                      <Button
                        onClick={() => {
                          setEditingBank(null);
                          resetBankForm();
                          setBankDialog(true);
                        }}
                        className="mt-4"
                        size="sm"
                      >
                        <Plus className="w-4 h-4 mr-2" />
                        Add Your First Bank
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
