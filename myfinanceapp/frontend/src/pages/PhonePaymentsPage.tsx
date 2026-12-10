// Phone payments (2.44.0, reworked in 2.44.1): what the payment apps'
// notifications propose, reviewed before anything is added. Each proposal is
// shown complete, prefilled from what the app knows (phone_payments.py):
// Accept adds it as shown; Modify opens the same add window as the
// Transactions page, prefilled, to correct any part (owner, category…);
// what was chosen there is remembered for the next ones.
import PageHeader from "../components/PageHeader";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Card, Spinner, Tabs, TabsList, TabsTrigger } from "../components/shadcn";
import { accountsAPI, categoriesAPI, debtsAPI, investmentsAPI, phoneAPI } from "../services/api";
import ProposalCard, { TABS, list, type Proposal } from "../components/phone/ProposalCard";
import Pairings from "../components/phone/Pairings";

export default function PhonePaymentsPage() {
  const [tab, setTab] = useState("new");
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

  return (
    <div className="space-y-6">
      <PageHeader
        title="Phone payments"
        description="What Trade Republic and Google Wallet told your phone, already filled in. Nothing is added until you accept it; Modify opens the usual window to correct anything first."
      />

      <Tabs value={tab} onValueChange={(v) => setTab(String(v))}>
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
        <div className="space-y-4">
          {proposals.map((p) => (
            <ProposalCard
              key={p.id}
              p={p}
              accounts={accounts || []}
              categories={categories || []}
              loans={loans || []}
              holdings={holdings || []}
            />
          ))}
        </div>
      )}

      <Pairings />
    </div>
  );
}
