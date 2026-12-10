import { Button, Badge, Input, Label, Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "../shadcn";
import { formatDate } from "../../lib/utils";
import { Link2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { ReconciliationData } from "./shared";

/** Links a bank line (`csvIndex`, null when closed) to a line already in the
 * app that the matching missed. */
export default function LinkLineDialog({
  csvIndex: linkDialogCsvIndex,
  reconciliationData,
  linkedSystemIds,
  formatCurrency,
  onLink: handleLink,
  onClose,
}: {
  csvIndex: number | null;
  reconciliationData: ReconciliationData | null;
  linkedSystemIds: Set<number>;
  formatCurrency: (amount: number) => string;
  onLink: (csvIndex: number, systemId: number) => void;
  onClose: () => void;
}) {
  const [linkSearch, setLinkSearch] = useState('');
  useEffect(() => setLinkSearch(''), [linkDialogCsvIndex]);

  // CSV row currently being linked
  const linkCsvTx = useMemo(() => {
    if (linkDialogCsvIndex === null || !reconciliationData) return null;
    return reconciliationData.csv_transactions[linkDialogCsvIndex];
  }, [linkDialogCsvIndex, reconciliationData]);

  // System transaction IDs already matched (auto) to a CSV row — used to badge
  // candidates that are already accounted for elsewhere.
  const matchedSystemIds = useMemo(
    () => new Set((reconciliationData?.matched || []).map((m) => m.system_id)),
    [reconciliationData]
  );

  // Number of days the link dialog looks around the CSV row's date.
  const LINK_DATE_WINDOW_DAYS = 7;

  // Candidate system transactions for linking: every system transaction within
  // ±3 days of the CSV row's date (matched or not), excluding ones already linked
  // this session. Sorted by closeness to the CSV row (amount delta, then date delta).
  const linkCandidates = useMemo(() => {
    if (!linkCsvTx || !reconciliationData) return [];

    const daysBetween = (a: string, b: string) => {
      const d1 = new Date(a).getTime();
      const d2 = new Date(b).getTime();
      if (isNaN(d1) || isNaN(d2)) return Number.MAX_SAFE_INTEGER;
      return Math.abs(Math.round((d1 - d2) / 86400000));
    };

    const search = linkSearch.trim().toLowerCase();

    return reconciliationData.system_transactions
      .filter((tx) => !linkedSystemIds.has(tx.id))
      .map((tx) => {
        const amountDelta = Math.abs(Math.abs(tx.amount) - Math.abs(linkCsvTx.amount));
        const dateDelta = daysBetween(tx.transaction_date, linkCsvTx.date);
        return { tx, amountDelta, dateDelta, isMatched: matchedSystemIds.has(tx.id) };
      })
      .filter((c) => {
        if (c.dateDelta > LINK_DATE_WINDOW_DAYS) return false;
        if (!search) return true;
        const haystack = `${c.tx.destinataire || ''} ${c.tx.description || ''} ${c.tx.type_name || ''} ${c.tx.subtype_name || ''}`.toLowerCase();
        return haystack.includes(search);
      })
      .sort((a, b) => a.amountDelta - b.amountDelta || a.dateDelta - b.dateDelta);
  }, [linkCsvTx, reconciliationData, linkedSystemIds, matchedSystemIds, linkSearch]);
  return (
    <>
      <Dialog open={linkDialogCsvIndex !== null} onOpenChange={(open) => { if (!open) onClose(); }}>
        <DialogContent size="full">
          <DialogHeader>
            <DialogTitle>Link to a line in the app</DialogTitle>
            <DialogDescription>
              Match this bank row to a system transaction the auto-matcher missed (e.g. amount or date differs). This is for reconciliation only — the system transaction is left unchanged.
            </DialogDescription>
          </DialogHeader>

          {linkCsvTx && (
            <div className="space-y-4">
              {/* CSV row being linked */}
              <div className="p-3 bg-surface rounded-lg flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="text-xs text-foreground-muted">Bank row</div>
                  <div className="text-sm truncate" title={linkCsvTx.description}>
                    {linkCsvTx.original_date} · {linkCsvTx.description || linkCsvTx.type || '-'}
                  </div>
                </div>
                <div className={`text-lg font-bold whitespace-nowrap ${linkCsvTx.amount < 0 ? 'text-error' : 'text-success'}`}>
                  {formatCurrency(linkCsvTx.amount)}
                </div>
              </div>

              {/* Search */}
              <div className="space-y-2">
                <Label htmlFor="link-search">Search candidates</Label>
                <Input
                  id="link-search"
                  value={linkSearch}
                  onChange={(e) => setLinkSearch(e.target.value)}
                  placeholder="Filter by recipient, description, category..."
                />
              </div>

              {/* Candidate list */}
              <div>
                <Label>System transactions within ±{LINK_DATE_WINDOW_DAYS} days ({linkCandidates.length})</Label>
                <div className="mt-2 max-h-80 overflow-y-auto border border-border rounded-lg divide-y divide-border">
                  {linkCandidates.length === 0 ? (
                    <div className="p-6 text-center text-sm text-foreground-muted">
                      No system transactions within ±{LINK_DATE_WINDOW_DAYS} days of {linkCsvTx.date}.
                    </div>
                  ) : (
                    linkCandidates.map(({ tx, amountDelta, dateDelta, isMatched }) => (
                      <div
                        key={tx.id}
                        className="flex items-center gap-3 p-3 hover:bg-surface"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className={`font-medium ${tx.amount < 0 ? 'text-error' : 'text-success'}`}>
                              {formatCurrency(tx.amount)}
                            </span>
                            {amountDelta < 0.01 ? (
                              <Badge variant="outline" className="text-success border-success">amount ✓</Badge>
                            ) : (
                              <Badge variant="outline" className="text-warning border-warning">Δ {formatCurrency(amountDelta)}</Badge>
                            )}
                            <Badge variant="outline" className="text-foreground-muted">{dateDelta}d</Badge>
                            {isMatched && (
                              <Badge variant="outline" className="text-info border-info">already matched</Badge>
                            )}
                          </div>
                          <div className="text-sm text-foreground-muted truncate mt-0.5" title={tx.destinataire || tx.description || ''}>
                            {formatDate(tx.transaction_date)} · {tx.destinataire || tx.description || tx.type_name || '-'}
                          </div>
                        </div>
                        <Button size="sm" className="shrink-0" onClick={() => handleLink(linkDialogCsvIndex!, tx.id)}>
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
    </>
  );
}
