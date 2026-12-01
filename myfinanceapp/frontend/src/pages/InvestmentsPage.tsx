// Holdings & securities: what is owned, and the securities it is made of.
// Trades are made from the transaction form (Transactions page); totals,
// allocation and performance are in Reports › Investments.
import PageHeader from "../components/PageHeader";
import { Card, InvestmentsSkeleton, Tabs, TabsList, TabsTrigger } from "../components/shadcn";
import QueryError from "../components/QueryError";
import ActionBar from "../components/investments/ActionBar";
import DeleteConfirmDialog from "../components/investments/DeleteConfirmDialog";
import HoldingDialog from "../components/investments/HoldingDialog";
import HoldingsTab from "../components/investments/HoldingsTab";
import ManualPriceDialog from "../components/investments/ManualPriceDialog";
import SecuritiesTab from "../components/investments/SecuritiesTab";
import SecurityDialog from "../components/investments/SecurityDialog";
import { TAB_HOLDINGS, TAB_SECURITIES } from "../components/investments/shared";
import { useInvestments } from "../components/investments/useInvestments";

export default function InvestmentsPage() {
  const inv = useInvestments();

  if (inv.holdingsLoading) {
    return <InvestmentsSkeleton />;
  }

  if (inv.holdingsError) {
    return (
      <QueryError
        message="Failed to load your investments."
        onRetry={() => inv.refetchHoldings()}
      />
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Holdings & securities"
        description="What you own and its prices. Trades are recorded on the Transactions page; performance is in Reports."
        accentColor="border-l-amber-500"
      />
      <ActionBar inv={inv} />

      <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
        <Tabs
          // Old links to the removed Trades tab land on the holdings.
          value={inv.tabValue === TAB_SECURITIES ? TAB_SECURITIES : TAB_HOLDINGS}
          onValueChange={inv.setTabValue}
        >
          <TabsList>
            <TabsTrigger value={TAB_HOLDINGS}>Holdings</TabsTrigger>
            <TabsTrigger value={TAB_SECURITIES}>Securities</TabsTrigger>
          </TabsList>
          <SecuritiesTab inv={inv} />
          <HoldingsTab inv={inv} />
        </Tabs>
      </Card>

      <SecurityDialog inv={inv} />
      <HoldingDialog inv={inv} />
      <DeleteConfirmDialog inv={inv} />
      <ManualPriceDialog inv={inv} />
    </div>
  );
}
