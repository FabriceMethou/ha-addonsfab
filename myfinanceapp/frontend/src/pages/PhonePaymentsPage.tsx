// Phone payments (2.44.0, reworked in 2.44.1): what the payment apps'
// notifications propose, reviewed before anything is added. Each proposal is
// shown complete, prefilled from what the app knows (phone_payments.py):
// Accept adds it as shown; Modify opens the same add window as the
// Transactions page, prefilled, to correct any part (owner, category…);
// what was chosen there is remembered for the next ones. Ticked ones are
// accepted together, each as its card shows it (2.78.0).
import PageHeader from "../components/PageHeader";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Button, Card, Spinner, Tabs, TabsList, TabsTrigger } from "../components/shadcn";
import { accountsAPI, categoriesAPI, debtsAPI, investmentsAPI, phoneAPI } from "../services/api";
import ProposalCard, { TABS, approval, errorText, headline, list, type Proposal } from "../components/phone/ProposalCard";
import { useToast } from "../contexts/ToastContext";
import Pairings from "../components/phone/Pairings";

export default function PhonePaymentsPage() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState("new");
  const [selected, setSelected] = useState<Set<number>>(new Set());
  // Own cache names: other pages keep these lists in other shapes (2.44.1).
  const { data, isLoading } = useQuery({
    queryKey: ["phone-proposals", tab],
    queryFn: async () => (await phoneAPI.getProposals(tab)).data,
  });
  const { data: accounts } = useQuery({
    queryKey: ["phone-accounts"],
    queryFn: async () => list((await accountsAPI.getAll()).data.accounts),
  });
  const { data: categories } = useQuery({
    queryKey: ["phone-categories"],
    queryFn: async () => list((await categoriesAPI.getHierarchy()).data.categories),
  });
  const { data: loans } = useQuery({
    queryKey: ["phone-loans"],
    queryFn: async () => list((await debtsAPI.getAll()).data.debts),
  });
  const { data: holdings } = useQuery({
    queryKey: ["phone-holdings"],
    queryFn: async () => list((await investmentsAPI.getHoldings()).data.holdings),
  });
  const counts: Record<string, number> = data?.counts || {};
  const proposals: Proposal[] = list(data?.proposals);

  // Only what is still on screen to review: one handled meanwhile drops out.
  const chosen = proposals.filter((p) => p.status === "new" && selected.has(p.id));
  const payments = (n: number) => `${n} ${n === 1 ? "payment" : "payments"}`;
  const acceptChosen = useMutation({
    // One after the other: each teaches the app something the next may use.
    mutationFn: async (items: Proposal[]) => {
      const failed: { p: Proposal; why: string }[] = [];
      for (const p of items) {
        try {
          await phoneAPI.act(p.id, "add", approval(p));
        } catch (e) {
          failed.push({ p, why: errorText(e) });
        }
      }
      return failed;
    },
    onSuccess: (failed, items) => {
      if (items.length > failed.length) toast.success(`${payments(items.length - failed.length)} added`);
      for (const { p, why } of failed) toast.error(`Not added: ${headline(p)}. ${why}`);
      setSelected(new Set(failed.map(({ p }) => p.id)));
    },
    onSettled: () => queryClient.invalidateQueries(),
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Phone payments"
        description="What Trade Republic and Google Wallet told your phone, already filled in. Nothing is added until you accept it; Modify opens the usual window to correct anything first. Tick several to accept them together."
      />

      <Tabs value={tab} onValueChange={(v) => {
          setTab(String(v));
          setSelected(new Set());
        }}>
        <TabsList className="flex-wrap">
          {TABS.map((t) => (
            <TabsTrigger key={t.value} value={t.value}>
              {t.label}
              {counts[t.value] ? ` (${counts[t.value]})` : ""}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      {isLoading ? (
        <div className="flex justify-center py-12">
          <Spinner />
        </div>
      ) : proposals.length === 0 ? (
        <Card className="p-6 text-sm text-foreground-muted">
          {tab === "new" ? "Nothing to review. New payments from your phone show up here." : "Nothing here."}
        </Card>
      ) : (
        // Room below the last payment for the bar of the ticked ones.
        <div className={`space-y-4 ${chosen.length > 0 ? "pb-20" : ""}`}>
          {proposals.map((p) => (
            <ProposalCard
              key={p.id}
              p={p}
              accounts={accounts || []}
              categories={categories || []}
              loans={loans || []}
              holdings={holdings || []}
              ticked={selected.has(p.id)}
              onTick={(on) => {
                const next = new Set(selected);
                if (on) next.add(p.id);
                else next.delete(p.id);
                setSelected(next);
              }}
              busy={acceptChosen.isPending}
            />
          ))}
          {chosen.length > 0 && (
            <div
              role="region"
              aria-label="Selected payments"
              className="fixed bottom-4 left-1/2 z-30 flex w-max max-w-[calc(100vw-2rem)] -translate-x-1/2 flex-wrap items-center gap-3 rounded-xl border border-border bg-background-paper p-3 pl-5 shadow-lg"
            >
              <span className="mr-4 text-sm font-medium text-foreground">
                {payments(chosen.length)} selected
              </span>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setSelected(new Set())}
                disabled={acceptChosen.isPending}
              >
                Clear
              </Button>
              <Button size="sm" onClick={() => acceptChosen.mutate(chosen)} loading={acceptChosen.isPending}>
                Accept {payments(chosen.length)}
              </Button>
            </div>
          )}
        </div>
      )}

      <Pairings />
    </div>
  );
}
