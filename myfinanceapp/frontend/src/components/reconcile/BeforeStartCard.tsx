import { Pencil, Trash2 } from "lucide-react";
import { Button } from "../shadcn";
import type { BeforeStart, SystemTransaction } from "./shared";

interface Props {
  before: BeforeStart;
  comparing: boolean;
  compareFrom: (day: string) => void;
  formatCurrency: (amount: number) => string;
  formatDay: (day: string) => string;
  openEdit: (transaction: any) => void;
  setDeleteCandidate: (tx: SystemTransaction) => void;
}

/** The balances already differed before the days compared: which older lines
 *  did it, usually one added after the last check with an earlier date. */
export default function BeforeStartCard({
  before, comparing, compareFrom, formatCurrency, formatDay, openEdit, setDeleteCandidate,
}: Props) {
  const { lines, already, unexplained } = before;
  return (
    <div data-testid="before-start" className="mt-4 rounded-lg border border-warning bg-warning/10 p-4 space-y-3">
      <div>
        <h3 className="font-semibold">
          {formatCurrency(Math.abs(before.difference))} of difference was already there on {formatDay(before.end)}
        </h3>
        <p className="text-sm text-foreground-muted mt-1">
          {lines.length > 0
            ? `${lines.length === 1 ? 'This older line does' : 'These older lines do'} not match the statement:`
            : 'No older line on this statement explains it.'}
        </p>
      </div>

      {lines.length > 0 && (
        <ul className="space-y-2">
          {lines.map((line, i) => (
            <li key={i} className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-surface p-3">
              <div className="min-w-0 flex-1 text-sm">
                <div className="font-medium">
                  {formatDay(line.date)} · {line.name || 'No name'} ·{' '}
                  <span className="tabular-nums">{formatCurrency(line.amount)}</span>
                </div>
                <div className="text-foreground-muted">
                  {line.side === 'app' ? 'In the app, not on the statement' : 'On the statement, not in the app'}
                </div>
                {line.twin && (
                  <div className="text-warning mt-1">
                    Maybe entered twice: the app also has {formatCurrency(line.twin.amount)}
                    {line.twin.destinataire ? `, ${line.twin.destinataire},` : ''} on {formatDay(line.twin.transaction_date)},
                    and the bank shows only one. Keep the right one.
                  </div>
                )}
              </div>
              {line.transaction && (
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" onClick={() => openEdit(line.transaction)}>
                    <Pencil className="w-4 h-4 mr-1" /> Open
                  </Button>
                  {line.twin && (
                    <Button size="sm" variant="outline" onClick={() => openEdit(line.twin)}>
                      Open the other
                    </Button>
                  )}
                  {line.twin && (
                    <Button size="sm" variant="destructive" onClick={() => setDeleteCandidate(line.transaction!)}>
                      <Trash2 className="w-4 h-4 mr-1" /> Delete
                    </Button>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {Math.abs(already) >= 0.01 && (
        <p className="text-sm">
          {formatCurrency(Math.abs(already))} was there before {formatDay(before.start)}: import an earlier statement, or
          check the account's opening balance.
        </p>
      )}
      {Math.abs(unexplained) >= 0.01 && (
        <p className="text-sm">{formatCurrency(Math.abs(unexplained))} is still not explained.</p>
      )}

      <Button size="sm" variant="outline" disabled={comparing} onClick={() => compareFrom(before.start)}>
        Compare from {formatDay(before.start)}
      </Button>
    </div>
  );
}
