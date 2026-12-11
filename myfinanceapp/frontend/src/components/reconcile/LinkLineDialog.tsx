import { Button, Badge, Input, Label, Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "../shadcn";
import { formatDate } from "../../lib/utils";
import { Link2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { ReconciliationData } from "./shared";

// Number of days the link dialog looks around the line's date.
const LINK_DATE_WINDOW_DAYS = 7;

const daysBetween = (a: string, b: string) => {
  const d1 = new Date(a).getTime();
  const d2 = new Date(b).getTime();
  if (isNaN(d1) || isNaN(d2)) return Number.MAX_SAFE_INTEGER;
  return Math.abs(Math.round((d1 - d2) / 86400000));
};

/** Links a bank line to a line already in the app that the matching missed.
 * Opened from either side: a bank line (`csvIndex`) lists the app's lines, an
 * app line not on the statement (`systemId`) lists the bank lines still left
 * over (`openBankLines`). Both null: closed. */
export default function LinkLineDialog({
  csvIndex,
  systemId,
  openBankLines,
  reconciliationData,
  linkedSystemIds,
  formatCurrency,
  onLink,
  onClose,
}: {
  csvIndex: number | null;
  systemId: number | null;
  openBankLines: number[];
  reconciliationData: ReconciliationData | null;
  linkedSystemIds: Set<number>;
  formatCurrency: (amount: number) => string;
  onLink: (csvIndex: number, systemId: number) => void;
  onClose: () => void;
}) {
  const [search, setSearch] = useState('');
  useEffect(() => setSearch(''), [csvIndex, systemId]);

  const bankLine = csvIndex !== null && reconciliationData
    ? reconciliationData.csv_transactions[csvIndex] : null;
  const appLine = systemId !== null && reconciliationData
    ? reconciliationData.system_transactions.find((t) => t.id === systemId) || null : null;

  // App lines already matched (auto) to a bank line: badged in the list.
  const matchedSystemIds = useMemo(
    () => new Set((reconciliationData?.matched || []).map((m) => m.system_id)),
    [reconciliationData]
  );

  // What can be picked, closest amount first, then closest date.
  const candidates = useMemo(() => {
    if (!reconciliationData) return [];
    const words = search.trim().toLowerCase();
    if (bankLine) {
      return reconciliationData.system_transactions
        .filter((tx) => !linkedSystemIds.has(tx.id))
        .map((tx) => ({
          key: tx.id, csvIndex: csvIndex!, systemId: tx.id,
          amount: tx.amount, date: tx.transaction_date,
          label: tx.destinataire || tx.description || tx.type_name || '-',
          text: `${tx.destinataire || ''} ${tx.description || ''} ${tx.type_name || ''} ${tx.subtype_name || ''}`,
          amountDelta: Math.abs(Math.abs(tx.amount) - Math.abs(bankLine.amount)),
          dateDelta: daysBetween(tx.transaction_date, bankLine.date),
          isMatched: matchedSystemIds.has(tx.id),
        }))
        .filter((c) => c.dateDelta <= LINK_DATE_WINDOW_DAYS && (!words || c.text.toLowerCase().includes(words)))
        .sort((a, b) => a.amountDelta - b.amountDelta || a.dateDelta - b.dateDelta);
    }
    if (appLine) {
      return openBankLines
        .map((idx) => {
          const line = reconciliationData.csv_transactions[idx];
          return {
            key: idx, csvIndex: idx, systemId: appLine.id,
            amount: line.amount, date: line.date,
            label: line.description || line.type || '-',
            text: `${line.description || ''} ${line.suggested_recipient || ''} ${line.type || ''}`,
            amountDelta: Math.abs(Math.abs(line.amount) - Math.abs(appLine.amount)),
            dateDelta: daysBetween(line.date, appLine.transaction_date),
            isMatched: false,
          };
        })
        .filter((c) => c.dateDelta <= LINK_DATE_WINDOW_DAYS && (!words || c.text.toLowerCase().includes(words)))
        .sort((a, b) => a.amountDelta - b.amountDelta || a.dateDelta - b.dateDelta);
    }
    return [];
  }, [reconciliationData, bankLine, appLine, csvIndex, openBankLines, linkedSystemIds, matchedSystemIds, search]);

  const from = bankLine
    ? { title: 'Bank row', date: bankLine.original_date, label: bankLine.description || bankLine.type || '-', amount: bankLine.amount }
    : appLine
      ? { title: 'Line in the app', date: formatDate(appLine.transaction_date), label: appLine.destinataire || appLine.description || appLine.type_name || '-', amount: appLine.amount }
      : null;
  const fromDate = bankLine?.date || appLine?.transaction_date;
  const lookingFor = bankLine ? 'lines in the app' : 'bank lines not matched yet';

  return (
    <Dialog open={from !== null} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent size="full">
        <DialogHeader>
          <DialogTitle>{bankLine ? 'Link to a line in the app' : 'Link to a line of the statement'}</DialogTitle>
          <DialogDescription>
            Pair a bank line with a line in the app that the automatic matching missed (the amount or the date differs). This is for the comparison only: the line in the app is not changed.
          </DialogDescription>
        </DialogHeader>

        {from && (
          <div className="space-y-4">
            <div className="p-3 bg-surface rounded-lg flex items-center justify-between gap-4">
              <div className="min-w-0">
                <div className="text-xs text-foreground-muted">{from.title}</div>
                <div className="text-sm truncate" title={from.label}>
                  {from.date} · {from.label}
                </div>
              </div>
              <div className={`text-lg font-bold whitespace-nowrap ${from.amount < 0 ? 'text-error' : 'text-success'}`}>
                {formatCurrency(from.amount)}
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="link-search">Search</Label>
              <Input
                id="link-search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={bankLine ? "Filter by recipient, description, category..." : "Filter by the bank's wording..."}
              />
            </div>

            <div>
              <Label>{bankLine ? 'Lines in the app' : 'Bank lines not matched yet'} within ±{LINK_DATE_WINDOW_DAYS} days ({candidates.length})</Label>
              <div className="mt-2 max-h-80 overflow-y-auto border border-border rounded-lg divide-y divide-border">
                {candidates.length === 0 ? (
                  <div className="p-6 text-center text-sm text-foreground-muted">
                    No {lookingFor} within ±{LINK_DATE_WINDOW_DAYS} days of {fromDate}.
                  </div>
                ) : (
                  candidates.map((c) => (
                    <div key={c.key} className="flex items-center gap-3 p-3 hover:bg-surface">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className={`font-medium ${c.amount < 0 ? 'text-error' : 'text-success'}`}>
                            {formatCurrency(c.amount)}
                          </span>
                          {c.amountDelta < 0.01 ? (
                            <Badge variant="outline" className="text-success border-success">amount ✓</Badge>
                          ) : (
                            <Badge variant="outline" className="text-warning border-warning">Δ {formatCurrency(c.amountDelta)}</Badge>
                          )}
                          <Badge variant="outline" className="text-foreground-muted">{c.dateDelta}d</Badge>
                          {c.isMatched && (
                            <Badge variant="outline" className="text-info border-info">already matched</Badge>
                          )}
                        </div>
                        <div className="text-sm text-foreground-muted truncate mt-0.5" title={c.label}>
                          {formatDate(c.date)} · {c.label}
                        </div>
                      </div>
                      <Button size="sm" className="shrink-0" onClick={() => onLink(c.csvIndex, c.systemId)}>
                        <Link2 className="w-4 h-4 mr-1" /> Link
                      </Button>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
