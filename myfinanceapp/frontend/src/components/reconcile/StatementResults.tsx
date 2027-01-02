import { TransactionNote } from '../NoteEditor';
import { AccountOptions } from "../AccountOptions";
import { Card, Button, Badge, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../shadcn";
import { formatDate } from "../../lib/utils";
import BeforeStartCard from "./BeforeStartCard";
import type { Action, AppHint, BankHint, MatchDetail, ReconciliationData, StatementAccount, SystemTransaction } from "./shared";
import { CheckCircle, XCircle, AlertTriangle, Plus, Flag, EyeOff, ArrowRight, Check, X, ChevronDown, ChevronUp, Link2, Trash2, Pencil } from "lucide-react";

interface Props {
  accountsData: any[] | undefined;
  selectedAccount: any;
  selectedAccountId: string;
  reconciliationData: ReconciliationData | null;
  missingFromSystem: number[];
  notInCsv: number[];
  linkedPairs: Map<number, number>;
  expandedMatch: number | null;
  setExpandedMatch: (index: number | null) => void;
  isMobile: boolean;
  bankHint: (index: number) => BankHint | undefined;
  appHint: (id: number) => AppHint | undefined;
  purchasesNote: (detail: MatchDetail) => string;
  formatCurrency: (amount: number) => string;
  formatDay: (day: string) => string;
  compare: () => void;
  compareFrom: (day: string) => void;
  compareOther: (accountId: number) => void;
  handleAddTransaction: (csvIndex: number) => void;
  handleIgnoreCsv: (csvIndex: number) => void;
  handleIgnoreSystem: (id: number) => void;
  handleUnlink: (csvIndex: number) => void;
  openLinkDialog: (csvIndex: number) => void;
  openLinkFromApp: (systemId: number) => void;
  openEdit: (transaction: any) => void;
  setCompleteDialog: (open: boolean) => void;
  setDeleteCandidate: (tx: SystemTransaction) => void;
  uploadMutation: Pick<Action, "isPending">;
  flagMutation: Action<number>;
  tradeCostMutation: Action<{ trade_id: number; amount: number; add_as: "fees" | "tax" }>;
  statementAccountMutation: Action<{ number: string; accountId: number | null }>;
  summaryCheckMutation: Action<StatementAccount>;
}

/** Step two: what the comparison found, line by line, with what to do. */
export default function StatementResults(props: Props) {
  const { accountsData, appHint, bankHint, compare, compareFrom, compareOther, expandedMatch, flagMutation, formatCurrency, formatDay, handleAddTransaction, handleIgnoreCsv, handleIgnoreSystem, handleUnlink, isMobile, linkedPairs, missingFromSystem, notInCsv, openEdit, openLinkDialog, openLinkFromApp, purchasesNote, reconciliationData, selectedAccount, selectedAccountId, setCompleteDialog, setDeleteCandidate, setExpandedMatch, statementAccountMutation, summaryCheckMutation, tradeCostMutation, uploadMutation } = props;
  return (
    <>
      {reconciliationData && (
        <>
          {/* Summary */}
          <Card className="p-6">
            {(() => {
              const check = reconciliationData.balance_check;
              const period = reconciliationData.period;
              return (
                <>
                  <h2 className="text-lg font-semibold">
                    {check
                      ? check.agrees
                        ? `The app agrees with the statement on ${formatDay(check.date)}`
                        : `The app is ${formatCurrency(Math.abs(check.difference))} ${check.difference < 0 ? 'below' : 'above'} the statement on ${formatDay(check.date)}`
                      : 'Summary'}
                  </h2>
                  {period && (
                    <p className="text-sm text-foreground-muted mt-1">
                      {reconciliationData.statement?.bank ? `${reconciliationData.statement.bank} statement, ` : ''}
                      lines from {formatDay(period.start)} to {formatDay(period.end)}
                    </p>
                  )}
                </>
              );
            })()}
            <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-5 gap-4 mt-4">
              <div className="text-center p-3 bg-success/10 rounded-lg">
                <div className="text-2xl font-bold text-success">{reconciliationData.summary.matched}</div>
                <div className="text-sm text-foreground-muted">Found in the app</div>
              </div>
              <div className="text-center p-3 bg-info/10 rounded-lg">
                <div className="text-2xl font-bold text-info">{linkedPairs.size}</div>
                <div className="text-sm text-foreground-muted">Linked by you</div>
              </div>
              <div className="text-center p-3 bg-warning/10 rounded-lg">
                <div className="text-2xl font-bold text-warning">{missingFromSystem.length}</div>
                <div className="text-sm text-foreground-muted">Not in the app</div>
              </div>
              <div className="text-center p-3 bg-error/10 rounded-lg">
                <div className="text-2xl font-bold text-error">{notInCsv.length}</div>
                <div className="text-sm text-foreground-muted">Not on the statement</div>
              </div>
              <div className="text-center p-3 bg-surface rounded-lg">
                <div className="text-2xl font-bold">{reconciliationData.summary.total_csv} / {reconciliationData.summary.total_system}</div>
                <div className="text-sm text-foreground-muted">Lines: statement / app</div>
              </div>
            </div>

            {reconciliationData.balance_check ? (
              <div className="mt-4 p-4 bg-surface rounded-lg space-y-3">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <div className="text-sm text-foreground-muted">
                      Statement balance on {formatDay(reconciliationData.balance_check.date)}
                    </div>
                    <div className="text-xl font-bold tabular-nums">{formatCurrency(reconciliationData.balance_check.statement)}</div>
                  </div>
                  <ArrowRight className="w-6 h-6 text-foreground-muted" />
                  <div>
                    <div className="text-sm text-foreground-muted">In the app that day</div>
                    <div className="text-xl font-bold tabular-nums">{formatCurrency(reconciliationData.balance_check.app)}</div>
                  </div>
                  <ArrowRight className="w-6 h-6 text-foreground-muted" />
                  <div>
                    <div className="text-sm text-foreground-muted">Difference</div>
                    <div className={`text-xl font-bold tabular-nums ${reconciliationData.balance_check.agrees ? 'text-success' : 'text-error'}`}>
                      {formatCurrency(reconciliationData.balance_check.difference)}
                    </div>
                  </div>
                </div>
                {!reconciliationData.balance_check.agrees && !reconciliationData.before_start && (
                  <p className="text-sm text-foreground-muted">
                    {reconciliationData.balance_check.last_agreed
                      ? `The balances last agreed at the end of ${formatDay(reconciliationData.balance_check.last_agreed)}: the lines below, from that day on, explain the difference.`
                      : 'The balances did not agree at the start either: check the account\'s opening balance, or start from an earlier statement.'}
                  </p>
                )}
              </div>
            ) : reconciliationData.csv_ending_balance !== null && selectedAccount && (
              <div className="mt-4 p-4 bg-surface rounded-lg">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-sm text-foreground-muted">Statement balance</div>
                    <div className="text-xl font-bold">{formatCurrency(reconciliationData.csv_ending_balance)}</div>
                  </div>
                  <ArrowRight className="w-6 h-6 text-foreground-muted" />
                  <div>
                    <div className="text-sm text-foreground-muted">Balance in the app</div>
                    <div className="text-xl font-bold">{formatCurrency(selectedAccount.balance)}</div>
                  </div>
                </div>
              </div>
            )}

            {!reconciliationData.balance_check && reconciliationData.csv_ending_balance === null && (
              <p className="mt-4 text-sm text-foreground-muted">
                This file does not give the account's balance, so only the lines are compared. You type the balance at the end, with "Mark as checked".
              </p>
            )}

            {reconciliationData.before_start && (
              <BeforeStartCard
                before={reconciliationData.before_start}
                comparing={uploadMutation.isPending}
                compareFrom={compareFrom}
                formatCurrency={formatCurrency}
                formatDay={formatDay}
                openEdit={openEdit}
                setDeleteCandidate={setDeleteCandidate}
              />
            )}

            {reconciliationData.balance_check && (
              <div className="mt-3 flex justify-end">
                <Button variant="outline" size="sm" onClick={compare} disabled={uploadMutation.isPending}>
                  Compare again
                </Button>
              </div>
            )}

            {reconciliationData.parse_errors && reconciliationData.parse_errors.length > 0 && (
              <div className="mt-4 p-4 bg-warning/10 rounded-lg">
                <div className="text-sm font-medium text-warning mb-2">Lines it could not read ({reconciliationData.parse_errors.length})</div>
                <div className="text-xs text-foreground-muted max-h-24 overflow-y-auto">
                  {reconciliationData.parse_errors.slice(0, 5).map((err, idx) => (
                    <div key={idx}>{err}</div>
                  ))}
                  {reconciliationData.parse_errors.length > 5 && (
                    <div>... and {reconciliationData.parse_errors.length - 5} more</div>
                  )}
                </div>
              </div>
            )}
          </Card>

          {/* Every account of the statement (Caisse d'Épargne): its balance on the
              statement's day, from the summary, against the app's. */}
          {reconciliationData.accounts_check && reconciliationData.accounts_check.length > 1 && (() => {
            const entries = reconciliationData.accounts_check;
            const differ = entries.filter((e) => e.app_account_id && !e.agrees).length;
            return (
              <Card className="p-6">
                <div data-testid="statement-accounts">
                <h2 className="text-lg font-semibold">
                  {differ === 0
                    ? 'All accounts on this statement agree with the app'
                    : `Accounts on this statement: ${differ} ${differ === 1 ? 'differs' : 'differ'} from the app`}
                </h2>
                <p className="text-sm text-foreground-muted mt-1 mb-4">
                  The balance of each account on {formatDay(entries[0].date)}, from the statement's summary, and the app's that day. Choose the app account once: it is remembered.
                </p>
                <div className="space-y-3">
                  {entries.map((entry) => {
                    const compared = String(entry.app_account_id) === selectedAccountId;
                    const checked = !!entry.checked_on && entry.checked_on >= entry.date;
                    return (
                      <div
                        key={entry.number}
                        className="grid grid-cols-1 md:grid-cols-[1fr_1.4fr_7rem_7rem_1.2fr] gap-3 items-center p-3 bg-surface rounded-lg"
                      >
                        <div>
                          <div className="font-medium">{entry.label}</div>
                          {/^\d+$/.test(entry.number) && (
                            <div className="text-xs text-foreground-muted">No. …{entry.number.slice(-4)}</div>
                          )}
                        </div>
                        <div>
                          <Select
                            value={entry.app_account_id ? String(entry.app_account_id) : 'none'}
                            onValueChange={(value) =>
                              statementAccountMutation.mutate({
                                number: entry.number,
                                accountId: value === 'none' ? null : parseInt(value),
                              })
                            }
                            disabled={statementAccountMutation.isPending || uploadMutation.isPending}
                          >
                            <SelectTrigger aria-label={`App account for ${entry.label}`}>
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="none">Not in the app</SelectItem>
                              <AccountOptions accounts={accountsData} />
                            </SelectContent>
                          </Select>
                          {entry.how === 'guessed' && (
                            <div className="text-xs text-foreground-muted mt-1">Recognised by its name: change it if it is not this one</div>
                          )}
                        </div>
                        <div className="md:text-right">
                          <div className="text-xs text-foreground-muted">Statement</div>
                          <div className="font-medium tabular-nums">{formatCurrency(entry.balance)}</div>
                        </div>
                        <div className="md:text-right">
                          <div className="text-xs text-foreground-muted">In the app</div>
                          <div className="font-medium tabular-nums">
                            {entry.app_balance !== null ? formatCurrency(entry.app_balance) : '—'}
                          </div>
                        </div>
                        <div className="md:text-right text-sm">
                          {!entry.app_account_id ? (
                            <span className="text-foreground-muted">Not compared</span>
                          ) : entry.agrees ? (
                            compared ? (
                              <span className="text-success">Agrees: this is the account compared above</span>
                            ) : checked ? (
                              <span className="text-success">Agrees, checked</span>
                            ) : (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => summaryCheckMutation.mutate(entry)}
                                disabled={summaryCheckMutation.isPending}
                              >
                                <Check className="w-4 h-4 mr-1" />
                                Agrees: mark as checked
                              </Button>
                            )
                          ) : (
                            <div className="space-y-1">
                              <div className="text-error">
                                The app is {formatCurrency(Math.abs(entry.difference || 0))} {(entry.difference || 0) < 0 ? 'below' : 'above'}
                              </div>
                              {!compared && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => compareOther(entry.app_account_id!)}
                                  disabled={uploadMutation.isPending}
                                >
                                  Compare its lines
                                </Button>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
                </div>
              </Card>
            );
          })()}

          {/* Shares check: the statement's buys and sales against the app's trades */}
          {reconciliationData.shares_check && reconciliationData.shares_check.length > 0 && (
            <Card className="p-6">
              <h2 className="text-lg font-semibold">
                {reconciliationData.shares_check.every((l) => Math.abs(l.difference) < 1e-6)
                  ? 'Shares bought: the app agrees with the statement'
                  : (() => {
                      const n = reconciliationData.shares_check.filter((l) => Math.abs(l.difference) >= 1e-6).length;
                      return `Shares bought: ${n} ${n === 1 ? 'security differs' : 'securities differ'} from the statement`;
                    })()}
              </h2>
              <p className="text-sm text-foreground-muted mt-1 mb-4">
                The number of shares bought (minus sold) in this period, by security. A missing purchase is in the list below: "Add" opens it as a trade.
              </p>
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Security</TableHead>
                      <TableHead className="text-right">On the statement</TableHead>
                      <TableHead className="text-right">In the app</TableHead>
                      <TableHead className="text-right">Difference</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {reconciliationData.shares_check.map((line) => {
                      const same = Math.abs(line.difference) < 1e-6;
                      return (
                        <TableRow key={line.isin}>
                          <TableCell>
                            <div>{line.name}</div>
                            <div className="text-xs text-foreground-muted">
                              {line.holding_id
                                ? `${line.isin} · ${line.account_name}`
                                : `${line.isin} · not in the app: add this security on the Holdings page`}
                            </div>
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {line.statement_shares} <span className="text-xs text-foreground-muted">({line.statement_trades})</span>
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {line.app_shares} <span className="text-xs text-foreground-muted">({line.app_trades})</span>
                          </TableCell>
                          <TableCell className={`text-right tabular-nums ${same ? 'text-success' : 'text-error'}`}>
                            {same ? 'Same' : line.difference.toFixed(6).replace(/0+$/, '')}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            </Card>
          )}

          {/* All Matches (Debug) - Collapsible */}
          {reconciliationData.match_details && reconciliationData.match_details.length > 0 && (
            <Card className="p-6">
              <details>
                <summary className="cursor-pointer text-lg font-semibold mb-4 flex items-center gap-2">
                  <CheckCircle className="w-5 h-5 text-success" />
                  All Matches ({reconciliationData.match_details.length}) - Click to expand
                </summary>
                <div className="mt-4">
                  {isMobile ? (
                    <div className="space-y-3">
                      {reconciliationData.match_details.map((detail, idx) => {
                        const isExpanded = expandedMatch === idx;
                        return (
                          <Card key={idx} className="p-4">
                            <div
                              className="flex items-center justify-between cursor-pointer"
                              onClick={() => setExpandedMatch(isExpanded ? null : idx)}
                            >
                              <div className="flex-1">
                                <div className="flex items-center gap-2 mb-1">
                                  <span className="text-sm text-foreground-muted">{detail.csv_date}</span>
                                  <ArrowRight className="w-4 h-4 text-foreground-muted" />
                                  <span className="text-sm font-mono text-foreground-muted">#{detail.system_id}</span>
                                </div>
                                <div className="flex items-center gap-3">
                                  <span className={`text-base font-medium ${detail.csv_amount < 0 ? 'text-error' : 'text-success'}`}>
                                    {formatCurrency(detail.csv_amount)}
                                  </span>
                                  <ArrowRight className="w-4 h-4 text-foreground-muted" />
                                  <span className={`text-base font-medium ${(detail.system_amount || 0) < 0 ? 'text-error' : 'text-success'}`}>
                                    {detail.system_amount !== null ? formatCurrency(detail.system_amount) : '-'}
                                  </span>
                                </div>
                              </div>
                              {isExpanded ? <ChevronUp className="w-5 h-5 text-foreground-muted" /> : <ChevronDown className="w-5 h-5 text-foreground-muted" />}
                            </div>
                            {isExpanded && (
                              <div className="mt-3 pt-3 border-t border-border space-y-2">
                                <div>
                                  <div className="text-xs text-foreground-muted">On the statement</div>
                                  <div className="text-sm">{detail.csv_description || '-'}</div>
                                </div>
                                <div>
                                  <div className="text-xs text-foreground-muted">Recipient in the app</div>
                                  <div className="text-sm">{detail.system_destinataire || '-'}</div>
                                  {purchasesNote(detail) ? (
                                    <div className="text-xs text-foreground-muted">{purchasesNote(detail)}</div>
                                  ) : null}
                                </div>
                                {detail.date_mismatch && (
                                  <div className="flex items-center gap-2 text-warning">
                                    <AlertTriangle className="w-4 h-4" />
                                    <span className="text-xs">Date mismatch ({detail.days_difference} days)</span>
                                  </div>
                                )}
                              </div>
                            )}
                          </Card>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Statement date</TableHead>
                            <TableHead className="text-right">Statement amount</TableHead>
                            <TableHead>On the statement</TableHead>
                            <TableHead>→</TableHead>
                            <TableHead>App line</TableHead>
                            <TableHead>App date</TableHead>
                            <TableHead className="text-right">App amount</TableHead>
                            <TableHead>Recipient</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {reconciliationData.match_details.map((detail, idx) => (
                            <TableRow key={idx}>
                              <TableCell className="whitespace-nowrap">{detail.csv_date}</TableCell>
                              <TableCell className={`text-right font-medium ${detail.csv_amount < 0 ? 'text-error' : 'text-success'}`}>
                                {formatCurrency(detail.csv_amount)}
                              </TableCell>
                              <TableCell className="truncate" title={detail.csv_description}>
                                {detail.csv_description || '-'}
                              </TableCell>
                              <TableCell><ArrowRight className="w-4 h-4 text-foreground-muted" /></TableCell>
                              <TableCell className="font-mono text-sm">#{detail.system_id}</TableCell>
                              <TableCell className="whitespace-nowrap">{detail.system_date || '-'}</TableCell>
                              <TableCell className={`text-right font-medium ${(detail.system_amount || 0) < 0 ? 'text-error' : 'text-success'}`}>
                                {detail.system_amount !== null ? formatCurrency(detail.system_amount) : '-'}
                              </TableCell>
                              <TableCell className="truncate" title={detail.system_destinataire || ''}>
                                {detail.system_destinataire || '-'}
                                {purchasesNote(detail) ? (
                                  <div className="text-xs text-foreground-muted">{purchasesNote(detail)}</div>
                                ) : null}
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  )}
                </div>
              </details>
            </Card>
          )}

          {/* Missing from System Table */}
          {missingFromSystem.length > 0 && (
            <Card className="p-6">
              <h2 className="text-lg font-semibold mb-4 flex items-center gap-2">
                <AlertTriangle className="w-5 h-5 text-warning" />
                On the statement, not in the app ({missingFromSystem.length})
              </h2>
              <p className="text-sm text-foreground-muted mb-4">
                Add each one, or link it to a line you entered differently. Purchases of shares open as an investment trade.
              </p>

              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Date</TableHead>
                      <TableHead>Type</TableHead>
                      <TableHead className="text-right">Amount</TableHead>
                      <TableHead hiddenOnMobile>Description</TableHead>
                      <TableHead className="text-center">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {missingFromSystem.map((idx) => {
                      const tx = reconciliationData.csv_transactions[idx];
                      return (
                        <TableRow key={idx}>
                          <TableCell className="whitespace-nowrap">{tx.original_date}</TableCell>
                          <TableCell>
                            <Badge variant="outline">{tx.type}</Badge>
                          </TableCell>
                          <TableCell className={`text-right font-medium ${tx.amount < 0 ? 'text-error' : 'text-success'}`}>
                            {formatCurrency(tx.amount)}
                          </TableCell>
                          <TableCell hiddenOnMobile title={tx.description}>
                            {tx.description}
                            {(tx.kind === 'dividend' || tx.kind === 'tax') && tx.security && (
                              <span className="font-medium">: {tx.security}</span>
                            )}
                            {(() => {
                              const hint = bankHint(idx);
                              if (hint?.kind === 'cancels_out' && hint.with_index !== undefined) {
                                const other = reconciliationData.csv_transactions[hint.with_index];
                                if (tx.other_account_name) {
                                  return (
                                    <div className="text-xs text-foreground-muted mt-1">
                                      {other.amount > 0 ? 'Came back from' : 'Sent back to'} your account {tx.other_account_name} on {formatDay(other.date)} ({formatCurrency(other.amount)}): together they change nothing on either account. Add both as transfers only to keep them in the history.
                                    </div>
                                  );
                                }
                                return (
                                  <div className="text-xs text-foreground-muted mt-1">
                                    Sent back by the same person on {formatDay(other.date)} ({formatCurrency(other.amount)}): together they change nothing, there is nothing to add.
                                  </div>
                                );
                              }
                              if (hint?.kind === 'savings_pot' && hint.net !== undefined) {
                                return (
                                  <div className="text-xs text-foreground-muted mt-1">
                                    Money to or from your savings pot: its {hint.count} lines come to {formatCurrency(hint.net)} together, the interest it earned. Add that once, as income, and they all count as found.
                                  </div>
                                );
                              }
                              if (hint?.kind === 'trade_cost' && hint.missing !== undefined) {
                                return (
                                  <div className="text-xs text-warning mt-1">
                                    The purchase is in the app without {formatCurrency(hint.missing)} of tax or fees: see "In the app, not on the statement"
                                  </div>
                                );
                              }
                              if (hint?.kind === 'ipo' && hint.with_index !== undefined && hint.net !== undefined) {
                                const other = reconciliationData.csv_transactions[hint.with_index];
                                return (
                                  <div className="text-xs text-foreground-muted mt-1">
                                    Shares of a new listing: with the line of {formatDay(other.date)} ({formatCurrency(other.amount)}), {formatCurrency(hint.net)} paid for the shares, tax included. Add it once, as the purchase.
                                  </div>
                                );
                              }
                              if (hint?.kind === 'amount_differs') {
                                return (
                                  <div className="text-xs text-warning mt-1">
                                    Probably the line entered with a different amount (see "Not on the statement")
                                  </div>
                                );
                              }
                              if (hint?.kind === 'other_account' && hint.transaction) {
                                const row = hint.transaction;
                                return (
                                  <div className="text-xs text-warning mt-1">
                                    Probably entered on {hint.account_name}: {formatDay(row.transaction_date)}, {row.destinataire || row.description || row.type_name}, {formatCurrency(row.amount)}. Open it to change its account, then Compare again.
                                  </div>
                                );
                              }
                              if (tx.other_account_name) {
                                return (
                                  <div className="text-xs text-foreground-muted mt-1">
                                    A transfer {tx.amount < 0 ? 'to' : 'from'} your account {tx.other_account_name}: Add enters it as one.
                                  </div>
                                );
                              }
                              return null;
                            })()}
                          </TableCell>
                          <TableCell>
                            <div className="flex gap-2 justify-center">
                              {(() => {
                                const hint = bankHint(idx);
                                return hint?.kind === 'other_account' && hint.transaction ? (
                                  <Button size="sm" variant="outline" onClick={() => openEdit(hint.transaction)}>
                                    <Pencil className="w-4 h-4 mr-1" /> Open it
                                  </Button>
                                ) : null;
                              })()}
                              <Button size="sm" onClick={() => handleAddTransaction(idx)}>
                                <Plus className="w-4 h-4 mr-1" /> Add
                              </Button>
                              <Button size="sm" variant="outline" onClick={() => openLinkDialog(idx)}>
                                <Link2 className="w-4 h-4 mr-1" /> Link
                              </Button>
                              <Button size="sm" variant="ghost" onClick={() => handleIgnoreCsv(idx)}>
                                <EyeOff className="w-4 h-4 mr-1" /> Ignore
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            </Card>
          )}

          {/* Not in CSV Table */}
          {notInCsv.length > 0 && (
            <Card className="p-6">
              <h2 className="text-lg font-semibold mb-4 flex items-center gap-2">
                <XCircle className="w-5 h-5 text-error" />
                In the app, not on the statement ({notInCsv.length})
              </h2>
              <p className="text-sm text-foreground-muted mb-4">
                Lines the bank does not show in this period. Delete a line entered twice; correct a wrong amount; flag the others to look at later.
              </p>

              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Date</TableHead>
                      <TableHead>Category</TableHead>
                      <TableHead className="text-right">Amount</TableHead>
                      <TableHead hiddenOnMobile>Recipient</TableHead>
                      <TableHead className="text-center">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {notInCsv.map((id) => {
                      const tx = reconciliationData.system_transactions.find((t) => t.id === id);
                      if (!tx) return null;
                      return (
                        <TableRow key={id}>
                          <TableCell className="whitespace-nowrap">
                            {formatDate(tx.transaction_date)}
                          </TableCell>
                          <TableCell>
                            <Badge>{tx.type_name}</Badge>
                            {tx.subtype_name && (
                              <span className="text-xs text-foreground-muted ml-1">/ {tx.subtype_name}</span>
                            )}
                          </TableCell>
                          <TableCell className={`text-right font-medium ${tx.amount < 0 ? 'text-error' : 'text-success'}`}>
                            {formatCurrency(tx.amount)}
                          </TableCell>
                          <TableCell hiddenOnMobile title={tx.destinataire || ''}>
                            {tx.destinataire || '-'}
                            <TransactionNote transaction={tx} className="block text-xs mt-0.5" />
                            {(() => {
                              const hint = appHint(id);
                              if (hint?.kind === 'duplicate' && hint.other_date) {
                                return (
                                  <div className="text-xs text-warning mt-1">
                                    Probably entered twice: the same amount and payee on {formatDay(hint.other_date)} is on the statement
                                  </div>
                                );
                              }
                              if (hint?.kind === 'trade_cost' && hint.missing !== undefined && hint.bank_amount !== undefined) {
                                return (
                                  <div className="mt-1 space-y-1">
                                    <div className="text-xs text-warning">
                                      The bank took {formatCurrency(Math.abs(hint.bank_amount))} for this purchase: {formatCurrency(hint.missing)} of tax or fees is missing from the trade
                                    </div>
                                    <div className="text-xs text-foreground-muted">
                                      {hint.reason === 'savings_plan'
                                        ? 'Our rule (not the bank\'s): savings plans have no fee at Trade Republic, so this is probably tax.'
                                        : hint.reason === 'order_fee'
                                          ? 'Our rule (not the bank\'s): an order at Trade Republic pays a 1 € fee, so this is probably fees.'
                                          : 'Our rule cannot tell: the statement does not say whether it is tax or fees. Choose.'}
                                    </div>
                                  </div>
                                );
                              }
                              if (hint?.kind === 'amount_differs' && hint.bank_amount !== undefined) {
                                return (
                                  <div className="text-xs text-warning mt-1">
                                    The statement says {formatCurrency(hint.bank_amount)}: the amount entered is probably wrong
                                  </div>
                                );
                              }
                              return null;
                            })()}
                          </TableCell>
                          <TableCell>
                            <div className="flex gap-2 justify-center">
                              {appHint(id)?.kind === 'duplicate' && (
                                <Button size="sm" variant="destructive" onClick={() => setDeleteCandidate(tx)}>
                                  <Trash2 className="w-4 h-4 mr-1" /> Delete
                                </Button>
                              )}
                              {(() => {
                                const hint = appHint(id);
                                if (hint?.kind !== 'trade_cost' || !hint.trade_id || hint.missing === undefined) return null;
                                return (['fees', 'tax'] as const).map((as) => (
                                  <Button
                                    key={as}
                                    size="sm"
                                    variant={hint.suggest === as ? 'default' : 'outline'}
                                    disabled={tradeCostMutation.isPending || uploadMutation.isPending}
                                    onClick={() =>
                                      tradeCostMutation.mutate({ trade_id: hint.trade_id!, amount: hint.missing!, add_as: as })
                                    }
                                  >
                                    Add {formatCurrency(hint.missing!)} as {as}
                                  </Button>
                                ));
                              })()}
                              {appHint(id)?.kind === 'amount_differs' && (
                                <Button size="sm" onClick={() => openEdit(tx)}>
                                  <Pencil className="w-4 h-4 mr-1" /> Correct
                                </Button>
                              )}
                              <Button size="sm" variant="outline" onClick={() => openLinkFromApp(id)}>
                                <Link2 className="w-4 h-4 mr-1" /> Link
                              </Button>
                              <Button
                                size="sm"
                                variant="warning"
                                onClick={() => flagMutation.mutate(id)}
                                disabled={flagMutation.isPending}
                              >
                                <Flag className="w-4 h-4 mr-1" /> Flag
                              </Button>
                              <Button size="sm" variant="ghost" onClick={() => handleIgnoreSystem(id)}>
                                <EyeOff className="w-4 h-4 mr-1" /> Ignore
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            </Card>
          )}

          {/* Linked Pairs Table */}
          {linkedPairs.size > 0 && (
            <Card className="p-6">
              <h2 className="text-lg font-semibold mb-4 flex items-center gap-2">
                <Link2 className="w-5 h-5 text-info" />
                Linked ({linkedPairs.size})
              </h2>
              <p className="text-sm text-foreground-muted mb-4">
                These CSV rows were manually matched to existing system transactions for this session.
              </p>

              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Statement date</TableHead>
                      <TableHead className="text-right">Statement amount</TableHead>
                      <TableHead hiddenOnMobile>On the statement</TableHead>
                      <TableHead>→</TableHead>
                      <TableHead>In the app</TableHead>
                      <TableHead className="text-right">App amount</TableHead>
                      <TableHead className="text-center">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {Array.from((linkedPairs as Map<number, number>).entries()).map(([csvIndex, systemId]) => {
                      const csvTx = reconciliationData.csv_transactions[csvIndex];
                      const sysTx = reconciliationData.system_transactions.find((t) => t.id === systemId);
                      if (!csvTx) return null;
                      return (
                        <TableRow key={csvIndex}>
                          <TableCell className="whitespace-nowrap">{csvTx.original_date}</TableCell>
                          <TableCell className={`text-right font-medium ${csvTx.amount < 0 ? 'text-error' : 'text-success'}`}>
                            {formatCurrency(csvTx.amount)}
                          </TableCell>
                          <TableCell hiddenOnMobile title={csvTx.description}>
                            {csvTx.description || '-'}
                          </TableCell>
                          <TableCell><ArrowRight className="w-4 h-4 text-foreground-muted" /></TableCell>
                          <TableCell className="font-mono text-sm whitespace-nowrap">
                            #{systemId}
                            {sysTx && (
                              <span className="ml-1 font-sans text-foreground-muted">
                                {sysTx.destinataire || sysTx.type_name || ''}
                              </span>
                            )}
                          </TableCell>
                          <TableCell className={`text-right font-medium ${(sysTx?.amount || 0) < 0 ? 'text-error' : 'text-success'}`}>
                            {sysTx ? formatCurrency(sysTx.amount) : '-'}
                          </TableCell>
                          <TableCell>
                            <div className="flex justify-center">
                              <Button size="sm" variant="ghost" onClick={() => handleUnlink(csvIndex)}>
                                <X className="w-4 h-4 mr-1" /> Unlink
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            </Card>
          )}

          {/* Complete Section */}
          <Card className="p-6">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-lg font-semibold">Done with this statement?</h2>
                <p className="text-sm text-foreground-muted">
                  Mark the account as checked on the statement's last day: the next import starts the day after.
                </p>
              </div>
              <Button size="lg" onClick={() => setCompleteDialog(true)}>
                <CheckCircle className="w-5 h-5 mr-2" />
                Mark as checked
              </Button>
            </div>
          </Card>
        </>
      )}
    </>
  );
}
