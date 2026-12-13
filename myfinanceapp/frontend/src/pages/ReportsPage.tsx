// Reports Page - Financial Analytics with Modern Design
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import PageHeader from "../components/PageHeader";
import { useQuery } from "@tanstack/react-query";
import {
  Tabs,
  TabsList,
  TabsTrigger,
  TabsContent,
} from "../components/shadcn";
import {
  settingsAPI,
} from "../services/api";
import { formatCurrency as formatCurrencyUtil } from "../lib/utils";

import InvestmentsReport from "../components/reports/InvestmentsReport";
import ReviewReport from "../components/reports/ReviewReport";
import OverviewTab from "../components/reports/OverviewTab";
import TrendsTab from "../components/reports/TrendsTab";
import MonthlySummaryTab from "../components/reports/MonthlySummaryTab";
import NetWorthTab from "../components/reports/NetWorthTab";
import ByCategoryTab from "../components/reports/ByCategoryTab";
import MoneyFlowTab from "../components/reports/MoneyFlowTab";
import TagsTab from "../components/reports/TagsTab";
import { useDateRange } from "../components/reports/useDateRange";

import { useOwners } from "../hooks/useLists";

export default function ReportsPage() {
  const navigate = useNavigate();

  const navigateToTransactions = (filters: {
    start_date?: string;
    end_date?: string;
    category_name?: string;
    subcategory_name?: string;
  }) => {
    navigate("/transactions", { state: { presetFilters: filters } });
  };
  // The Review opens first: it is what the monthly and yearly reviews use.
  const [currentTab, setCurrentTab] = useState("review");
  const range = useDateRange();

  const [selectedOwner, setSelectedOwner] = useState<string>(""); // Empty = all owners

  // Fetch owners for filter
  const { data: owners } = useOwners();

  // Fetch user settings for display currency
  const { data: settingsData } = useQuery({
    queryKey: ["settings"],
    queryFn: async () => {
      const response = await settingsAPI.getAll();
      return response.data.settings || {};
    },
  });

  const displayCurrency = settingsData?.display_currency || "EUR";

  const formatCurrency = (amount: number) => {
    return formatCurrencyUtil(amount, displayCurrency);
  };

  const tabProps = {
    owners,
    selectedOwner,
    setSelectedOwner,
    displayCurrency,
    formatCurrency,
    navigateToTransactions,
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Reports" />

      <Tabs
        value={currentTab}
        onValueChange={(value) => setCurrentTab(value as string)}
      >
        {/* A second row when narrow; on a phone it scrolls sideways. */}
        <TabsList className="flex-nowrap overflow-x-auto md:h-auto md:flex-wrap [&>*]:shrink-0 [&>*]:whitespace-nowrap">
          <TabsTrigger value="review">Review</TabsTrigger>
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="trends">Spending trends</TabsTrigger>
          <TabsTrigger value="monthly">Monthly summary</TabsTrigger>
          <TabsTrigger value="networth">Net worth history</TabsTrigger>
          <TabsTrigger value="investments">Investments</TabsTrigger>
          <TabsTrigger value="bycategory">By category</TabsTrigger>
          <TabsTrigger value="yearbyyear">Money flow</TabsTrigger>
          <TabsTrigger value="tags">Tag reports</TabsTrigger>
        </TabsList>

        <TabsContent value="review">
          <ReviewReport owners={owners} onOpenTab={setCurrentTab} />
        </TabsContent>

        {/* Overview Tab */}
        <TabsContent value="overview">
          <OverviewTab {...tabProps} range={range} />
        </TabsContent>

        {/* Spending Trends Tab */}
        <TabsContent value="trends">
          <TrendsTab {...tabProps} />
        </TabsContent>

        {/* Monthly Summary Tab */}
        <TabsContent value="monthly">
          <MonthlySummaryTab {...tabProps} />
        </TabsContent>

        {/* Net Worth History Tab */}
        <TabsContent value="networth">
          <NetWorthTab {...tabProps} />
        </TabsContent>

        {/* By Category Tab */}
        <TabsContent value="bycategory">
          <ByCategoryTab {...tabProps} />
        </TabsContent>

        <TabsContent value="investments">
          <InvestmentsReport owners={owners} />
        </TabsContent>

        <TabsContent value="yearbyyear">
          <MoneyFlowTab formatCurrency={formatCurrency} />
        </TabsContent>

        {/* Tag Reports Tab */}
        <TabsContent value="tags">
          <TagsTab displayCurrency={displayCurrency} formatCurrency={formatCurrency} range={range} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
