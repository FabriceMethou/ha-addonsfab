import { Card, Table, TableHeader, TableBody, TableHead, TableRow, TableCell } from "../shadcn";
import { format } from "date-fns";
import { useLoginHistory } from "./shared";

/** The sign-ins, newest first. */
export default function LoginHistoryTab() {
  const { data: loginHistoryData = [] } = useLoginHistory();
  return (
    <>
      <div className="flex items-center gap-2 mb-4">
        <h2 className="text-lg font-semibold text-foreground">
          Login history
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
                <TableHead>When</TableHead>
                <TableHead>Username</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>IP address</TableHead>
                <TableHead>Details</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loginHistoryData.map((log: any, index: number) => (
                <TableRow key={index}>
                  <TableCell>
                    {format(
                      new Date(log.timestamp),
                      "d MMM yyyy, HH:mm:ss",
                    )}
                  </TableCell>
                  <TableCell>{log.username}</TableCell>
                  <TableCell>
                    <span className={log.success ? "text-foreground-muted" : "text-error"}>
                      {log.success ? "Signed in" : "Failed"}
                    </span>
                  </TableCell>
                  <TableCell>{log.ip_address || "-"}</TableCell>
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
