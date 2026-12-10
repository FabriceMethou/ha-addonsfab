// Phone payments (2.44.0, reworked in 2.44.1): what the payment apps'
// notifications propose, reviewed before anything is added. Each proposal is
// shown complete, prefilled from what the app knows (phone_payments.py):
// Accept adds it as shown; Modify opens the same add window as the
// Transactions page, prefilled, to correct any part (owner, category…);
// what was chosen there is remembered for the next ones.
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { X } from "lucide-react";
import { Button, Card } from "../shadcn";
import { phoneAPI } from "../../services/api";
import { useToast } from "../../contexts/ToastContext";

import { list } from "./ProposalCard";

const LINK_WORDS: Record<string, string> = {
  cash: "Payments from",
  invest: "Investments from",
  card: "Card",
  transfer_to: "Sent to",
  transfer_from: "Received from",
  loan_to: "Sent to",
};

/** What the review has learnt, with a way to forget it. */
export default function Pairings() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const { data } = useQuery({
    queryKey: ["phone-links"],
    queryFn: async () => list((await phoneAPI.getLinks()).data.links),
  });
  const forget = useMutation({
    mutationFn: (id: number) => phoneAPI.forgetLink(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["phone-links"] });
      queryClient.invalidateQueries({ queryKey: ["phone-proposals"] });
      toast.success("Forgotten");
    },
    onError: (e: any) => toast.error(`Could not forget: ${e?.response?.data?.detail || e?.message}`),
  });
  if (!data?.length) return null;
  return (
    <Card className="p-5">
      <h2 className="text-base font-semibold text-foreground">What the app has learnt</h2>
      <p className="text-sm text-foreground-muted mb-3">
        From your reviews: used to fill in the next ones. Forget one to choose again.
      </p>
      <div className="divide-y divide-border">
        {data.map((l: any) => {
          const [user, app] = String(l.key).split("|");
          const who =
            l.what === "cash" || l.what === "invest"
              ? `${app?.includes("traderepublic") ? "Trade Republic" : app} (${user || "phone"})`
              : l.what === "card"
                ? `••${l.key}`
                : l.key;
          return (
            <div key={l.id} className="flex items-center gap-3 py-2 text-sm">
              <span className="flex-1 text-foreground">
                {LINK_WORDS[l.what] || l.what} {who}
              </span>
              <span className="text-foreground-muted">
                → {l.loan_name ? `Loan payment: ${l.loan_name}` : l.account_name}
              </span>
              <Button variant="ghost" size="sm" onClick={() => forget.mutate(l.id)} aria-label="Forget">
                <X className="h-4 w-4" />
              </Button>
            </div>
          );
        })}
      </div>
    </Card>
  );
}
