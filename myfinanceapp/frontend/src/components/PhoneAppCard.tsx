// The phone app, served by this server: download it (to install it on a new
// phone), and, for an administrator, upload a new version that the phones
// then offer to install by themselves (app/backend/api/phone_app.py).
import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, Smartphone, Upload } from "lucide-react";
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
    <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
      <div className="flex items-center gap-2 mb-1">
        <Smartphone className="w-5 h-5 text-primary" />
        <h2 className="text-lg font-semibold text-foreground">Phone app (Android)</h2>
      </div>
      <p className="text-sm text-foreground-muted mb-4">
        {latest?.available
          ? `Version ${latest.version_name}, uploaded ${new Date(latest.uploaded_at).toLocaleDateString()}. ` +
            "Phones with the app offer each new version by themselves."
          : "No phone app uploaded yet."}
      </p>
      <div className="flex flex-wrap gap-2">
        {latest?.available && (
          <Button variant="outline" onClick={download} disabled={downloading}>
            <Download className="w-4 h-4 mr-2" />
            {downloading ? "Downloading..." : `Download ${latest.version_name}`}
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
            <Button onClick={() => input.current?.click()} disabled={upload.isPending}>
              <Upload className="w-4 h-4 mr-2" />
              {upload.isPending ? "Uploading..." : "Upload a new version"}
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
