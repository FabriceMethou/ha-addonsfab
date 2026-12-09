// The phone app, served by this server: download it (to install it on a new
// phone), and, for an administrator, upload a new version that the phones
// then offer to install by themselves (app/backend/api/phone_app.py).
import { formatDate } from "../lib/utils";
import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, Upload } from "lucide-react";
import { Button, Card } from "./shadcn";
import { phoneAppAPI } from "../services/api";
import { useToast } from "../contexts/ToastContext";
import { useAuth } from "../contexts/AuthContext";

// Always text: FastAPI sends a list of problems for an invalid request, and
// rendering that list would blank the page.
const errorText = (e: any): string => {
  const detail = e?.response?.data?.detail;
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) return detail.map((d: any) => d?.msg ?? String(d)).join("; ");
  return e?.message || "Unknown error";
};

export default function PhoneAppCard() {
  const { user } = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [downloading, setDownloading] = useState(false);

  const { data: latest } = useQuery({
    queryKey: ["phone-app-latest"],
    queryFn: async () => (await phoneAppAPI.latest()).data,
  });

  const upload = useMutation({
    mutationFn: (file: File) => phoneAppAPI.upload(file),
    onSuccess: (r: any) => {
      queryClient.invalidateQueries({ queryKey: ["phone-app-latest"] });
      toast.success(`Phone app ${r.data.version_name} uploaded. The phones will offer it.`);
    },
    onError: (e: any) => toast.error(errorText(e)),
  });

  const download = async () => {
    setDownloading(true);
    try {
      const r = await phoneAppAPI.download();
      const url = window.URL.createObjectURL(new Blob([r.data]));
      const link = document.createElement("a");
      link.href = url;
      link.download = `myfinance-${latest?.version_name}.apk`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setDownloading(false);
    }
  };

  return (
    <Card className="p-5 rounded-xl border border-border bg-card/70">
      <h2 className="text-lg font-semibold text-foreground mb-1">Phone app (Android)</h2>
      <p className="text-sm text-foreground-muted mb-4">
        {latest?.available
          ? `Version ${latest.version_name}, uploaded ${formatDate(latest.uploaded_at)}. ` +
            "Phones with the app offer each new version by themselves."
          : "No phone app uploaded yet."}
      </p>
      <div className="flex flex-wrap gap-2">
        {latest?.available && (
          <Button variant="outline" onClick={download} disabled={downloading}>
            <Download className="w-4 h-4 mr-2" />
            {downloading ? "Downloading…" : `Download ${latest.version_name}`}
          </Button>
        )}
        {user?.is_admin && (
          <>
            <input
              ref={input}
              type="file"
              accept=".apk,application/vnd.android.package-archive"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) upload.mutate(file);
                e.target.value = "";
              }}
            />
            <Button variant={latest?.available ? "outline" : "default"} onClick={() => input.current?.click()} disabled={upload.isPending}>
              <Upload className="w-4 h-4 mr-2" />
              {upload.isPending ? "Uploading…" : "Upload a new version"}
            </Button>
          </>
        )}
      </div>
      {latest?.available && (
        <p className="text-xs text-foreground-muted mt-3">
          To install it on a new phone: download it on the phone, open the file, and allow
          installing from that app when Android asks.
        </p>
      )}
    </Card>
  );
}
