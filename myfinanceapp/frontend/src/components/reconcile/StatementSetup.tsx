import { AccountOptions } from "../AccountOptions";
import { Card, Button, Input, Label, Spinner, Select, SelectContent, SelectTrigger, SelectValue } from "../shadcn";
import { FileSpreadsheet, X } from "lucide-react";
import type { Action, StatementPreview } from "./shared";

interface Props {
  accountsData: any[] | undefined;
  selectedAccountId: string;
  setSelectedAccountId: (id: string) => void;
  selectedFile: File | null;
  setSelectedFile: (file: File | null) => void;
  handleFileChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  preview: StatementPreview | undefined;
  previewLoading: boolean;
  showDates: boolean;
  setShowDates: (show: boolean) => void;
  startDate: string;
  setStartDate: (day: string) => void;
  endDate: string;
  setEndDate: (day: string) => void;
  formatDay: (day: string) => string;
  compare: () => void;
  inspectMutation: Pick<Action, "isPending">;
  uploadMutation: Pick<Action, "isPending">;
}

/** Step one: the account, the statement file and the dates it covers. */
export default function StatementSetup({ accountsData, compare, endDate, formatDay, handleFileChange, inspectMutation, preview, previewLoading, selectedAccountId, selectedFile, setEndDate, setSelectedAccountId, setSelectedFile, setShowDates, setStartDate, showDates, startDate, uploadMutation }: Props) {
  return (
    <>
      <Card className="p-6">
        <h2 className="text-lg font-semibold mb-4">Your statement</h2>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Account Selection */}
          <div className="space-y-2">
            <Label htmlFor="account">Account</Label>
            <Select value={selectedAccountId || undefined} onValueChange={setSelectedAccountId}>
              <SelectTrigger id="account">
                <SelectValue placeholder="Choose the account" />
              </SelectTrigger>
              <SelectContent>
                <AccountOptions accounts={accountsData} />
              </SelectContent>
            </Select>
          </div>

          {/* File Upload */}
          <div className="space-y-2">
            <Label htmlFor="csv-file">Statement file</Label>
            {/* The native input stays for keyboards and tests; the label is what shows. */}
            <div className="flex items-center gap-3 h-10">
              <input
                id="csv-file"
                type="file"
                accept=".csv,.pdf"
                onChange={handleFileChange}
                className="peer sr-only"
              />
              <label
                htmlFor="csv-file"
                className="inline-flex items-center h-10 px-4 rounded-lg border border-border bg-surface text-sm font-medium text-foreground cursor-pointer hover:bg-surface-hover peer-focus-visible:ring-2 peer-focus-visible:ring-primary"
              >
                {selectedFile ? "Choose another file" : "Choose a file"}
              </label>
              {!selectedFile && <span className="text-sm text-foreground-muted">No file chosen</span>}
            </div>
            <p className="text-xs text-foreground-muted">
              Your bank's CSV file (Revolut's and Caisse d'Épargne's included), or the PDF statement of Trade Republic or Caisse d'Épargne
            </p>
          </div>
        </div>

        {/* The dates come from the file; changing them is the exception. */}
        {selectedAccountId && selectedFile && (
          <div className="mt-4 text-sm" data-testid="statement-preview">
            {previewLoading ? (
              <span className="text-foreground-muted">Reading the dates of the statement…</span>
            ) : preview ? (
              <>
                <p>
                  {preview.bank ? `${preview.bank} statement` : 'Statement'}
                  {preview.first_day && preview.last_day
                    ? ` from ${formatDay(preview.first_day)} to ${formatDay(preview.last_day)}`
                    : ''}
                  {preview.lines > 0
                    ? `, ${preview.lines} ${preview.lines === 1 ? 'line' : 'lines'} for this account.`
                    : preview.other_accounts > 0
                      ? '. No lines for this account this time: its balance is checked from the statement\'s summary.'
                      : '.'}
                </p>
                {!showDates && (
                  <p className="text-foreground-muted">
                    {preview.first_day && preview.start > preview.first_day
                      ? `Compares from ${formatDay(preview.start)}, the day after your last check that agreed, to ${formatDay(preview.end)}.`
                      : `Compares the whole statement${preview.last_check ? ` (your last check that agreed: ${formatDay(preview.last_check)})` : ''}.`}{' '}
                    <button
                      type="button"
                      className="text-primary underline underline-offset-2"
                      onClick={() => {
                        setStartDate(preview.start);
                        setEndDate(preview.end);
                        setShowDates(true);
                      }}
                    >
                      Change the dates
                    </button>
                  </p>
                )}
              </>
            ) : (
              !showDates && (
                <p className="text-foreground-muted">
                  The dates are read from the file when you compare.{' '}
                  <button
                    type="button"
                    className="text-primary underline underline-offset-2"
                    onClick={() => setShowDates(true)}
                  >
                    Choose the dates
                  </button>
                </p>
              )
            )}
          </div>
        )}

        {showDates && (
          <div className="mt-4 grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
            <div className="space-y-2">
              <Label htmlFor="start-date">From</Label>
              <Input
                id="start-date"
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="end-date">To</Label>
              <Input
                id="end-date"
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
              />
            </div>
            <Button
              variant="ghost"
              onClick={() => {
                setStartDate('');
                setEndDate('');
                setShowDates(false);
              }}
            >
              Use the dates of the statement
            </Button>
          </div>
        )}

        {selectedFile && (
          <div className="mt-4 p-3 bg-surface rounded-lg flex items-center justify-between">
            <div className="flex items-center gap-2">
              <FileSpreadsheet className="w-5 h-5 text-foreground-muted" aria-hidden />
              <span className="text-sm">{selectedFile.name}</span>
              <span className="text-xs text-foreground-muted">
                ({(selectedFile.size / 1024).toFixed(1)} KB)
              </span>
            </div>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Remove the file"
              onClick={() => setSelectedFile(null)}
            >
              <X className="w-4 h-4" />
            </Button>
          </div>
        )}

        <div className="mt-4 flex justify-end">
          <Button
            onClick={compare}
            disabled={
              !selectedAccountId ||
              !selectedFile ||
              uploadMutation.isPending ||
              inspectMutation.isPending
            }
          >
            {uploadMutation.isPending || inspectMutation.isPending ? (
              <>
                <Spinner className="w-4 h-4 mr-2" />
                Comparing…
              </>
            ) : (
              "Upload and compare"
            )}
          </Button>
        </div>
      </Card>
    </>
  );
}
