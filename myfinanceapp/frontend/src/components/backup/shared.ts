// Backup: the list and the small helpers its tabs share.
import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { backupsAPI } from "../../services/api";

/** Every backup, newest first. */
export function useBackups() {
  return useQuery({
    queryKey: ["backups"],
    queryFn: async () => (await backupsAPI.getAll()).data.backups,
  });
}

export const errorText = (error: any) =>
  error.response?.data?.detail || error.message || "Unknown error";

export const formatDate = (dateString: string) => {
  try {
    return format(new Date(dateString), "d MMM yyyy, HH:mm");
  } catch {
    return dateString;
  }
};

export const formatSize = (bytes: number) => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(2)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
};

/** Downloads one backup file; `onError` gets the message to show. */
export async function downloadBackup(backup: any, onError: (message: string) => void) {
  try {
    const response = await backupsAPI.download(backup.id);
    const url = window.URL.createObjectURL(new Blob([response.data], { type: "application/octet-stream" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `backup_${backup.id}_${formatDate(backup.timestamp).replace(/[,:]/g, "-")}.db${backup.compressed ? ".gz" : ""}`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.URL.revokeObjectURL(url);
  } catch (error: any) {
    console.error("Failed to download backup:", error);
    onError(`Failed to download backup: ${errorText(error)}`);
  }
}
