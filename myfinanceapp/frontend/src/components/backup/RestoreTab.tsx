import { Card, Button, Badge, Table, TableHeader, TableBody, TableHead, TableRow, TableCell } from "../shadcn";
import { RotateCcw, HardDrive, AlertTriangle, Download } from "lucide-react";

/** Moved out of the page unchanged; every prop is the page's own. */
export default function RestoreTab(props: any) {
  const { backupsData, formatDate, formatSize, handleDownloadBackup, setRestoreConfirm } = props;
  return (
    <>
      <div className="mt-4 space-y-4">
        <div className="p-4 rounded-lg bg-warning/10 border border-warning/20">
          <div className="flex items-center gap-2 text-warning">
            <AlertTriangle className="w-5 h-5" />
            <span className="font-semibold">Warning: Restoring a backup will replace your current database.</span>
          </div>
          <p className="text-sm text-foreground-muted mt-1">
            A pre-restore backup will be automatically created before restoration.
          </p>
        </div>

        {backupsData && backupsData.length > 0 ? (
          <Card className="overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>ID</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Size</TableHead>
                  <TableHead>Description</TableHead>
                  <TableHead className="text-center">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {backupsData.map((backup: any) => (
                  <TableRow key={backup.id}>
                    <TableCell>
                      <Badge variant="outline">#{backup.id}</Badge>
                    </TableCell>
                    <TableCell>{formatDate(backup.timestamp)}</TableCell>
                    <TableCell>
                      <Badge variant={backup.type === 'manual' ? 'default' : 'info'}>
                        {backup.type}
                      </Badge>
                    </TableCell>
                    <TableCell>{formatSize(backup.size_bytes)}</TableCell>
                    <TableCell>
                      <span className="text-sm text-foreground-muted truncate max-w-[200px] block">
                        {backup.description || '-'}
                      </span>
                    </TableCell>
                    <TableCell className="text-center">
                      <div className="flex items-center justify-center gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => handleDownloadBackup(backup)}
                        >
                          <Download className="w-4 h-4 mr-1" />
                          Download
                        </Button>
                        <Button
                          size="sm"
                          variant="warning"
                          onClick={() => setRestoreConfirm(backup)}
                        >
                          <RotateCcw className="w-4 h-4 mr-1" />
                          Restore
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
            <h3 className="text-lg font-semibold text-foreground-muted mb-2">No Backups Available</h3>
            <p className="text-sm text-foreground-muted">
              Create your first backup in the 'Create Backup' tab
            </p>
          </div>
        )}
      </div>
    </>
  );
}
