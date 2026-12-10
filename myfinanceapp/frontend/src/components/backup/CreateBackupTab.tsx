import { Input, Card, Button } from "../shadcn";
import { CheckCircle, Download } from "lucide-react";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { backupsAPI } from "../../services/api";
import { useToast } from "../../contexts/ToastContext";
import { errorText } from "./shared";

/** Make a backup, import one, or download all the data as CSV files. */
export default function CreateBackupTab() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [description, setDescription] = useState("");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [exporting, setExporting] = useState(false);
  const createMutation = useMutation({
    mutationFn: (data: { backup_type: string; description: string }) => backupsAPI.create(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["backups"] });
      setDescription("");
      toast.success("Backup created successfully!");
    },
    onError: (error: any) => {
      console.error("Failed to create backup:", error);
      toast.error(`Failed to create backup: ${errorText(error)}`);
    },
  });
  const uploadMutation = useMutation({
    mutationFn: (file: File) => backupsAPI.upload(file),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["backups"] });
      setSelectedFile(null);
      toast.success("Backup imported successfully!");
    },
    onError: (error: any) => {
      console.error("Failed to upload backup:", error);
      toast.error(`Failed to upload backup: ${errorText(error)}`);
    },
  });

  const handleCreateBackup = () =>
    createMutation.mutate({ backup_type: "manual", description: description || "Manual backup" });

  const handleFileSelect = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      if (file.name.endsWith(".db") || file.name.endsWith(".db.gz")) {
        setSelectedFile(file);
      } else {
        toast.error("Invalid file type. Please select a .db or .db.gz file.");
        event.target.value = "";
      }
    }
  };

  const handleUploadBackup = () => {
    if (selectedFile) uploadMutation.mutate(selectedFile);
  };

  const handleExportAll = async () => {
    setExporting(true);
    try {
      const response = await backupsAPI.exportAll();
      const disposition: string = response.headers?.["content-disposition"] || "";
      const name = /filename="([^"]+)"/.exec(disposition)?.[1] || "myfinance-data.zip";
      const url = window.URL.createObjectURL(new Blob([response.data], { type: "application/zip" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = name;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(url);
    } catch (error: any) {
      // A blob response carries the server's message as text.
      let detail = error.message;
      try {
        detail = JSON.parse(await error.response?.data?.text())?.detail || detail;
      } catch {
        // keep the generic message
      }
      toast.error(`Could not download your data: ${detail}`);
    } finally {
      setExporting(false);
    }
  };

  return (
    <>
      <Card className="p-5 mt-4 rounded-xl border border-border bg-card/70">
        <div className="flex flex-col md:flex-row md:items-center gap-4 justify-between">
          <div>
            <h2 className="text-lg font-semibold text-foreground mb-2">Download all my data</h2>
            <p className="text-sm text-foreground-muted max-w-2xl">
              A zip of spreadsheet files with everything you entered: accounts, lines,
              categories, budgets, envelopes, investments and debts. Opens in Excel or
              LibreOffice. Passwords and sign-in details are not included.
            </p>
          </div>
          <Button onClick={handleExportAll} disabled={exporting} variant="outline" className="flex-shrink-0">
            <Download className="w-4 h-4 mr-2" />
            {exporting ? 'Preparing…' : 'Download all my data'}
          </Button>
        </div>
      </Card>

      <Card className="p-5 mt-6 rounded-xl border border-border bg-card/70">
        <h2 className="text-lg font-semibold text-foreground mb-2">Create a backup</h2>
        <p className="text-sm text-foreground-muted mb-6">
          Create a backup of your entire database including all transactions, accounts, and settings.
        </p>

        <div className="flex flex-col sm:flex-row sm:items-end gap-3">
          <div className="flex-1 max-w-xl">
            <label htmlFor="backup-note" className="text-sm font-medium text-foreground mb-2 block">
              Note (optional)
            </label>
            <Input
              id="backup-note"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Before the big import"
            />
          </div>
          <div>
            <Button
              onClick={handleCreateBackup}
              disabled={createMutation.isPending}
            >
              {createMutation.isPending ? 'Creating…' : 'Create backup'}
            </Button>
          </div>
        </div>

        {createMutation.isSuccess && (
          <div className="mt-4 p-4 rounded-lg bg-success/10 border border-success/20">
            <div className="flex items-center gap-2 text-success">
              <CheckCircle className="w-5 h-5" />
              <span className="font-semibold">Backup created</span>
            </div>
            <p className="text-sm text-foreground-muted mt-1">
              It is listed in the History tab.
            </p>
          </div>
        )}

        {createMutation.isError && (
          <div className="mt-4 p-4 rounded-lg bg-error/10 border border-error/20">
            <p className="text-error">Failed to create backup. Please try again.</p>
          </div>
        )}
      </Card>

      <Card className="p-5 mt-6 rounded-xl border border-border bg-card/70">
        <h2 className="text-lg font-semibold text-foreground mb-2">Import a backup</h2>
        <p className="text-sm text-foreground-muted mb-6">
          Upload an existing backup file (.db or .db.gz) to import it into your backup list.
        </p>

        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <input
            id="backup-file"
            type="file"
            accept=".db,.db.gz"
            onChange={handleFileSelect}
            className="peer sr-only"
          />
          <label
            htmlFor="backup-file"
            className="inline-flex items-center h-10 px-4 rounded-lg border border-border bg-surface text-sm font-medium text-foreground cursor-pointer hover:bg-surface-hover peer-focus-visible:ring-2 peer-focus-visible:ring-primary w-fit"
          >
            {selectedFile ? "Choose another file" : "Choose a backup file"}
          </label>
          <span className="text-sm text-foreground-muted flex-1 min-w-0 truncate">
            {selectedFile
              ? `${selectedFile.name} (${(selectedFile.size / 1024 / 1024).toFixed(2)} MB)`
              : "No file chosen"}
          </span>
          <div>
            <Button
              onClick={handleUploadBackup}
              disabled={!selectedFile || uploadMutation.isPending}
            >
              {uploadMutation.isPending ? 'Importing…' : 'Import'}
            </Button>
          </div>
        </div>

        {uploadMutation.isSuccess && (
          <div className="mt-4 p-4 rounded-lg bg-success/10 border border-success/20">
            <div className="flex items-center gap-2 text-success">
              <CheckCircle className="w-5 h-5" />
              <span className="font-semibold">Backup imported</span>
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
