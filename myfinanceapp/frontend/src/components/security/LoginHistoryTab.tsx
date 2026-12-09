import { Card, Badge, Table, TableHeader, TableBody, TableHead, TableRow, TableCell } from "../shadcn";
import { History } from "lucide-react";
import { format } from "date-fns";

/** Moved out of the page unchanged; every prop is the page's own. */
export default function LoginHistoryTab(props: any) {
  const { loginHistoryData } = props;
  return (
    <>
      <div className="flex items-center gap-2 mb-4">
        <History className="w-5 h-5 text-primary" />
        <h2 className="text-lg font-semibold text-foreground">
          Login History
        </h2>
      </div>

      <p className="text-sm text-foreground-muted mb-4">
        View recent login attempts and activity for your account
      </p>

      {Array.isArray(loginHistoryData) && loginHistoryData.length > 0 ? (
        <Card className="overflow-hidden border border-border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date & Time</TableHead>
                <TableHead>Username</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>IP Address</TableHead>
                <TableHead>Details</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loginHistoryData.map((log: any, index: number) => (
                <TableRow key={index}>
                  <TableCell>
                    {format(
                      new Date(log.timestamp),
                      "MMM dd, yyyy HH:mm:ss",
                    )}
                  </TableCell>
                  <TableCell>{log.username}</TableCell>
                  <TableCell>
                    <Badge
                      variant={log.success ? "success" : "error"}
                      size="sm"
                    >
                      {log.success ? "Success" : "Failed"}
                    </Badge>
                  </TableCell>
                  <TableCell>{log.ip_address || "N/A"}</TableCell>
                  <TableCell>
                    <span className="text-xs text-foreground-muted">
                      {log.failure_reason || log.user_agent || "-"}
                    </span>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      ) : (
        <div className="p-4 rounded-lg bg-primary/10 border border-primary/20">
          <p className="text-foreground-muted">
            No login history available
          </p>
        </div>
      )}
    </>
  );
}
