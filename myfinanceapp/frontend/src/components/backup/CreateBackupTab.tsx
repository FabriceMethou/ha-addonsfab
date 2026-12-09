import { Card, Button } from "../shadcn";
import { Archive, CheckCircle, Download, Upload } from "lucide-react";

/** Moved out of the page unchanged; every prop is the page's own. */
export default function CreateBackupTab(props: any) {
  const { createMutation, description, exporting, handleCreateBackup, handleExportAll, handleFileSelect, handleUploadBackup, selectedFile, setDescription, uploadMutation } = props;
  return (
    <>
      <Card className="p-6 mt-4">
        <div className="flex flex-col md:flex-row md:items-center gap-4 justify-between">
          <div>
            <h2 className="text-lg font-semibold text-foreground mb-2">Download all my data</h2>
            <p className="text-sm text-foreground-muted max-w-2xl">
              A zip of spreadsheet files with everything you entered: accounts, lines,
              categories, budgets, envelopes, investments and debts. Opens in Excel or
              LibreOffice. Passwords and sign-in details are not included.
            </p>
          </div>
          <Button onClick={handleExportAll} disabled={exporting} size="lg" className="md:w-64 flex-shrink-0">
            <Download className="w-4 h-4 mr-2" />
            {exporting ? 'Preparing…' : 'Download all my data'}
          </Button>
        </div>
      </Card>

      <Card className="p-6 mt-6">
        <h2 className="text-lg font-semibold text-foreground mb-2">Create New Backup</h2>
        <p className="text-sm text-foreground-muted mb-6">
          Create a backup of your entire database including all transactions, accounts, and settings.
        </p>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="md:col-span-2">
            <label className="text-sm font-medium text-foreground mb-2 block">
              Backup Description (Optional)
            </label>
            <textarea
              className="w-full px-3 py-2 rounded-lg border border-border bg-background text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-primary/50"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="e.g., Before major update"
              rows={3}
            />
          </div>
          <div className="flex items-start">
            <Button
              onClick={handleCreateBackup}
              disabled={createMutation.isPending}
              className="w-full"
              size="lg"
            >
              <Archive className="w-4 h-4 mr-2" />
              {createMutation.isPending ? 'Creating...' : 'Create Backup'}
            </Button>
          </div>
        </div>

        {createMutation.isSuccess && (
          <div className="mt-4 p-4 rounded-lg bg-success/10 border border-success/20">
            <div className="flex items-center gap-2 text-success">
              <CheckCircle className="w-5 h-5" />
              <span className="font-semibold">Backup Created Successfully!</span>
            </div>
            <p className="text-sm text-foreground-muted mt-1">
              Your backup has been created and is available in the Backup History tab.
            </p>
          </div>
        )}

        {createMutation.isError && (
          <div className="mt-4 p-4 rounded-lg bg-error/10 border border-error/20">
            <p className="text-error">Failed to create backup. Please try again.</p>
          </div>
        )}
      </Card>

      <Card className="p-6 mt-6">
        <h2 className="text-lg font-semibold text-foreground mb-2">Import Backup</h2>
        <p className="text-sm text-foreground-muted mb-6">
          Upload an existing backup file (.db or .db.gz) to import it into your backup list.
        </p>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="md:col-span-2">
            <label className="text-sm font-medium text-foreground mb-2 block">
              Select Backup File
            </label>
            <input
              type="file"
              accept=".db,.db.gz"
              onChange={handleFileSelect}
              className="w-full px-3 py-2 rounded-lg border border-border bg-background text-foreground file:mr-4 file:py-2 file:px-4 file:rounded-lg file:border-0 file:text-sm file:font-semibold file:bg-primary file:text-primary-foreground hover:file:bg-primary/90 cursor-pointer"
            />
            {selectedFile && (
              <p className="text-sm text-foreground-muted mt-2">
                Selected: {selectedFile.name} ({(selectedFile.size / 1024 / 1024).toFixed(2)} MB)
              </p>
            )}
          </div>
          <div className="flex items-start">
            <Button
              onClick={handleUploadBackup}
              disabled={!selectedFile || uploadMutation.isPending}
              className="w-full"
              size="lg"
            >
              <Upload className="w-4 h-4 mr-2" />
              {uploadMutation.isPending ? 'Uploading...' : 'Import Backup'}
            </Button>
          </div>
        </div>

        {uploadMutation.isSuccess && (
          <div className="mt-4 p-4 rounded-lg bg-success/10 border border-success/20">
            <div className="flex items-center gap-2 text-success">
              <CheckCircle className="w-5 h-5" />
              <span className="font-semibold">Backup Imported Successfully!</span>
            </div>
            <p className="text-sm text-foreground-muted mt-1">
              Your backup has been imported and is available in the Backup History tab.
            </p>
          </div>
        )}
      </Card>
    </>
  );
}
