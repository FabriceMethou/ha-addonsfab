// Budgets and envelopes (savings goals), one menu entry with a tab each.
// /budgets and /envelopes both still work: each opens its own tab.
import { useLocation, useNavigate } from "react-router-dom";
import { Tabs, TabsList, TabsTrigger } from "../components/shadcn";
import BudgetsPage from "./BudgetsPage";
import EnvelopesPage from "./EnvelopesPage";

export default function PlanningPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const tab = location.pathname === "/envelopes" ? "/envelopes" : "/budgets";

  return (
    <div className="space-y-4">
      <Tabs value={tab} onValueChange={(value) => navigate(String(value))}>
        <TabsList>
          <TabsTrigger value="/budgets">Budgets</TabsTrigger>
          <TabsTrigger value="/envelopes">Envelopes (savings goals)</TabsTrigger>
        </TabsList>
      </Tabs>
      {tab === "/envelopes" ? <EnvelopesPage /> : <BudgetsPage />}
    </div>
  );
}
