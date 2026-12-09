import { Card, Button, Badge, Table, TableHeader, TableBody, TableHead, TableRow, TableCell } from "../shadcn";
import { Trash2, HardDrive, CheckCircle, Download } from "lucide-react";

/** Moved out of the page unchanged; every prop is the page's own. */
export default function BackupHistoryTab(props: any) {
  const { backupsData, formatDate, formatSize, handleDownloadBackup, setDeleteConfirm, setTabValue } = props;
  return (
    <>
      <div className="mt-4">
        {backupsData && backupsData.length > 0 ? (
          <Card className="overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>ID</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Size</TableHead>
                  <TableHead>Transactions</TableHead>
                  <TableHead>Accounts</TableHead>
                  <TableHead>Description</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {backupsData.map((backup: any) => (
                  <TableRow key={backup.id}>
                    <TableCell>
                      <Badge variant="outline">#{backup.id}</Badge>
                    </TableCell>
                    <TableCell className="text-sm">{formatDate(backup.timestamp)}</TableCell>
                    <TableCell>
                      <Badge
                        variant={backup.type === 'manual' ? 'default' : 'info'}
                        className="flex items-center gap-1 w-fit"
                      >
                        {backup.type === 'auto' && <CheckCircle className="w-3 h-3" />}
                        {backup.type}
                      </Badge>
                    </TableCell>
                    <TableCell className="font-medium">{formatSize(backup.size_bytes)}</TableCell>
                    <TableCell>
                      <Badge variant="outline">{backup.stats?.transactions || '?'}</Badge>
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline">{backup.stats?.accounts || '?'}</Badge>
                    </TableCell>
                    <TableCell>
                      <span className="text-sm text-foreground-muted truncate max-w-[200px] block">
                        {backup.description || '-'}
                      </span>
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-2">
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => handleDownloadBackup(backup)}
                          className="text-primary hover:text-primary hover:bg-primary/10"
                        >
                          <Download className="w-4 h-4" />
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setDeleteConfirm(backup)}
                          className="text-error hover:text-error hover:bg-error/10"
                        >
                          <Trash2 className="w-4 h-4" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
        ) : (
          <div className="text-center py-16">
            <HardDrive className="w-20 h-20 text-foreground-muted mx-auto mb-4" />
            <h3 className="text-lg font-semibold text-foreground-muted mb-2">No Backup History</h3>
            <p className="text-sm text-foreground-muted mb-6">
              Your backup history will appear here after creating backups
            </p>
            <Button onClick={() => setTabValue('create')}>Create First Backup</Button>
          </div>
        )}
      </div>
    </>
  );
}
