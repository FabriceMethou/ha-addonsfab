// Reports Page - Financial Analytics with Modern Design
import React, { useState, useMemo, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import PageHeader from "../components/PageHeader";
import CategorySunburst from "../components/CategorySunburst";
import type { SunburstSlice } from "../components/CategorySunburst";
import PeriodFilter from "../components/PeriodFilter";
import { usePeriodFilter } from "../hooks/usePeriodFilter";
import { useIsMobile } from "../hooks/useBreakpoint";
import { useQuery } from "@tanstack/react-query";
import {
  Card,
  Badge,
  Spinner,
  Input,
  Tabs,
  TabsList,
  TabsTrigger,
  TabsContent,
  Table,
  TableHeader,
  TableBody,
  TableHead,
  TableRow,
  TableCell,
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
  Autocomplete,
  ReportsSkeleton,
} from "../components/shadcn";
import {
  Cell,
  BarChart,
  Bar,
  LineChart,
  Line,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from "recharts";
import {
  TrendingUp,
  TrendingDown,
  Landmark,
  Tag,
  Wallet,
  ArrowUpCircle,
  ArrowDownCircle,
  Calendar,
  Search,
  Users,
  ChevronDown,
  ChevronRight,
  Layers,
  ClipboardCheck,
} from "lucide-react";
import {
  reportsAPI,
  transactionsAPI,
  settingsAPI,
  accountsAPI,
  categoriesAPI,
} from "../services/api";
import {
  format,
  subMonths,
  subDays,
  startOfMonth,
  endOfMonth,
  parseISO,
} from "date-fns";
import { formatCurrency as formatCurrencyUtil } from "../lib/utils";
import {
  absMoney,
  sliceMoney,
  sumMoney,
  percentOf,
  percentChange,
  addMoney,
} from "../lib/money";

// Nivo
import { ResponsivePie } from "@nivo/pie";
import { ResponsiveSankey } from "@nivo/sankey";
import InvestmentsReport from "../components/reports/InvestmentsReport";
import WhereMoneyWent from "../components/reports/WhereMoneyWent";
import ReviewReport from "../components/reports/ReviewReport";

// Enhanced KPI Card with percentage changes (matching Dashboard style)
function KPICard({
  title,
  value,
  change,
  changeLabel,
  icon,
  iconColor,
  colorClass,
  loading,
}: any) {
  const isPositive = change && change > 0;
  const isNegative = change && change < 0;

  return (
    <Card className="relative overflow-hidden p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
      {/* Background gradient effect */}
      <div
        className={`absolute top-0 right-0 w-32 h-32 ${iconColor} opacity-5 blur-3xl rounded-full`}
      />

      <div className="relative">
        <div className="flex items-start justify-between mb-4">
          <div className={`p-3 rounded-lg ${iconColor} bg-opacity-10`}>
            {icon}
          </div>
          {change !== undefined && (
            <div
              className={`flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium ${
                isPositive
                  ? "bg-success/10 text-success"
                  : isNegative
                    ? "bg-error/10 text-error"
                    : "bg-foreground-muted/10 text-foreground-muted"
              }`}
            >
              {isPositive && <TrendingUp size={12} />}
              {isNegative && <TrendingDown size={12} />}
              {change > 0 ? "+" : ""}
              {change.toFixed(1)}%
            </div>
          )}
        </div>

        <div>
          <p className="text-sm text-foreground-muted mb-1">{title}</p>
          {loading ? (
            <div className="h-8 flex items-center">
              <Spinner className="w-5 h-5" />
            </div>
          ) : (
            <p
              className={`text-2xl font-bold ${colorClass || "text-foreground"}`}
            >
              {value}
            </p>
          )}
          {changeLabel && (
            <p className="text-xs text-foreground-muted mt-1">{changeLabel}</p>
          )}
        </div>
      </div>
    </Card>
  );
}

// Duration presets for the period filters ("Custom Range" is appended by the
// PeriodFilter component itself)
const MONTH_PRESETS = [
  { value: "3", label: "3 Months" },
  { value: "6", label: "6 Months" },
  { value: "12", label: "12 Months" },
  { value: "24", label: "24 Months" },
];

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
].map((label, idx) => ({ value: (idx + 1).toString(), label }));

const NET_WORTH_PRESETS = [
  { value: "6", label: "6 Months" },
  { value: "12", label: "12 Months" },
  { value: "24", label: "2 Years" },
  { value: "36", label: "3 Years" },
  { value: "60", label: "5 Years" },
];

// Series colors for the stacked monthly subcategory chart
const SUBCATEGORY_COLORS = [
  "#ef4444",
  "#f59e0b",
  "#10b981",
  "#3b82f6",
  "#8b5cf6",
  "#ec4899",
  "#06b6d4",
  "#84cc16",
];

// ── Spending trends ──────────────────────────────────────────────────────────

/** What kind of change a category's last complete month is (see the API). */
const CHANGE_LABELS: Record<
  string,
  { text: string; variant: "error" | "success" | "warning" | "outline" }
> = {
  above: { text: "Above usual", variant: "error" },
  below: { text: "Below usual", variant: "success" },
  rising: { text: "Rising", variant: "error" },
  falling: { text: "Falling", variant: "success" },
  new: { text: "New", variant: "warning" },
  occasional: { text: "Occasional", variant: "outline" },
  usual: { text: "As usual", variant: "outline" },
};

/** "Oct 26", with "(so far)" for the month in progress. */
function trendMonthLabel(month: { date: string; complete: boolean }) {
  const label = format(new Date(`${month.date}-01T00:00:00`), "MMM yy");
  if (month.complete) return label;
  return month.date === format(new Date(), "yyyy-MM")
    ? `${label} (so far)`
    : `${label} (part)`;
}

/** The months of a category as a small line, last month marked. */
function Sparkline({ values }: { values: number[] }) {
  const width = 80;
  const height = 24;
  const max = Math.max(...values, 0);
  const min = Math.min(...values, 0);
  const span = max - min || 1;
  const points = values.map((v, i) => [
    values.length > 1 ? (i / (values.length - 1)) * (width - 4) + 2 : width / 2,
    height - 2 - ((v - min) / span) * (height - 4),
  ]);
  const [lastX, lastY] = points[points.length - 1] || [0, 0];
  return (
    <svg width={width} height={height} aria-hidden="true" className="text-primary">
      <polyline
        points={points.map((p) => p.join(",")).join(" ")}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.5}
        strokeLinejoin="round"
      />
      <circle cx={lastX} cy={lastY} r={2.5} fill="currentColor" />
    </svg>
  );
}

// Category/subcategory breakdowns come back from the API as
// [{ category, <amountKey>, subcategories: [{ category, <amountKey> }] }]
function toSunburstSlices(
  categories: any[] | undefined,
  amountKey: "total" | "amount",
): SunburstSlice[] {
  return (categories || []).map((cat: any) => ({
    name: cat.category,
    value: sliceMoney(cat[amountKey] ?? 0),
    subcategories: (cat.subcategories || []).map((sub: any) => ({
      name: sub.category,
      value: sliceMoney(sub[amountKey] ?? 0),
    })),
  }));
}

export default function ReportsPage() {
  const isMobile = useIsMobile();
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
  // Spending Trends counts loan payments under "Debt" (2.43.0), as the Debt
  // budget does: say so where it does.
  const debtLabel = (name: string) =>
    name === "Debt" && spendingTrendsDebtWithLoans
      ? "Debt (with loans paid back)"
      : name;
  const [dateRange, setDateRange] = useState("current_month");
  const [startDate, setStartDate] = useState(
    format(startOfMonth(new Date()), "yyyy-MM-dd"),
  );
  const [endDate, setEndDate] = useState(
    format(endOfMonth(new Date()), "yyyy-MM-dd"),
  );
  const [selectedTag, setSelectedTag] = useState<string>("");
  const [trendCategory, setTrendCategory] = useState<string>("");
  const [summaryYear, setSummaryYear] = useState(
    new Date().getFullYear().toString(),
  );

  // Time filters: each offers presets plus a custom start/end range. For the
  // Monthly Summary and Money Flow tabs the preset is a month rather than a
  // duration, so "Custom Range" sits at the end of their month dropdown.
  const trendPeriod = usePeriodFilter("6", 6);
  const netWorthPeriod = usePeriodFilter("12", 12);
  const categoryPeriod = usePeriodFilter("6", 6);
  const summaryPeriod = usePeriodFilter(
    (new Date().getMonth() + 1).toString(),
    1,
  );
  const moneyFlowPeriod = usePeriodFilter("", 12); // "" = the whole year
  const [yearByYearSelected, setYearByYearSelected] = useState(
    new Date().getFullYear().toString(),
  );
  const [yearByYearSearch, setYearByYearSearch] = useState("");
  const [expandedIncomeCategories, setExpandedIncomeCategories] = useState<
    Set<string>
  >(new Set());
  const [expandedExpenseCategories, setExpandedExpenseCategories] = useState<
    Set<string>
  >(new Set());
  const [expandedSummaryCategories, setExpandedSummaryCategories] = useState<
    Set<string>
  >(new Set());
  const [selectedOwner, setSelectedOwner] = useState<string>(""); // Empty = all owners
  const [categoryReportType, setCategoryReportType] = useState<string>("");

  // Draft values for the custom-range date inputs. A native <input type="date">
  // fires onChange for every intermediate valid date while the year is being
  // typed (0002 -> 0020 -> 0202 -> 2026), which would otherwise refetch the
  // reports with a wrong year. We keep what the user types in these drafts and
  // only commit a complete date (4-digit year) to startDate/endDate — the values
  // that drive the queries — after a short pause.
  const [startDateInput, setStartDateInput] = useState(startDate);
  const [endDateInput, setEndDateInput] = useState(endDate);

  // Sync drafts when start/end are set programmatically (range presets).
  useEffect(() => setStartDateInput(startDate), [startDate]);
  useEffect(() => setEndDateInput(endDate), [endDate]);

  const isCompleteDate = (s: string) =>
    /^\d{4}-\d{2}-\d{2}$/.test(s) && Number(s.slice(0, 4)) >= 1000;

  // Commit a complete date to the query state after the user stops typing.
  useEffect(() => {
    if (!isCompleteDate(startDateInput)) return;
    const id = setTimeout(() => setStartDate(startDateInput), 500);
    return () => clearTimeout(id);
  }, [startDateInput]);
  useEffect(() => {
    if (!isCompleteDate(endDateInput)) return;
    const id = setTimeout(() => setEndDate(endDateInput), 500);
    return () => clearTimeout(id);
  }, [endDateInput]);

  // Handle date range selection
  const handleDateRangeChange = (range: string) => {
    setDateRange(range);
    const now = new Date();

    switch (range) {
      case "current_month":
        setStartDate(format(startOfMonth(now), "yyyy-MM-dd"));
        setEndDate(format(endOfMonth(now), "yyyy-MM-dd"));
        break;
      case "last_month": {
        // Braces scope the declaration to this case: without them the binding
        // leaks into every other branch of the switch.
        const lastMonth = subMonths(now, 1);
        setStartDate(format(startOfMonth(lastMonth), "yyyy-MM-dd"));
        setEndDate(format(endOfMonth(lastMonth), "yyyy-MM-dd"));
        break;
      }
      case "last_3_months":
        setStartDate(format(subMonths(now, 3), "yyyy-MM-dd"));
        setEndDate(format(now, "yyyy-MM-dd"));
        break;
      case "last_6_months":
        setStartDate(format(subMonths(now, 6), "yyyy-MM-dd"));
        setEndDate(format(now, "yyyy-MM-dd"));
        break;
      case "year_to_date":
        setStartDate(format(new Date(now.getFullYear(), 0, 1), "yyyy-MM-dd"));
        setEndDate(format(now, "yyyy-MM-dd"));
        break;
    }
  };

  // Fetch owners for filter
  const { data: owners } = useQuery({
    queryKey: ["owners"],
    queryFn: async () => {
      const response = await accountsAPI.getOwners();
      return response.data.owners || [];
    },
    staleTime: 30 * 60 * 1000,
  });

  // Helper to get owner_id for API calls
  const ownerIdParam = selectedOwner ? Number(selectedOwner) : undefined;

  const { data: overviewFlow } = useQuery({
    queryKey: ["where-money-went", startDate, endDate, selectedOwner],
    queryFn: async () =>
      (
        await reportsAPI.getWhereMoneyWent({
          start_date: startDate,
          end_date: endDate,
          owner_id: ownerIdParam,
        })
      ).data,
  });

  // Fetch data
  const {
    data: netWorthData,
    isLoading: netWorthLoading,
    error: netWorthError,
  } = useQuery({
    queryKey: ["net-worth", selectedOwner],
    queryFn: async () => {
      const response = await reportsAPI.getNetWorth(
        ownerIdParam ? { owner_id: ownerIdParam } : undefined,
      );
      return response.data;
    },
  });

  const {
    data: incomeExpensesData,
    isLoading: incomeExpensesLoading,
    error: incomeExpensesError,
  } = useQuery({
    queryKey: ["income-expenses", startDate, endDate, selectedOwner],
    queryFn: async () => {
      const params: any = { start_date: startDate, end_date: endDate };
      if (ownerIdParam) params.owner_id = ownerIdParam;
      const response = await reportsAPI.getIncomeVsExpenses(params);
      return response.data;
    },
  });

  const {
    data: spendingData,
    isLoading: spendingLoading,
    error: spendingError,
  } = useQuery({
    queryKey: ["spending-by-category", startDate, endDate, selectedOwner],
    queryFn: async () => {
      const params: any = { start_date: startDate, end_date: endDate };
      if (ownerIdParam) params.owner_id = ownerIdParam;
      const response = await reportsAPI.getSpendingByCategory(params);
      return response.data;
    },
  });

  const { data: transactionsData } = useQuery({
    queryKey: ["transactions-for-chart", startDate, endDate],
    queryFn: async () => {
      const response = await transactionsAPI.getAll({
        start_date: startDate,
        end_date: endDate,
        limit: 1000,
      });
      return response.data.transactions;
    },
  });

  // Fetch all available tags
  const { data: allTags } = useQuery({
    queryKey: ["all-tags"],
    queryFn: async () => {
      const response = await transactionsAPI.getAllTags();
      return response.data.tags || [];
    },
  });

  // Fetch tag report data
  const { data: tagReportData, isLoading: tagReportLoading } = useQuery({
    queryKey: ["tag-report", selectedTag, startDate, endDate],
    queryFn: async () => {
      if (!selectedTag) return null;
      const response = await reportsAPI.getTagReport(selectedTag, {
        start_date: startDate,
        end_date: endDate,
      });
      return response.data;
    },
    enabled: !!selectedTag,
  });

  // A custom range is sent as start/end dates; otherwise the preset is a
  // month count. Only one half is ever populated.
  const periodParams = (period: typeof trendPeriod) =>
    period.isCustom
      ? { start_date: period.startDate, end_date: period.endDate }
      : { months: Number(period.preset) };

  // Fetch spending trends data
  const { data: spendingTrendsData, isLoading: trendsLoading } = useQuery({
    queryKey: [
      "spending-trends",
      trendPeriod.preset,
      trendPeriod.startDate,
      trendPeriod.endDate,
      trendCategory,
      selectedOwner,
    ],
    queryFn: async () => {
      const response = await reportsAPI.getSpendingTrends({
        ...periodParams(trendPeriod),
        category: trendCategory || undefined,
        owner_id: ownerIdParam,
      });
      return response.data;
    },
    enabled: currentTab === "trends",
  });
  const spendingTrendsDebtWithLoans = !!spendingTrendsData?.debt_with_loans;

  // Fetch monthly summary data (a single month, or a custom range)
  const { data: monthlySummaryData, isLoading: summaryLoading } = useQuery({
    queryKey: [
      "monthly-summary",
      summaryYear,
      summaryPeriod.preset,
      summaryPeriod.startDate,
      summaryPeriod.endDate,
      selectedOwner,
    ],
    queryFn: async () => {
      const response = await reportsAPI.getMonthlySummary({
        ...(summaryPeriod.isCustom
          ? {
              start_date: summaryPeriod.startDate,
              end_date: summaryPeriod.endDate,
            }
          : {
              year: Number(summaryYear),
              month: Number(summaryPeriod.preset),
            }),
        owner_id: ownerIdParam,
      });
      return response.data;
    },
    enabled: currentTab === "monthly",
  });

  // Fetch extended net worth trend data
  const { data: extendedNetWorthData, isLoading: extendedNetWorthLoading } =
    useQuery({
      queryKey: [
        "net-worth-trend-extended",
        netWorthPeriod.preset,
        netWorthPeriod.startDate,
        netWorthPeriod.endDate,
        selectedOwner,
      ],
      queryFn: async () => {
        const response = await reportsAPI.getNetWorthTrend({
          ...periodParams(netWorthPeriod),
          owner_id: ownerIdParam,
        });
        return response.data;
      },
      enabled: currentTab === "networth",
    });

  // Categories for the "By Category" selector
  const { data: categoryOptions } = useQuery({
    queryKey: ["categories-hierarchy"],
    queryFn: async () => {
      const response = await categoriesAPI.getHierarchy();
      return response.data.categories || [];
    },
    staleTime: 30 * 60 * 1000,
    enabled: currentTab === "bycategory",
  });

  // Fetch the report for the selected category
  const { data: categoryReportData, isLoading: categoryReportLoading } =
    useQuery({
      queryKey: [
        "category-breakdown",
        categoryReportType,
        categoryPeriod.preset,
        categoryPeriod.startDate,
        categoryPeriod.endDate,
        selectedOwner,
      ],
      queryFn: async () => {
        const response = await reportsAPI.getCategoryBreakdown({
          type_id: Number(categoryReportType),
          ...periodParams(categoryPeriod),
          owner_id: ownerIdParam,
        });
        return response.data;
      },
      enabled: currentTab === "bycategory" && !!categoryReportType,
    });

  // Fetch year-by-year stats
  const { data: yearByYearData, isLoading: yearByYearLoading } = useQuery({
    queryKey: [
      "year-by-year",
      yearByYearSelected,
      moneyFlowPeriod.preset,
      moneyFlowPeriod.startDate,
      moneyFlowPeriod.endDate,
    ],
    queryFn: async () => {
      const response = await reportsAPI.getYearByYear(
        moneyFlowPeriod.isCustom
          ? {
              start_date: moneyFlowPeriod.startDate,
              end_date: moneyFlowPeriod.endDate,
            }
          : {
              year: Number(yearByYearSelected),
              month: moneyFlowPeriod.preset
                ? Number(moneyFlowPeriod.preset)
                : undefined,
            },
      );
      return response.data;
    },
    enabled: currentTab === "yearbyyear",
  });

  // Generate year options for year-by-year selector
  const yearByYearOptions = useMemo(
    () =>
      yearByYearData
        ? Array.from(
            {
              length:
                new Date().getFullYear() -
                yearByYearData.year_of_first_transaction +
                1,
            },
            (_, i) => (yearByYearData.year_of_first_transaction + i).toString(),
          ).reverse()
        : Array.from({ length: 5 }, (_, i) =>
            (new Date().getFullYear() - i).toString(),
          ),
    [yearByYearData],
  );

  // Month options for year-by-year filter
  const monthOptions = [
    { value: "", label: "All Year" },
    { value: "1", label: "January" },
    { value: "2", label: "February" },
    { value: "3", label: "March" },
    { value: "4", label: "April" },
    { value: "5", label: "May" },
    { value: "6", label: "June" },
    { value: "7", label: "July" },
    { value: "8", label: "August" },
    { value: "9", label: "September" },
    { value: "10", label: "October" },
    { value: "11", label: "November" },
    { value: "12", label: "December" },
  ];

  // Fetch previous period data for comparisons (for percentage changes)
  const { data: previousIncomeExpensesData } = useQuery({
    queryKey: ["income-expenses-previous", startDate, endDate],
    queryFn: async () => {
      // Calculate previous period based on current period length
      const currentStart = new Date(startDate);
      const currentEnd = new Date(endDate);
      const periodLength = Math.ceil(
        (currentEnd.getTime() - currentStart.getTime()) / (1000 * 60 * 60 * 24),
      );

      const prevEnd = new Date(currentStart);
      prevEnd.setDate(prevEnd.getDate() - 1);
      const prevStart = new Date(prevEnd);
      prevStart.setDate(prevStart.getDate() - periodLength + 1);

      const response = await reportsAPI.getIncomeVsExpenses({
        start_date: format(prevStart, "yyyy-MM-dd"),
        end_date: format(prevEnd, "yyyy-MM-dd"),
      });
      return response.data;
    },
  });

  // Net worth change over the selected period: from the end of the day before
  // it starts to its end, or today when the period runs into the future.
  const todayStr = format(new Date(), "yyyy-MM-dd");
  const netWorthPeriodEnd = endDate < todayStr ? endDate : todayStr;
  const netWorthPeriodStart = isCompleteDate(startDate)
    ? format(subDays(parseISO(startDate), 1), "yyyy-MM-dd")
    : "";
  const { data: netWorthPeriodChange } = useQuery({
    queryKey: [
      "net-worth-change",
      netWorthPeriodStart,
      netWorthPeriodEnd,
      selectedOwner,
    ],
    queryFn: async () => {
      const response = await reportsAPI.getNetWorthChange({
        start_date: netWorthPeriodStart,
        end_date: netWorthPeriodEnd,
        owner_id: ownerIdParam,
      });
      return response.data;
    },
    enabled:
      netWorthPeriodStart !== "" && netWorthPeriodStart <= netWorthPeriodEnd,
  });
  // A period that is over shows where net worth ended, not today's figure.
  const periodIsPast = endDate < todayStr;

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

  // Helper function to safely calculate percentage change using precise decimal arithmetic
  const calculatePercentageChange = (
    current: number,
    previous: number,
  ): number => {
    if (previous === 0) {
      return current > 0 ? 100 : 0;
    }
    return percentChange(current, previous);
  };

  // Prepare data for income vs expenses chart (showing just income and expenses)
  const incomeExpensesBarData = useMemo(
    () =>
      incomeExpensesData
        ? [
            {
              name: "Income",
              amount: incomeExpensesData.income,
              fill: "#10b981",
            },
            {
              name: "Expenses",
              amount: incomeExpensesData.expenses,
              fill: "#ef4444",
            },
            {
              name: "Net",
              amount: incomeExpensesData.net,
              fill: incomeExpensesData.net >= 0 ? "#3b82f6" : "#f59e0b",
            },
          ]
        : [],
    [incomeExpensesData],
  );

  // Prepare data for the spending by category sunburst (category -> subcategory)
  const spendingSlices = useMemo(
    () => toSunburstSlices(spendingData?.categories, "total"),
    [spendingData],
  );

  // Prepare data for cash flow line chart using precise decimal arithmetic
  // Use ISO date as key for proper sorting, then format for display
  const cashFlowData = useMemo(
    () =>
      transactionsData
        ? Object.values(
            transactionsData.reduce(
              (acc: Record<string, any>, transaction: any) => {
                if (!transaction.transaction_date) return acc;
                // Money paid back on a loan, or put into investments, left the
                // accounts without being spent (2.43.0): shown on its own.
                const repaid =
                  transaction.origin === "loan_payment" &&
                  transaction.category === "transfer" &&
                  transaction.amount < 0;
                const invested =
                  transaction.origin === "trade" &&
                  transaction.category === "transfer" &&
                  transaction.amount < 0;
                // Other transfers move money between your accounts: left out.
                if (transaction.category === "transfer" && !repaid && !invested)
                  return acc;
                try {
                  const transactionDate = new Date(
                    transaction.transaction_date,
                  );
                  if (isNaN(transactionDate.getTime())) return acc;
                  // Use ISO date substring as key to avoid merging dates across years
                  const dateKey = transaction.transaction_date.substring(0, 10);
                  const displayDate = format(transactionDate, "MMM dd");

                  if (!acc[dateKey]) {
                    acc[dateKey] = {
                      date: displayDate,
                      dateKey,
                      income: 0,
                      expenses: 0,
                      repaid: 0,
                      invested: 0,
                    };
                  }
                  if (repaid || invested) {
                    const key = repaid ? "repaid" : "invested";
                    acc[dateKey][key] = addMoney(
                      acc[dateKey][key],
                      absMoney(transaction.amount),
                    );
                  } else if (transaction.amount > 0) {
                    acc[dateKey].income = addMoney(
                      acc[dateKey].income,
                      transaction.amount,
                    );
                  } else {
                    acc[dateKey].expenses = addMoney(
                      acc[dateKey].expenses,
                      absMoney(transaction.amount),
                    );
                  }
                } catch (error) {
                  console.warn(
                    "Invalid transaction date:",
                    transaction.transaction_date,
                  );
                }
                return acc;
              },
              {},
            ),
          ).sort((a: any, b: any) => a.dateKey.localeCompare(b.dateKey))
        : [],
    [transactionsData],
  );

  // Memoize sunburst data for spending trends tab (category -> subcategory,
  // totalled across every month in the selected range)
  const trendSlices = useMemo((): SunburstSlice[] => {
    if (!spendingTrendsData?.all_categories?.length) return [];
    return spendingTrendsData.all_categories
      .slice(0, 8)
      .map((cat: string) => ({
        name:
          cat === "Debt" && spendingTrendsData.debt_with_loans
            ? "Debt (with loans paid back)"
            : cat,
        // Calculate total for this category across all months using precise arithmetic
        value: sliceMoney(
          sumMoney(
            spendingTrendsData.trends,
            (month: any) => month.categories?.[cat] || 0,
          ),
        ),
        subcategories: (spendingTrendsData.all_subcategories?.[cat] || []).map(
          (sub: string) => ({
            name: sub,
            value: sliceMoney(
              sumMoney(
                spendingTrendsData.trends,
                (month: any) => month.subcategories?.[cat]?.[sub] || 0,
              ),
            ),
          }),
        ),
      }))
      .filter((slice: SunburstSlice) => slice.value > 0);
  }, [spendingTrendsData]);

  // Spending trends: one chart row per month, its top categories stacked
  const trendChartRows = useMemo(
    () =>
      (spendingTrendsData?.trends || []).map((month: any) => ({
        label: trendMonthLabel(month),
        complete: month.complete,
        ...month.series,
      })),
    [spendingTrendsData],
  );
  const trendInProgress = (spendingTrendsData?.trends || []).find(
    (month: any) =>
      !month.complete && month.date === format(new Date(), "yyyy-MM"),
  );

  // Memoize monthly summary sunburst data (top categories with subcategories)
  const monthlySummarySlices = useMemo(
    () =>
      toSunburstSlices(
        monthlySummaryData?.spending_by_category?.slice(0, 8),
        "amount",
      ),
    [monthlySummaryData],
  );

  // Memoize tag report sunburst data
  const tagCategorySlices = useMemo(
    () => toSunburstSlices(tagReportData?.spending_by_category, "amount"),
    [tagReportData],
  );

  // "By Category" tab: the selected category's subcategories become the slices,
  // so the chart is a single ring of subcategories.
  const categoryReportSlices = useMemo(
    (): SunburstSlice[] =>
      (categoryReportData?.subcategories || []).map((sub: any) => ({
        name: sub.name,
        value: sliceMoney(sub.amount ?? 0),
      })),
    [categoryReportData],
  );

  // Subcategories charted as stacked monthly series (top 8 by total)
  const categoryReportSeries = useMemo(
    () =>
      (categoryReportData?.subcategories || [])
        .slice(0, 8)
        .map((sub: any) => sub.name),
    [categoryReportData],
  );

  // Flatten the monthly trend into recharts rows: { month, <sub>: amount, ... }
  const categoryReportTrend = useMemo(
    () =>
      (categoryReportData?.monthly_trend || []).map((entry: any) => ({
        month: entry.month,
        ...Object.fromEntries(
          categoryReportSeries.map((name: string) => [
            name,
            sliceMoney(entry.subcategories?.[name] ?? 0),
          ]),
        ),
      })),
    [categoryReportData, categoryReportSeries],
  );

  // Memoize filtered income categories for year-by-year tab
  const filteredIncomeCategories = useMemo(() => {
    if (!yearByYearData?.categories?.income) return [];
    return yearByYearData.categories.income.filter(
      (item: any) =>
        item.name.toLowerCase().includes(yearByYearSearch.toLowerCase()) ||
        item.subcategories?.some((sub: any) =>
          sub.name.toLowerCase().includes(yearByYearSearch.toLowerCase()),
        ),
    );
  }, [yearByYearData, yearByYearSearch]);

  // Memoize filtered expense categories for year-by-year tab
  const filteredExpenseCategories = useMemo(() => {
    if (!yearByYearData?.categories?.expenses) return [];
    return yearByYearData.categories.expenses.filter(
      (item: any) =>
        item.name.toLowerCase().includes(yearByYearSearch.toLowerCase()) ||
        item.subcategories?.some((sub: any) =>
          sub.name.toLowerCase().includes(yearByYearSearch.toLowerCase()),
        ),
    );
  }, [yearByYearData, yearByYearSearch]);

  // Memoize filtered income entities for year-by-year tab
  const filteredIncomeEntities = useMemo(() => {
    if (!yearByYearData?.entities?.income) return [];
    return yearByYearData.entities.income.filter((item: any) =>
      item.name.toLowerCase().includes(yearByYearSearch.toLowerCase()),
    );
  }, [yearByYearData, yearByYearSearch]);

  // Memoize filtered expense entities for year-by-year tab
  const filteredExpenseEntities = useMemo(() => {
    if (!yearByYearData?.entities?.expenses) return [];
    return yearByYearData.entities.expenses.filter((item: any) =>
      item.name.toLowerCase().includes(yearByYearSearch.toLowerCase()),
    );
  }, [yearByYearData, yearByYearSearch]);

  // Memoize filtered income tags for year-by-year tab
  const filteredIncomeTags = useMemo(() => {
    if (!yearByYearData?.tags?.income) return [];
    return yearByYearData.tags.income.filter((item: any) =>
      item.name.toLowerCase().includes(yearByYearSearch.toLowerCase()),
    );
  }, [yearByYearData, yearByYearSearch]);

  // Memoize filtered expense tags for year-by-year tab
  const filteredExpenseTags = useMemo(() => {
    if (!yearByYearData?.tags?.expenses) return [];
    return yearByYearData.tags.expenses.filter((item: any) =>
      item.name.toLowerCase().includes(yearByYearSearch.toLowerCase()),
    );
  }, [yearByYearData, yearByYearSearch]);

  if (netWorthLoading || incomeExpensesLoading || spendingLoading) {
    return <ReportsSkeleton />;
  }

  const hasErrors = netWorthError || incomeExpensesError || spendingError;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Reports"
        description="Financial analytics and trends"
        accentColor="border-l-cyan-500"
      />

      <Tabs
        value={currentTab}
        onValueChange={(value) => setCurrentTab(value as string)}
      >
        <TabsList className="flex-wrap">
          <TabsTrigger value="review" className="flex items-center gap-1">
            <ClipboardCheck className="w-4 h-4" />
            Review
          </TabsTrigger>
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="trends">Spending Trends</TabsTrigger>
          <TabsTrigger value="monthly">Monthly Summary</TabsTrigger>
          <TabsTrigger value="networth">Net Worth History</TabsTrigger>
          <TabsTrigger value="investments">Investments</TabsTrigger>
          <TabsTrigger value="bycategory" className="flex items-center gap-1">
            <Layers className="w-4 h-4" />
            By Category
          </TabsTrigger>
          <TabsTrigger value="yearbyyear" className="flex items-center gap-1">
            <Calendar className="w-4 h-4" />
            Money Flow
          </TabsTrigger>
          <TabsTrigger value="tags" className="flex items-center gap-1">
            <Tag className="w-4 h-4" />
            Tag Reports
          </TabsTrigger>
        </TabsList>

        <TabsContent value="review">
          <ReviewReport owners={owners} onOpenTab={setCurrentTab} />
        </TabsContent>

        {/* Overview Tab */}
        <TabsContent value="overview">
          <div className="space-y-6 mt-4">
            {/* Filters: Owner and Date Range */}
            <div className="flex flex-wrap gap-2 justify-end">
              {/* Owner Filter */}
              <Select value={selectedOwner} onValueChange={setSelectedOwner}>
                <SelectTrigger className="w-full sm:w-[150px]">
                  <Users className="w-4 h-4 mr-2" />
                  <SelectValue placeholder="All Owners" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="">All Owners</SelectItem>
                  {owners?.map((owner: any) => (
                    <SelectItem key={owner.id} value={String(owner.id)}>
                      {owner.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select value={dateRange} onValueChange={handleDateRangeChange}>
                <SelectTrigger className="w-full sm:w-[180px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="current_month">Current Month</SelectItem>
                  <SelectItem value="last_month">Last Month</SelectItem>
                  <SelectItem value="last_3_months">Last 3 Months</SelectItem>
                  <SelectItem value="last_6_months">Last 6 Months</SelectItem>
                  <SelectItem value="year_to_date">Year to Date</SelectItem>
                  <SelectItem value="custom">Custom Range</SelectItem>
                </SelectContent>
              </Select>

              {dateRange === "custom" && (
                <>
                  <Input
                    type="date"
                    value={startDateInput}
                    onChange={(e) => setStartDateInput(e.target.value)}
                    className="w-full sm:w-[150px]"
                  />
                  <Input
                    type="date"
                    value={endDateInput}
                    onChange={(e) => setEndDateInput(e.target.value)}
                    className="w-full sm:w-[150px]"
                  />
                </>
              )}
            </div>

            {/* Error Messages */}
            {hasErrors && (
              <div className="space-y-2">
                {netWorthError && (
                  <div className="p-4 rounded-lg bg-error/10 border border-error/20">
                    <p className="text-error">Failed to load net worth data</p>
                  </div>
                )}
                {incomeExpensesError && (
                  <div className="p-4 rounded-lg bg-error/10 border border-error/20">
                    <p className="text-error">
                      Failed to load income/expenses data
                    </p>
                  </div>
                )}
                {spendingError && (
                  <div className="p-4 rounded-lg bg-error/10 border border-error/20">
                    <p className="text-error">Failed to load spending data</p>
                  </div>
                )}
              </div>
            )}

            {/* Top Metrics */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <KPICard
                title="Net Worth"
                value={formatCurrency(
                  (periodIsPast
                    ? netWorthPeriodChange?.end_net_worth
                    : netWorthData?.net_worth) || 0,
                )}
                change={netWorthPeriodChange?.change_percent ?? undefined}
                changeLabel={
                  isCompleteDate(startDate)
                    ? `since ${format(parseISO(startDate), "d MMM yyyy")}`
                    : undefined
                }
                icon={<Wallet size={24} className="text-blue-500" />}
                iconColor="bg-blue-500"
                colorClass="text-foreground"
              />
              <KPICard
                title="Total Assets"
                value={formatCurrency(
                  (periodIsPast
                    ? netWorthPeriodChange?.end_assets
                    : netWorthData?.total_assets) || 0,
                )}
                change={
                  netWorthPeriodChange
                    ? calculatePercentageChange(
                        netWorthPeriodChange.end_assets,
                        netWorthPeriodChange.start_assets,
                      )
                    : undefined
                }
                changeLabel={
                  isCompleteDate(startDate)
                    ? `since ${format(parseISO(startDate), "d MMM yyyy")}`
                    : undefined
                }
                icon={<ArrowUpCircle size={24} className="text-emerald-500" />}
                iconColor="bg-emerald-500"
                colorClass="text-foreground"
              />
              <KPICard
                title="Income"
                value={formatCurrency(incomeExpensesData?.income || 0)}
                change={
                  previousIncomeExpensesData
                    ? calculatePercentageChange(
                        incomeExpensesData?.income || 0,
                        previousIncomeExpensesData?.income || 0,
                      )
                    : undefined
                }
                changeLabel="vs previous period"
                icon={<ArrowUpCircle size={24} className="text-emerald-500" />}
                iconColor="bg-emerald-500"
                colorClass="text-foreground"
              />
              <KPICard
                title="Expenses"
                value={formatCurrency(incomeExpensesData?.expenses || 0)}
                change={
                  previousIncomeExpensesData
                    ? calculatePercentageChange(
                        incomeExpensesData?.expenses || 0,
                        previousIncomeExpensesData?.expenses || 0,
                      )
                    : undefined
                }
                changeLabel="vs previous period"
                icon={<ArrowDownCircle size={24} className="text-rose-500" />}
                iconColor="bg-rose-500"
                colorClass="text-foreground"
              />
            </div>

            {/* Charts Row 1 */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Income vs Expenses Chart */}
              <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
                <div className="flex items-baseline justify-between mb-4">
                  <h3 className="text-lg font-semibold text-foreground">
                    Income vs Expenses
                  </h3>
                  <span className="text-xs text-foreground-muted">
                    Click a bar to view transactions
                  </span>
                </div>
                <ResponsiveContainer width="100%" height={300}>
                  <BarChart data={incomeExpensesBarData}>
                    <defs>
                      <linearGradient
                        id="incomeBarGradient"
                        x1="0"
                        y1="0"
                        x2="0"
                        y2="1"
                      >
                        <stop
                          offset="5%"
                          stopColor="#10b981"
                          stopOpacity={0.8}
                        />
                        <stop
                          offset="95%"
                          stopColor="#10b981"
                          stopOpacity={0.3}
                        />
                      </linearGradient>
                      <linearGradient
                        id="expensesBarGradient"
                        x1="0"
                        y1="0"
                        x2="0"
                        y2="1"
                      >
                        <stop
                          offset="5%"
                          stopColor="#ef4444"
                          stopOpacity={0.8}
                        />
                        <stop
                          offset="95%"
                          stopColor="#ef4444"
                          stopOpacity={0.3}
                        />
                      </linearGradient>
                      <linearGradient
                        id="netBarGradient"
                        x1="0"
                        y1="0"
                        x2="0"
                        y2="1"
                      >
                        <stop
                          offset="5%"
                          stopColor="#3b82f6"
                          stopOpacity={0.8}
                        />
                        <stop
                          offset="95%"
                          stopColor="#3b82f6"
                          stopOpacity={0.3}
                        />
                      </linearGradient>
                    </defs>
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke="#2a2a2a"
                      opacity={0.2}
                      horizontal={true}
                      vertical={false}
                    />
                    <XAxis
                      dataKey="name"
                      stroke="#888888"
                      fontSize={12}
                      tickLine={false}
                      axisLine={false}
                    />
                    <YAxis
                      stroke="#888888"
                      fontSize={12}
                      tickLine={false}
                      axisLine={false}
                      tickFormatter={(value) => `${(value / 1000).toFixed(0)}k`}
                    />
                    <Tooltip
                      cursor={false}
                      contentStyle={{
                        backgroundColor: "#0a0a0a",
                        border: "1px solid #2a2a2a",
                        borderRadius: "8px",
                        fontSize: "12px",
                      }}
                      labelStyle={{ color: "#888888" }}
                      itemStyle={{ color: "#e5e5e5" }}
                      formatter={(value: any) => formatCurrency(value)}
                    />
                    <Bar
                      dataKey="amount"
                      radius={[8, 8, 0, 0]}
                      style={{ cursor: "pointer" }}
                      onClick={() =>
                        navigateToTransactions({
                          start_date: startDate,
                          end_date: endDate,
                        })
                      }
                    >
                      {incomeExpensesBarData.map((entry, index) => (
                        <Cell
                          key={`cell-${index}`}
                          fill={
                            entry.name === "Income"
                              ? "url(#incomeBarGradient)"
                              : entry.name === "Expenses"
                                ? "url(#expensesBarGradient)"
                                : "url(#netBarGradient)"
                          }
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </Card>

              {/* Spending by Category Pie Chart */}
              <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
                <div className="flex items-baseline justify-between mb-4">
                  <h3 className="text-lg font-semibold text-foreground">
                    Spending by Category
                  </h3>
                  <span className="text-xs text-foreground-muted">
                    Hover a category for its subcategory split
                  </span>
                </div>
                <CategorySunburst
                  slices={spendingSlices}
                  formatValue={formatCurrency}
                  emptyMessage="No spending data for this period"
                  onSelect={({ category }) =>
                    navigateToTransactions({
                      start_date: startDate,
                      end_date: endDate,
                      category_name: category,
                    })
                  }
                />
              </Card>
            </div>

            {/* Cash Flow Chart */}
            <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
              <h3 className="text-lg font-semibold text-foreground">
                Cash Flow Over Time
              </h3>
              <p className="text-xs text-foreground-muted mb-4">
                Money in and out each day. What was paid back on loans or put
                into investments also left your accounts: it is shown apart,
                as it is not spending.
              </p>
              {cashFlowData.length > 0 ? (
                <ResponsiveContainer width="100%" height={300}>
                  <AreaChart data={cashFlowData}>
                    <defs>
                      <linearGradient
                        id="incomeGradient"
                        x1="0"
                        y1="0"
                        x2="0"
                        y2="1"
                      >
                        <stop
                          offset="5%"
                          stopColor="#10b981"
                          stopOpacity={0.4}
                        />
                        <stop
                          offset="95%"
                          stopColor="#10b981"
                          stopOpacity={0}
                        />
                      </linearGradient>
                      <linearGradient
                        id="expensesGradient"
                        x1="0"
                        y1="0"
                        x2="0"
                        y2="1"
                      >
                        <stop
                          offset="5%"
                          stopColor="#ef4444"
                          stopOpacity={0.4}
                        />
                        <stop
                          offset="95%"
                          stopColor="#ef4444"
                          stopOpacity={0}
                        />
                      </linearGradient>
                    </defs>
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke="#2a2a2a"
                      opacity={0.2}
                      horizontal={true}
                      vertical={false}
                    />
                    <XAxis
                      dataKey="date"
                      stroke="#888888"
                      fontSize={12}
                      tickLine={false}
                      axisLine={false}
                    />
                    <YAxis
                      stroke="#888888"
                      fontSize={12}
                      tickLine={false}
                      axisLine={false}
                      tickFormatter={(value) => `${(value / 1000).toFixed(0)}k`}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "#0a0a0a",
                        border: "1px solid #2a2a2a",
                        borderRadius: "8px",
                        fontSize: "12px",
                      }}
                      labelStyle={{ color: "#888888" }}
                      itemStyle={{ color: "#e5e5e5" }}
                      formatter={(value: any) => formatCurrency(value)}
                    />
                    <Legend
                      iconType="circle"
                      wrapperStyle={{ paddingTop: "10px" }}
                    />
                    <Area
                      type="monotone"
                      dataKey="income"
                      stroke="#10b981"
                      strokeWidth={2}
                      fill="url(#incomeGradient)"
                      name="Income"
                    />
                    <Area
                      type="monotone"
                      dataKey="expenses"
                      stroke="#ef4444"
                      strokeWidth={2}
                      fill="url(#expensesGradient)"
                      name="Expenses"
                    />
                    {cashFlowData.some((d: any) => d.repaid > 0) && (
                      <Area
                        type="monotone"
                        dataKey="repaid"
                        stroke="#6366f1"
                        strokeWidth={2}
                        fill="none"
                        name="Paid back on loans"
                      />
                    )}
                    {cashFlowData.some((d: any) => d.invested > 0) && (
                      <Area
                        type="monotone"
                        dataKey="invested"
                        stroke="#f59e0b"
                        strokeWidth={2}
                        fill="none"
                        name="Invested"
                      />
                    )}
                  </AreaChart>
                </ResponsiveContainer>
              ) : (
                <div className="flex justify-center items-center h-[300px]">
                  <p className="text-foreground-muted">
                    No transaction data for this period
                  </p>
                </div>
              )}
            </Card>

            {/* Summary Statistics */}
            <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
              <h3 className="text-lg font-semibold text-foreground mb-4">
                Summary Statistics
              </h3>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-6">
                <div>
                  <p className="text-sm text-foreground-muted mb-1">
                    Total Transactions
                  </p>
                  <p className="text-xl font-bold text-foreground">
                    {transactionsData?.length || 0}
                  </p>
                </div>
                <div>
                  <p className="text-sm text-foreground-muted mb-1">
                    Net Invested
                  </p>
                  <p className="text-xl font-bold text-foreground">
                    {formatCurrency(overviewFlow?.net_invested ?? 0)}
                  </p>
                </div>
                <div>
                  <p className="text-sm text-foreground-muted mb-1">
                    Investment Income
                  </p>
                  <p className="text-xl font-bold text-foreground">
                    {formatCurrency(
                      (overviewFlow?.dividends ?? 0) +
                        (overviewFlow?.realised_gains ?? 0),
                    )}
                  </p>
                </div>
                <div>
                  <p className="text-sm text-foreground-muted mb-1">
                    Average Transaction
                  </p>
                  <p className="text-xl font-bold text-foreground">
                    {transactionsData?.length
                      ? formatCurrency(
                          sumMoney(transactionsData, (t: any) =>
                            absMoney(t.amount),
                          ) / transactionsData.length,
                        )
                      : formatCurrency(0)}
                  </p>
                </div>
                <div>
                  <p className="text-sm text-foreground-muted mb-1">
                    Savings Rate
                  </p>
                  <p
                    className={`text-xl font-bold ${incomeExpensesData?.net >= 0 ? "text-success" : "text-error"}`}
                  >
                    {incomeExpensesData?.income > 0
                      ? `${percentOf(incomeExpensesData.net, incomeExpensesData.income)}%`
                      : "0%"}
                  </p>
                </div>
                <div>
                  <p className="text-sm text-foreground-muted mb-1">
                    Net Change
                  </p>
                  <p
                    className={`text-xl font-bold ${incomeExpensesData?.net >= 0 ? "text-success" : "text-error"}`}
                  >
                    {formatCurrency(incomeExpensesData?.net || 0)}
                  </p>
                </div>
              </div>
            </Card>
          </div>
        </TabsContent>

        {/* Spending Trends Tab */}
        <TabsContent value="trends">
          <div className="space-y-6 mt-4">
            {/* Controls */}
            <div className="flex flex-wrap gap-2">
              <Select value={selectedOwner} onValueChange={setSelectedOwner}>
                <SelectTrigger className="w-full sm:w-[150px]">
                  <Users className="w-4 h-4 mr-2" />
                  <SelectValue placeholder="All Owners" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="">All Owners</SelectItem>
                  {owners?.map((owner: any) => (
                    <SelectItem key={owner.id} value={String(owner.id)}>
                      {owner.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <PeriodFilter period={trendPeriod} options={MONTH_PRESETS} />

              <Autocomplete
                options={spendingTrendsData?.all_categories || []}
                value={trendCategory}
                onChange={(value) => setTrendCategory(value)}
                placeholder="Filter by Category"
                className="w-full sm:w-[250px]"
              />
            </div>

            {trendsLoading ? (
              <div className="flex justify-center items-center min-h-[40vh]">
                <Spinner size="lg" />
              </div>
            ) : spendingTrendsData ? (
              <>
                {/* Usual month, last complete month, month in progress */}
                {spendingTrendsData.analysis ? (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <Card className="p-5 rounded-xl border border-border bg-card/50">
                      <p className="text-sm text-foreground-muted">Usual month</p>
                      <p className="text-2xl font-bold text-foreground mt-1">
                        {formatCurrency(spendingTrendsData.analysis.summary.usual)}
                      </p>
                      <p className="text-xs text-foreground-muted mt-1">
                        Median of{" "}
                        {spendingTrendsData.analysis.summary.usual_months === 1
                          ? spendingTrendsData.analysis.summary.usual_from
                          : `${spendingTrendsData.analysis.summary.usual_from} – ${spendingTrendsData.analysis.summary.usual_to}`}
                      </p>
                    </Card>
                    <Card className="p-5 rounded-xl border border-border bg-card/50">
                      <p className="text-sm text-foreground-muted">
                        {spendingTrendsData.analysis.summary.last_month}
                      </p>
                      <p className="text-2xl font-bold text-foreground mt-1">
                        {formatCurrency(spendingTrendsData.analysis.summary.last)}
                      </p>
                      <p
                        className={`text-xs mt-1 ${
                          spendingTrendsData.analysis.summary.difference > 0
                            ? "text-error"
                            : "text-success"
                        }`}
                      >
                        {spendingTrendsData.analysis.summary.difference > 0
                          ? "+"
                          : spendingTrendsData.analysis.summary.difference < 0
                            ? "−"
                            : ""}
                        {formatCurrency(
                          Math.abs(spendingTrendsData.analysis.summary.difference),
                        )}
                        {spendingTrendsData.analysis.summary.difference_percent != null &&
                          ` (${spendingTrendsData.analysis.summary.difference_percent > 0 ? "+" : ""}${spendingTrendsData.analysis.summary.difference_percent}%)`}{" "}
                        <span className="text-foreground-muted">vs usual month</span>
                      </p>
                    </Card>
                    <Card className="p-5 rounded-xl border border-border bg-card/50">
                      <p className="text-sm text-foreground-muted">
                        {trendInProgress
                          ? `${trendInProgress.month} so far`
                          : "Month in progress"}
                      </p>
                      <p className="text-2xl font-bold text-foreground mt-1">
                        {trendInProgress
                          ? formatCurrency(trendInProgress.total_expenses)
                          : "—"}
                      </p>
                      <p className="text-xs text-foreground-muted mt-1">
                        Not finished, so not compared
                      </p>
                    </Card>
                  </div>
                ) : (
                  <div className="p-4 rounded-lg bg-primary/10 border border-primary/20 text-sm text-foreground-muted">
                    Comparing needs at least two complete months: choose a
                    longer period.
                  </div>
                )}

                {/* Spending per month, top categories stacked */}
                <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
                  <div className="flex flex-wrap items-baseline justify-between gap-2 mb-4">
                    <h3 className="text-lg font-semibold text-foreground">
                      Spending per month
                    </h3>
                    <span className="text-xs text-foreground-muted">
                      {trendCategory
                        ? `${trendCategory}, by subcategory`
                        : "Biggest categories of the period"}
                      ; a lighter bar is a month not finished
                    </span>
                  </div>
                  <ResponsiveContainer width="100%" height={360}>
                    <BarChart data={trendChartRows}>
                      <CartesianGrid
                        strokeDasharray="3 3"
                        stroke="#2a2a2a"
                        opacity={0.2}
                        horizontal={true}
                        vertical={false}
                      />
                      <XAxis
                        dataKey="label"
                        stroke="#888888"
                        fontSize={12}
                        tickLine={false}
                        axisLine={false}
                      />
                      <YAxis
                        stroke="#888888"
                        fontSize={12}
                        tickLine={false}
                        axisLine={false}
                        tickFormatter={(value) =>
                          Math.abs(value) >= 1000
                            ? `${(value / 1000).toFixed(1)}k`
                            : `${Math.round(value)}`
                        }
                      />
                      <Tooltip
                        cursor={false}
                        contentStyle={{
                          backgroundColor: "#0a0a0a",
                          border: "1px solid #2a2a2a",
                          borderRadius: "8px",
                          fontSize: "12px",
                        }}
                        labelStyle={{ color: "#888888" }}
                        itemStyle={{ color: "#e5e5e5" }}
                        formatter={(value: any) => formatCurrency(value)}
                      />
                      <Legend
                        iconType="circle"
                        wrapperStyle={{ paddingTop: "10px", fontSize: "12px" }}
                      />
                      {(spendingTrendsData.series || []).map(
                        (name: string, idx: number) => (
                          <Bar
                            key={name}
                            dataKey={name}
                            name={debtLabel(name)}
                            stackId="spending"
                            fill={
                              name.startsWith("Other ")
                                ? "#6b7280"
                                : SUBCATEGORY_COLORS[idx % SUBCATEGORY_COLORS.length]
                            }
                          >
                            {trendChartRows.map((row: any, i: number) => (
                              <Cell
                                key={i}
                                fillOpacity={row.complete ? 1 : 0.35}
                              />
                            ))}
                          </Bar>
                        ),
                      )}
                    </BarChart>
                  </ResponsiveContainer>
                </Card>

                {/* What changed: last complete month against the usual month */}
                {spendingTrendsData.analysis &&
                  spendingTrendsData.analysis.changes.length > 0 && (
                    <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
                      <h3 className="text-lg font-semibold text-foreground">
                        What changed
                      </h3>
                      <p className="text-xs text-foreground-muted mt-1 mb-4">
                        {spendingTrendsData.analysis.summary.last_month} against
                        the usual month, biggest differences first. Click a row
                        for its transactions.
                      </p>
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>
                              {trendCategory ? "Subcategory" : "Category"}
                            </TableHead>
                            <TableHead className="text-right">Usual</TableHead>
                            <TableHead className="text-right">
                              {spendingTrendsData.analysis.summary.last_month}
                            </TableHead>
                            <TableHead className="text-right">Change</TableHead>
                            <TableHead className="hidden md:table-cell">
                              Months
                            </TableHead>
                            <TableHead />
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {spendingTrendsData.analysis.changes.map((change: any) => {
                            const label =
                              CHANGE_LABELS[change.label] || CHANGE_LABELS.usual;
                            return (
                              <TableRow
                                key={change.name}
                                className="cursor-pointer hover:bg-surface-hover"
                                onClick={() =>
                                  navigateToTransactions({
                                    start_date: spendingTrendsData.start_date,
                                    end_date: spendingTrendsData.end_date,
                                    category_name: trendCategory || change.name,
                                    subcategory_name: trendCategory
                                      ? change.name
                                      : undefined,
                                  })
                                }
                              >
                                <TableCell className="font-medium text-foreground">
                                  {debtLabel(change.name)}
                                </TableCell>
                                <TableCell className="text-right text-foreground-muted">
                                  {formatCurrency(change.usual)}
                                </TableCell>
                                <TableCell className="text-right text-foreground">
                                  {formatCurrency(change.last)}
                                </TableCell>
                                <TableCell
                                  className={`text-right font-medium ${
                                    Math.abs(change.difference) < 0.005
                                      ? "text-foreground-muted"
                                      : change.difference > 0
                                        ? "text-error"
                                        : "text-success"
                                  }`}
                                >
                                  {change.difference > 0 ? "+" : change.difference < 0 ? "−" : ""}
                                  {formatCurrency(Math.abs(change.difference))}
                                  {change.difference_percent != null && (
                                    <span className="text-xs font-normal ml-1">
                                      ({change.difference_percent > 0 ? "+" : ""}
                                      {change.difference_percent}%)
                                    </span>
                                  )}
                                </TableCell>
                                <TableCell className="hidden md:table-cell">
                                  <Sparkline values={change.monthly} />
                                </TableCell>
                                <TableCell>
                                  <Badge variant={label.variant} size="sm">
                                    {label.text}
                                  </Badge>
                                </TableCell>
                              </TableRow>
                            );
                          })}
                        </TableBody>
                      </Table>
                      <p className="text-xs text-foreground-muted mt-4 leading-relaxed">
                        <span className="text-foreground">Usual</span>: the
                        median of the complete months before, so one holiday or
                        yearly bill does not shift it.{" "}
                        <span className="text-foreground">Above / Below usual</span>:
                        more than 20% and {formatCurrency(10)} away from it.{" "}
                        <span className="text-foreground">Rising / Falling</span>:
                        the last 3 months all above / below the 3 before.{" "}
                        <span className="text-foreground">Occasional</span>:
                        spent in half of the months or fewer, so a difference is
                        not a trend. <span className="text-foreground">New</span>:
                        nothing spent in the months before.
                      </p>
                    </Card>
                  )}

                {/* Spending Breakdown Sunburst */}
                {trendSlices.length > 0 && (
                  <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
                    <div className="flex items-baseline justify-between mb-4">
                      <h3 className="text-lg font-semibold text-foreground">
                        Spending Distribution
                      </h3>
                      <span className="text-xs text-foreground-muted">
                        Hover a category for its subcategory split
                      </span>
                    </div>
                    <CategorySunburst
                      slices={trendSlices}
                      formatValue={formatCurrency}
                      height={400}
                      onSelect={({ category }) =>
                        // The API echoes back the range it actually covered,
                        // which is correct for both presets and custom ranges.
                        navigateToTransactions({
                          start_date: spendingTrendsData.start_date,
                          end_date: spendingTrendsData.end_date,
                          // The ring shows "Debt (with loans paid back)".
                          category_name:
                            category === debtLabel("Debt") ? "Debt" : category,
                        })
                      }
                    />
                  </Card>
                )}

              </>
            ) : (
              <div className="p-4 rounded-lg bg-primary/10 border border-primary/20">
                <p className="text-foreground-muted">
                  No spending trends data available
                </p>
              </div>
            )}
          </div>
        </TabsContent>

        {/* Monthly Summary Tab */}
        <TabsContent value="monthly">
          <div className="space-y-6 mt-4">
            {/* Controls */}
            <div className="flex flex-wrap gap-2">
              <Select value={selectedOwner} onValueChange={setSelectedOwner}>
                <SelectTrigger className="w-full sm:w-[150px]">
                  <Users className="w-4 h-4 mr-2" />
                  <SelectValue placeholder="All Owners" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="">All Owners</SelectItem>
                  {owners?.map((owner: any) => (
                    <SelectItem key={owner.id} value={String(owner.id)}>
                      {owner.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              {/* The year only applies when a specific month is selected */}
              {!summaryPeriod.isCustom && (
                <Select value={summaryYear} onValueChange={setSummaryYear}>
                  <SelectTrigger className="w-full sm:w-[120px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {[...Array(5)].map((_, i) => {
                      const year = new Date().getFullYear() - i;
                      return (
                        <SelectItem key={year} value={year.toString()}>
                          {year}
                        </SelectItem>
                      );
                    })}
                  </SelectContent>
                </Select>
              )}

              <PeriodFilter period={summaryPeriod} options={MONTH_NAMES} />
            </div>

            {summaryLoading ? (
              <div className="flex justify-center items-center min-h-[40vh]">
                <Spinner size="lg" />
              </div>
            ) : monthlySummaryData ? (
              <>
                {/* Summary Metrics */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <KPICard
                    title="Income"
                    value={formatCurrency(monthlySummaryData.income)}
                    icon={
                      <ArrowUpCircle size={24} className="text-emerald-500" />
                    }
                    iconColor="bg-emerald-500"
                    colorClass="text-foreground"
                  />
                  <KPICard
                    title="Expenses"
                    value={formatCurrency(monthlySummaryData.expenses)}
                    icon={
                      <ArrowDownCircle size={24} className="text-rose-500" />
                    }
                    iconColor="bg-rose-500"
                    colorClass="text-foreground"
                  />
                  <KPICard
                    title="Net Savings"
                    value={formatCurrency(monthlySummaryData.net)}
                    icon={
                      <Wallet
                        size={24}
                        className={
                          monthlySummaryData.net >= 0
                            ? "text-emerald-500"
                            : "text-rose-500"
                        }
                      />
                    }
                    iconColor={
                      monthlySummaryData.net >= 0
                        ? "bg-emerald-500"
                        : "bg-rose-500"
                    }
                    colorClass="text-foreground"
                  />
                  <KPICard
                    title="Transactions"
                    value={monthlySummaryData.transaction_count}
                    icon={<Landmark size={24} className="text-blue-500" />}
                    iconColor="bg-blue-500"
                    colorClass="text-foreground"
                  />
                </div>

                {/* Spending by Category */}
                {monthlySummaryData.where_money_went && (
                  <WhereMoneyWent
                    data={monthlySummaryData.where_money_went}
                    formatCurrency={formatCurrency}
                  />
                )}

                {monthlySummaryData.spending_by_category?.length > 0 && (
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
                      <div className="flex items-baseline justify-between mb-4">
                        <h3 className="text-lg font-semibold text-foreground">
                          Top Spending Categories
                        </h3>
                        <span className="text-xs text-foreground-muted">
                          Click a row for subcategories
                        </span>
                      </div>
                      <Card className="overflow-hidden border border-border rounded-lg">
                        <Table>
                          <TableHeader>
                            <TableRow>
                              <TableHead>Category</TableHead>
                              <TableHead className="text-right">
                                Amount
                              </TableHead>
                              <TableHead className="text-right">
                                % of Total
                              </TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {monthlySummaryData.spending_by_category
                              .slice(0, 10)
                              .map((cat: any) => {
                                const isExpanded =
                                  expandedSummaryCategories.has(cat.category);
                                const hasSubcategories =
                                  cat.subcategories?.length > 0;
                                return (
                                  <React.Fragment key={cat.category}>
                                    <TableRow
                                      className={
                                        hasSubcategories
                                          ? "cursor-pointer hover:bg-muted/50"
                                          : ""
                                      }
                                      onClick={() => {
                                        if (!hasSubcategories) return;
                                        setExpandedSummaryCategories((prev) => {
                                          const next = new Set(prev);
                                          if (next.has(cat.category)) {
                                            next.delete(cat.category);
                                          } else {
                                            next.add(cat.category);
                                          }
                                          return next;
                                        });
                                      }}
                                    >
                                      <TableCell className="flex items-center gap-2">
                                        {hasSubcategories &&
                                          (isExpanded ? (
                                            <ChevronDown className="w-4 h-4" />
                                          ) : (
                                            <ChevronRight className="w-4 h-4" />
                                          ))}
                                        <span>{cat.category}</span>
                                      </TableCell>
                                      <TableCell className="text-right">
                                        {formatCurrency(cat.amount)}
                                      </TableCell>
                                      <TableCell className="text-right">
                                        {percentOf(
                                          cat.amount,
                                          monthlySummaryData.expenses,
                                        )}
                                        %
                                      </TableCell>
                                    </TableRow>
                                    {isExpanded &&
                                      cat.subcategories.map((sub: any) => (
                                        <TableRow
                                          key={`${cat.category}-${sub.category}`}
                                          className="bg-muted/30"
                                        >
                                          <TableCell className="pl-10 text-foreground-muted">
                                            {sub.category}
                                          </TableCell>
                                          <TableCell className="text-right text-foreground-muted">
                                            {formatCurrency(sub.amount)}
                                          </TableCell>
                                          <TableCell className="text-right text-foreground-muted">
                                            {percentOf(
                                              sub.amount,
                                              monthlySummaryData.expenses,
                                            )}
                                            %
                                          </TableCell>
                                        </TableRow>
                                      ))}
                                  </React.Fragment>
                                );
                              })}
                          </TableBody>
                        </Table>
                      </Card>
                    </Card>

                    <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
                      <div className="flex items-baseline justify-between mb-4">
                        <h3 className="text-lg font-semibold text-foreground">
                          Category Distribution
                        </h3>
                        <span className="text-xs text-foreground-muted">
                          Hover a category for its subcategory split
                        </span>
                      </div>
                      <CategorySunburst
                        slices={monthlySummarySlices}
                        formatValue={formatCurrency}
                        emptyMessage="No spending data for this period"
                        onSelect={({ category }) =>
                          navigateToTransactions({
                            start_date: monthlySummaryData.start_date,
                            end_date: monthlySummaryData.end_date,
                            category_name: category,
                          })
                        }
                      />
                    </Card>
                  </div>
                )}
              </>
            ) : (
              <div className="p-4 rounded-lg bg-primary/10 border border-primary/20">
                <p className="text-foreground-muted">
                  No data available for the selected month
                </p>
              </div>
            )}
          </div>
        </TabsContent>

        {/* Net Worth History Tab */}
        <TabsContent value="networth">
          <div className="space-y-6 mt-4">
            {/* Controls */}
            <div className="flex gap-2">
              <Select value={selectedOwner} onValueChange={setSelectedOwner}>
                <SelectTrigger className="w-full sm:w-[150px]">
                  <Users className="w-4 h-4 mr-2" />
                  <SelectValue placeholder="All Owners" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="">All Owners</SelectItem>
                  {owners?.map((owner: any) => (
                    <SelectItem key={owner.id} value={String(owner.id)}>
                      {owner.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <PeriodFilter
                period={netWorthPeriod}
                options={NET_WORTH_PRESETS}
              />
            </div>

            {extendedNetWorthLoading ? (
              <div className="flex justify-center items-center min-h-[40vh]">
                <Spinner size="lg" />
              </div>
            ) : extendedNetWorthData ? (
              <>
                {/* Net Worth Trend Chart */}
                <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
                  <h3 className="text-lg font-semibold text-foreground mb-4">
                    Net Worth Trend
                  </h3>
                  <ResponsiveContainer width="100%" height={400}>
                    <LineChart data={extendedNetWorthData.trend}>
                      <CartesianGrid
                        strokeDasharray="3 3"
                        stroke="#2a2a2a"
                        opacity={0.2}
                        horizontal={true}
                        vertical={false}
                      />
                      <XAxis
                        dataKey="month"
                        stroke="#888888"
                        fontSize={12}
                        tickLine={false}
                        axisLine={false}
                      />
                      <YAxis
                        stroke="#888888"
                        fontSize={12}
                        tickLine={false}
                        axisLine={false}
                        tickFormatter={(value) =>
                          `${(value / 1000).toFixed(0)}k`
                        }
                      />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: "#0a0a0a",
                          border: "1px solid #2a2a2a",
                          borderRadius: "8px",
                          fontSize: "12px",
                        }}
                        labelStyle={{ color: "#888888" }}
                        itemStyle={{ color: "#e5e5e5" }}
                        formatter={(value: any) => formatCurrency(value)}
                      />
                      <Legend
                        iconType="circle"
                        wrapperStyle={{ paddingTop: "10px" }}
                      />
                      <Line
                        type="monotone"
                        dataKey="cash"
                        stroke="#10b981"
                        strokeWidth={2}
                        name="Cash"
                      />
                      <Line
                        type="monotone"
                        dataKey="investments"
                        stroke="#f59e0b"
                        strokeWidth={2}
                        name="Investments"
                      />
                      <Line
                        type="monotone"
                        dataKey="debts"
                        stroke="#ef4444"
                        strokeWidth={2}
                        name="Debts"
                      />
                      <Line
                        type="monotone"
                        dataKey="net_worth"
                        stroke="#3b82f6"
                        strokeWidth={3}
                        name="Net Worth"
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </Card>

                {/* Net Worth History Table */}
                <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
                  <h3 className="text-lg font-semibold text-foreground mb-4">
                    Monthly Breakdown
                  </h3>
                  <div className="max-h-[400px] overflow-auto">
                    <Card className="overflow-hidden border border-border rounded-lg">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Month</TableHead>
                            <TableHead className="text-right">Assets</TableHead>
                            <TableHead className="text-right">Debts</TableHead>
                            <TableHead className="text-right">
                              Net Worth
                            </TableHead>
                            <TableHead className="text-right">Change</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {extendedNetWorthData.trend.map(
                            (row: any, idx: number) => {
                              const prevRow =
                                idx > 0
                                  ? extendedNetWorthData.trend[idx - 1]
                                  : null;
                              const change = prevRow
                                ? row.net_worth - prevRow.net_worth
                                : 0;
                              return (
                                <TableRow key={row.date}>
                                  <TableCell>{row.month}</TableCell>
                                  <TableCell className="text-right">
                                    {formatCurrency(row.assets)}
                                  </TableCell>
                                  <TableCell className="text-right">
                                    {formatCurrency(row.debts)}
                                  </TableCell>
                                  <TableCell className="text-right font-bold">
                                    {formatCurrency(row.net_worth)}
                                  </TableCell>
                                  <TableCell
                                    className={`text-right font-bold ${change >= 0 ? "text-success" : "text-error"}`}
                                  >
                                    {idx > 0
                                      ? (change >= 0 ? "+" : "") +
                                        formatCurrency(change)
                                      : "-"}
                                  </TableCell>
                                </TableRow>
                              );
                            },
                          )}
                        </TableBody>
                      </Table>
                    </Card>
                  </div>
                </Card>
              </>
            ) : (
              <div className="p-4 rounded-lg bg-primary/10 border border-primary/20">
                <p className="text-foreground-muted">
                  No net worth history available
                </p>
              </div>
            )}
          </div>
        </TabsContent>

        {/* By Category Tab */}
        <TabsContent value="bycategory">
          <div className="space-y-6 mt-4">
            {/* Controls */}
            <div className="flex flex-wrap gap-2">
              <Select value={selectedOwner} onValueChange={setSelectedOwner}>
                <SelectTrigger className="w-full sm:w-[150px]">
                  <Users className="w-4 h-4 mr-2" />
                  <SelectValue placeholder="All Owners" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="">All Owners</SelectItem>
                  {owners?.map((owner: any) => (
                    <SelectItem key={owner.id} value={String(owner.id)}>
                      {owner.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select
                value={categoryReportType}
                onValueChange={setCategoryReportType}
              >
                <SelectTrigger className="w-full sm:w-[250px]">
                  <SelectValue placeholder="Select a category" />
                </SelectTrigger>
                <SelectContent>
                  {categoryOptions?.map((category: any) => (
                    <SelectItem key={category.id} value={String(category.id)}>
                      {category.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <PeriodFilter period={categoryPeriod} options={MONTH_PRESETS} />
            </div>

            {!categoryReportType ? (
              <div className="p-4 rounded-lg bg-primary/10 border border-primary/20">
                <p className="text-foreground-muted">
                  Select a category to see its subcategory breakdown
                </p>
              </div>
            ) : categoryReportLoading ? (
              <div className="flex justify-center items-center min-h-[40vh]">
                <Spinner size="lg" />
              </div>
            ) : categoryReportData ? (
              <>
                {/* KPIs */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <KPICard
                    title={`Total — ${categoryReportData.category.name}${categoryReportData.with_loans ? " (with loans paid back)" : ""}`}
                    value={formatCurrency(categoryReportData.summary.total)}
                    icon={<Layers size={24} className="text-cyan-500" />}
                    iconColor="bg-cyan-500"
                    colorClass="text-foreground"
                  />
                  <KPICard
                    title="Monthly Average"
                    value={formatCurrency(
                      categoryReportData.summary.monthly_average,
                    )}
                    icon={<Calendar size={24} className="text-blue-500" />}
                    iconColor="bg-blue-500"
                    colorClass="text-foreground"
                  />
                  <KPICard
                    title="Transactions"
                    value={categoryReportData.summary.transaction_count}
                    icon={<Wallet size={24} className="text-violet-500" />}
                    iconColor="bg-violet-500"
                    colorClass="text-foreground"
                  />
                  <KPICard
                    title="Subcategories"
                    value={categoryReportData.summary.subcategory_count}
                    icon={<Tag size={24} className="text-amber-500" />}
                    iconColor="bg-amber-500"
                    colorClass="text-foreground"
                  />
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  {/* Subcategory distribution */}
                  <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
                    <div className="flex items-baseline justify-between mb-4">
                      <h3 className="text-lg font-semibold text-foreground">
                        Subcategory Distribution
                      </h3>
                      <span className="text-xs text-foreground-muted">
                        Click a slice to view transactions
                      </span>
                    </div>
                    <CategorySunburst
                      slices={categoryReportSlices}
                      formatValue={formatCurrency}
                      emptyMessage="No transactions in this category"
                      onSelect={({ category: subcategoryName }) =>
                        navigateToTransactions({
                          start_date: categoryReportData.start_date,
                          end_date: categoryReportData.end_date,
                          category_name: categoryReportData.category.name,
                          subcategory_name: subcategoryName,
                        })
                      }
                    />
                  </Card>

                  {/* Subcategory table */}
                  <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
                    <h3 className="text-lg font-semibold text-foreground mb-4">
                      Subcategories
                    </h3>
                    <div className="max-h-[300px] overflow-y-auto">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Subcategory</TableHead>
                            <TableHead className="text-right">Amount</TableHead>
                            <TableHead className="text-right">Trx</TableHead>
                            <TableHead className="text-right">Share</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {categoryReportData.subcategories.map((sub: any) => (
                            <TableRow key={sub.name}>
                              <TableCell>{sub.name}</TableCell>
                              <TableCell className="text-right">
                                {formatCurrency(sub.amount)}
                              </TableCell>
                              <TableCell className="text-right text-foreground-muted">
                                {sub.transaction_count}
                              </TableCell>
                              <TableCell className="text-right text-foreground-muted">
                                {sub.percentage}%
                              </TableCell>
                            </TableRow>
                          ))}
                          {categoryReportData.subcategories.length === 0 && (
                            <TableRow>
                              <TableCell
                                colSpan={4}
                                className="text-center text-foreground-muted"
                              >
                                No transactions in this period
                              </TableCell>
                            </TableRow>
                          )}
                        </TableBody>
                      </Table>
                    </div>
                  </Card>
                </div>

                {/* Monthly trend, stacked by subcategory */}
                <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
                  <h3 className="text-lg font-semibold text-foreground mb-4">
                    Monthly Trend by Subcategory
                  </h3>
                  <ResponsiveContainer width="100%" height={350}>
                    <BarChart data={categoryReportTrend}>
                      <CartesianGrid
                        strokeDasharray="3 3"
                        stroke="#2a2a2a"
                        opacity={0.2}
                        horizontal={true}
                        vertical={false}
                      />
                      <XAxis
                        dataKey="month"
                        stroke="#888888"
                        fontSize={12}
                        tickLine={false}
                        axisLine={false}
                      />
                      <YAxis
                        stroke="#888888"
                        fontSize={12}
                        tickLine={false}
                        axisLine={false}
                        tickFormatter={(value) =>
                          `${(value / 1000).toFixed(0)}k`
                        }
                      />
                      <Tooltip
                        cursor={false}
                        contentStyle={{
                          backgroundColor: "#0a0a0a",
                          border: "1px solid #2a2a2a",
                          borderRadius: "8px",
                          fontSize: "12px",
                        }}
                        labelStyle={{ color: "#888888" }}
                        itemStyle={{ color: "#e5e5e5" }}
                        formatter={(value: any) => formatCurrency(value)}
                      />
                      <Legend
                        iconType="circle"
                        wrapperStyle={{ paddingTop: "10px", fontSize: "12px" }}
                      />
                      {categoryReportSeries.map((name: string, idx: number) => (
                        <Bar
                          key={name}
                          dataKey={name}
                          stackId="subcategories"
                          fill={
                            SUBCATEGORY_COLORS[idx % SUBCATEGORY_COLORS.length]
                          }
                        />
                      ))}
                    </BarChart>
                  </ResponsiveContainer>
                </Card>
              </>
            ) : null}
          </div>
        </TabsContent>

        {/* Money Flow Tab */}
        <TabsContent value="investments">
          <InvestmentsReport owners={owners} />
        </TabsContent>

        <TabsContent value="yearbyyear">
          <div className="space-y-6 mt-4">
            {/* Year and Month Selector */}
            <div className="flex flex-wrap gap-2 items-center">
              {/* The year only applies when not using an explicit range */}
              {!moneyFlowPeriod.isCustom && (
                <Autocomplete
                  options={yearByYearOptions}
                  value={yearByYearSelected}
                  onChange={(value) => setYearByYearSelected(value)}
                  placeholder="Select year"
                  className="w-full sm:w-[150px]"
                />
              )}
              <PeriodFilter
                period={moneyFlowPeriod}
                options={monthOptions}
                placeholder="All Year"
              />
              <span className="text-foreground-muted text-sm">
                {moneyFlowPeriod.isCustom
                  ? `${yearByYearData?.start_date ?? ""} → ${yearByYearData?.end_date ?? ""}`
                  : moneyFlowPeriod.preset
                    ? `${monthOptions.find((m) => m.value === moneyFlowPeriod.preset)?.label} ${yearByYearSelected}`
                    : `Full year ${yearByYearSelected}`}
              </span>
            </div>

            {yearByYearLoading ? (
              <div className="flex justify-center items-center min-h-[40vh]">
                <Spinner size="lg" />
              </div>
            ) : yearByYearData ? (
              <>
                {/* Summary KPI Cards */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  <KPICard
                    title="Total Income"
                    value={formatCurrency(yearByYearData.summary.total_income)}
                    icon={
                      <ArrowUpCircle size={24} className="text-emerald-500" />
                    }
                    iconColor="bg-emerald-500"
                    colorClass="text-success"
                  />
                  <KPICard
                    title="Total Expenses"
                    value={formatCurrency(
                      yearByYearData.summary.total_expenses,
                    )}
                    icon={
                      <ArrowDownCircle size={24} className="text-rose-500" />
                    }
                    iconColor="bg-rose-500"
                    colorClass="text-error"
                  />
                  <KPICard
                    title="Net Savings"
                    value={formatCurrency(yearByYearData.summary.net)}
                    icon={
                      <Wallet
                        size={24}
                        className={
                          yearByYearData.summary.net >= 0
                            ? "text-emerald-500"
                            : "text-rose-500"
                        }
                      />
                    }
                    iconColor={
                      yearByYearData.summary.net >= 0
                        ? "bg-emerald-500"
                        : "bg-rose-500"
                    }
                    colorClass={
                      yearByYearData.summary.net >= 0
                        ? "text-success"
                        : "text-error"
                    }
                  />
                </div>

                {/* What the savings became */}
                {yearByYearData.where_money_went && (
                  <WhereMoneyWent
                    data={yearByYearData.where_money_went}
                    formatCurrency={formatCurrency}
                  />
                )}

                {/* Sankey Diagram - Money Flow */}
                {yearByYearData.sankey &&
                  yearByYearData.sankey.links.length > 0 && (
                    <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
                      <h3 className="text-lg font-semibold text-foreground mb-4">
                        Money Flow
                      </h3>
                      <div className="h-[400px]">
                        <ResponsiveSankey
                          data={{
                            nodes: yearByYearData.sankey.nodes.map(
                              (node: any) => ({
                                id: node.id,
                                nodeColor:
                                  node.type === "income"
                                    ? "#10b981"
                                    : node.type === "expense"
                                      ? "#ef4444"
                                      : "#3b82f6",
                              }),
                            ),
                            links: yearByYearData.sankey.links,
                          }}
                          margin={{
                            top: 20,
                            right: isMobile ? 20 : 160,
                            bottom: 20,
                            left: isMobile ? 20 : 160,
                          }}
                          align="justify"
                          colors={(node: any) => {
                            const nodeData = yearByYearData.sankey.nodes.find(
                              (n: any) => n.id === node.id,
                            );
                            if (nodeData?.type === "income") return "#10b981";
                            if (nodeData?.type === "expense") return "#ef4444";
                            return "#3b82f6";
                          }}
                          nodeOpacity={1}
                          nodeHoverOpacity={1}
                          nodeThickness={18}
                          nodeSpacing={24}
                          nodeBorderWidth={0}
                          nodeBorderRadius={3}
                          linkOpacity={0.5}
                          linkHoverOpacity={0.8}
                          linkContract={3}
                          enableLinkGradient={true}
                          labelPosition="outside"
                          labelOrientation="horizontal"
                          labelPadding={16}
                          labelTextColor="#888888"
                          label={(node: any) => {
                            const nodeData = yearByYearData.sankey.nodes.find(
                              (n: any) => n.id === node.id,
                            );
                            return nodeData?.label || node.id;
                          }}
                          theme={{
                            tooltip: {
                              container: {
                                background: "#0a0a0a",
                                border: "1px solid #2a2a2a",
                                borderRadius: "8px",
                                fontSize: "12px",
                              },
                            },
                          }}
                          valueFormat={(value) => formatCurrency(value)}
                        />
                      </div>
                    </Card>
                  )}

                {/* Search input for tables */}
                <div className="flex items-center gap-2">
                  <Search className="w-4 h-4 text-foreground-muted" />
                  <Input
                    placeholder="Search categories, vendors, or tags..."
                    value={yearByYearSearch}
                    onChange={(e) => setYearByYearSearch(e.target.value)}
                    className="max-w-sm"
                  />
                </div>

                {/* 6 Tables in 2-column grid */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  {/* Income by Category with Subcategories */}
                  <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
                    <h3 className="text-lg font-semibold text-foreground mb-4 flex items-center gap-2">
                      <ArrowUpCircle className="w-5 h-5 text-emerald-500" />
                      Income by Category
                    </h3>
                    <div className="max-h-[400px] overflow-y-auto">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Category</TableHead>
                            <TableHead className="text-right">Amount</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {filteredIncomeCategories.map((item: any) => {
                            const isExpanded = expandedIncomeCategories.has(
                              item.name,
                            );
                            const hasSubcategories =
                              item.subcategories &&
                              item.subcategories.length > 0;
                            return (
                              <React.Fragment key={item.id || item.name}>
                                <TableRow
                                  className={
                                    hasSubcategories
                                      ? "cursor-pointer hover:bg-muted/50"
                                      : ""
                                  }
                                  onClick={() => {
                                    if (hasSubcategories) {
                                      setExpandedIncomeCategories((prev) => {
                                        const next = new Set(prev);
                                        if (next.has(item.name)) {
                                          next.delete(item.name);
                                        } else {
                                          next.add(item.name);
                                        }
                                        return next;
                                      });
                                    }
                                  }}
                                >
                                  <TableCell className="flex items-center gap-2">
                                    {hasSubcategories &&
                                      (isExpanded ? (
                                        <ChevronDown className="w-4 h-4" />
                                      ) : (
                                        <ChevronRight className="w-4 h-4" />
                                      ))}
                                    <span className="font-medium">
                                      {item.name}
                                    </span>
                                  </TableCell>
                                  <TableCell className="text-right text-success font-medium">
                                    {formatCurrency(item.amount)}
                                  </TableCell>
                                </TableRow>
                                {isExpanded &&
                                  item.subcategories?.map((sub: any) => (
                                    <TableRow
                                      key={`${item.name}-${sub.name}`}
                                      className="bg-muted/30"
                                    >
                                      <TableCell className="pl-10 text-foreground-muted">
                                        {sub.name}
                                      </TableCell>
                                      <TableCell className="text-right text-success/80">
                                        {formatCurrency(sub.amount)}
                                      </TableCell>
                                    </TableRow>
                                  ))}
                              </React.Fragment>
                            );
                          })}
                          {filteredIncomeCategories.length === 0 && (
                            <TableRow>
                              <TableCell
                                colSpan={2}
                                className="text-center text-foreground-muted"
                              >
                                No income data
                              </TableCell>
                            </TableRow>
                          )}
                        </TableBody>
                      </Table>
                    </div>
                  </Card>

                  {/* Expenses by Category with Subcategories */}
                  <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
                    <h3 className="text-lg font-semibold text-foreground mb-4 flex items-center gap-2">
                      <ArrowDownCircle className="w-5 h-5 text-rose-500" />
                      Expenses by Category
                    </h3>
                    <div className="max-h-[400px] overflow-y-auto">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Category</TableHead>
                            <TableHead className="text-right">Amount</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {filteredExpenseCategories.map((item: any) => {
                            const isExpanded = expandedExpenseCategories.has(
                              item.name,
                            );
                            const hasSubcategories =
                              item.subcategories &&
                              item.subcategories.length > 0;
                            return (
                              <React.Fragment key={item.id || item.name}>
                                <TableRow
                                  className={
                                    hasSubcategories
                                      ? "cursor-pointer hover:bg-muted/50"
                                      : ""
                                  }
                                  onClick={() => {
                                    if (hasSubcategories) {
                                      setExpandedExpenseCategories((prev) => {
                                        const next = new Set(prev);
                                        if (next.has(item.name)) {
                                          next.delete(item.name);
                                        } else {
                                          next.add(item.name);
                                        }
                                        return next;
                                      });
                                    }
                                  }}
                                >
                                  <TableCell className="flex items-center gap-2">
                                    {hasSubcategories &&
                                      (isExpanded ? (
                                        <ChevronDown className="w-4 h-4" />
                                      ) : (
                                        <ChevronRight className="w-4 h-4" />
                                      ))}
                                    <span className="font-medium">
                                      {item.name}
                                    </span>
                                  </TableCell>
                                  <TableCell className="text-right text-error font-medium">
                                    {formatCurrency(item.amount)}
                                  </TableCell>
                                </TableRow>
                                {isExpanded &&
                                  item.subcategories?.map((sub: any) => (
                                    <TableRow
                                      key={`${item.name}-${sub.name}`}
                                      className="bg-muted/30"
                                    >
                                      <TableCell className="pl-10 text-foreground-muted">
                                        {sub.name}
                                      </TableCell>
                                      <TableCell className="text-right text-error/80">
                                        {formatCurrency(sub.amount)}
                                      </TableCell>
                                    </TableRow>
                                  ))}
                              </React.Fragment>
                            );
                          })}
                          {filteredExpenseCategories.length === 0 && (
                            <TableRow>
                              <TableCell
                                colSpan={2}
                                className="text-center text-foreground-muted"
                              >
                                No expense data
                              </TableCell>
                            </TableRow>
                          )}
                        </TableBody>
                      </Table>
                    </div>
                  </Card>

                  {/* Income by Vendor */}
                  <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
                    <h3 className="text-lg font-semibold text-foreground mb-4 flex items-center gap-2">
                      <Users className="w-5 h-5 text-emerald-500" />
                      Income by Vendor
                    </h3>
                    <div className="max-h-[300px] overflow-y-auto">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Vendor</TableHead>
                            <TableHead className="text-right">Amount</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {filteredIncomeEntities.map(
                            (item: any, index: number) => (
                              <TableRow key={item.name + index}>
                                <TableCell>{item.name}</TableCell>
                                <TableCell className="text-right text-success">
                                  {formatCurrency(item.amount)}
                                </TableCell>
                              </TableRow>
                            ),
                          )}
                          {filteredIncomeEntities.length === 0 && (
                            <TableRow>
                              <TableCell
                                colSpan={2}
                                className="text-center text-foreground-muted"
                              >
                                No income vendors
                              </TableCell>
                            </TableRow>
                          )}
                        </TableBody>
                      </Table>
                    </div>
                  </Card>

                  {/* Expenses by Vendor */}
                  <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
                    <h3 className="text-lg font-semibold text-foreground mb-4 flex items-center gap-2">
                      <Users className="w-5 h-5 text-rose-500" />
                      Expenses by Vendor
                    </h3>
                    <div className="max-h-[300px] overflow-y-auto">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Vendor</TableHead>
                            <TableHead className="text-right">Amount</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {filteredExpenseEntities.map(
                            (item: any, index: number) => (
                              <TableRow key={item.name + index}>
                                <TableCell>{item.name}</TableCell>
                                <TableCell className="text-right text-error">
                                  {formatCurrency(item.amount)}
                                </TableCell>
                              </TableRow>
                            ),
                          )}
                          {filteredExpenseEntities.length === 0 && (
                            <TableRow>
                              <TableCell
                                colSpan={2}
                                className="text-center text-foreground-muted"
                              >
                                No expense vendors
                              </TableCell>
                            </TableRow>
                          )}
                        </TableBody>
                      </Table>
                    </div>
                  </Card>

                  {/* Income by Tag */}
                  <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
                    <h3 className="text-lg font-semibold text-foreground mb-4 flex items-center gap-2">
                      <Tag className="w-5 h-5 text-emerald-500" />
                      Income by Tag
                    </h3>
                    <div className="max-h-[300px] overflow-y-auto">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Tag</TableHead>
                            <TableHead className="text-right">Amount</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {filteredIncomeTags.map(
                            (item: any, index: number) => (
                              <TableRow key={item.name + index}>
                                <TableCell>
                                  <Badge variant="secondary">{item.name}</Badge>
                                </TableCell>
                                <TableCell className="text-right text-success">
                                  {formatCurrency(item.amount)}
                                </TableCell>
                              </TableRow>
                            ),
                          )}
                          {filteredIncomeTags.length === 0 && (
                            <TableRow>
                              <TableCell
                                colSpan={2}
                                className="text-center text-foreground-muted"
                              >
                                No income tags
                              </TableCell>
                            </TableRow>
                          )}
                        </TableBody>
                      </Table>
                    </div>
                  </Card>

                  {/* Expenses by Tag */}
                  <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
                    <h3 className="text-lg font-semibold text-foreground mb-4 flex items-center gap-2">
                      <Tag className="w-5 h-5 text-rose-500" />
                      Expenses by Tag
                    </h3>
                    <div className="max-h-[300px] overflow-y-auto">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Tag</TableHead>
                            <TableHead className="text-right">Amount</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {filteredExpenseTags.map(
                            (item: any, index: number) => (
                              <TableRow key={item.name + index}>
                                <TableCell>
                                  <Badge variant="secondary">{item.name}</Badge>
                                </TableCell>
                                <TableCell className="text-right text-error">
                                  {formatCurrency(item.amount)}
                                </TableCell>
                              </TableRow>
                            ),
                          )}
                          {filteredExpenseTags.length === 0 && (
                            <TableRow>
                              <TableCell
                                colSpan={2}
                                className="text-center text-foreground-muted"
                              >
                                No expense tags
                              </TableCell>
                            </TableRow>
                          )}
                        </TableBody>
                      </Table>
                    </div>
                  </Card>
                </div>
              </>
            ) : (
              <div className="p-4 rounded-lg bg-primary/10 border border-primary/20">
                <p className="text-foreground-muted">
                  No data available for {yearByYearSelected}
                </p>
              </div>
            )}
          </div>
        </TabsContent>

        {/* Tag Reports Tab */}
        <TabsContent value="tags">
          <div className="space-y-6 mt-4">
            {/* Tag Selection and Date Range */}
            <div className="flex flex-wrap gap-2">
              <Autocomplete
                options={allTags || []}
                value={selectedTag}
                onChange={(value) => setSelectedTag(value)}
                placeholder="Choose a tag"
                className="w-full sm:w-[250px]"
              />

              <Select value={dateRange} onValueChange={handleDateRangeChange}>
                <SelectTrigger className="w-full sm:w-[180px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="current_month">Current Month</SelectItem>
                  <SelectItem value="last_month">Last Month</SelectItem>
                  <SelectItem value="last_3_months">Last 3 Months</SelectItem>
                  <SelectItem value="last_6_months">Last 6 Months</SelectItem>
                  <SelectItem value="year_to_date">Year to Date</SelectItem>
                  <SelectItem value="custom">Custom Range</SelectItem>
                </SelectContent>
              </Select>

              {dateRange === "custom" && (
                <>
                  <Input
                    type="date"
                    value={startDateInput}
                    onChange={(e) => setStartDateInput(e.target.value)}
                    className="w-full sm:w-[150px]"
                  />
                  <Input
                    type="date"
                    value={endDateInput}
                    onChange={(e) => setEndDateInput(e.target.value)}
                    className="w-full sm:w-[150px]"
                  />
                </>
              )}
            </div>

            {/* Tag Report Content */}
            {!selectedTag ? (
              <div className="text-center py-16">
                <Tag className="w-20 h-20 text-foreground-muted mx-auto mb-4" />
                <h3 className="text-lg font-semibold text-foreground-muted mb-2">
                  Select a Tag to View Report
                </h3>
                <p className="text-sm text-foreground-muted">
                  Choose a tag from the dropdown above to see detailed analytics
                </p>
              </div>
            ) : tagReportLoading ? (
              <div className="flex justify-center items-center min-h-[40vh]">
                <Spinner size="lg" />
              </div>
            ) : tagReportData ? (
              <>
                {/* Summary Metrics */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <KPICard
                    title="Total Transactions"
                    value={tagReportData.transaction_count}
                    icon={<Tag size={24} className="text-blue-500" />}
                    iconColor="bg-blue-500"
                    colorClass="text-foreground"
                  />
                  <KPICard
                    title="Total Income"
                    value={formatCurrency(tagReportData.total_income)}
                    icon={
                      <ArrowUpCircle size={24} className="text-emerald-500" />
                    }
                    iconColor="bg-emerald-500"
                    colorClass="text-foreground"
                  />
                  <KPICard
                    title="Total Expenses"
                    value={formatCurrency(tagReportData.total_expenses)}
                    icon={
                      <ArrowDownCircle size={24} className="text-rose-500" />
                    }
                    iconColor="bg-rose-500"
                    colorClass="text-foreground"
                  />
                  <KPICard
                    title="Net Amount"
                    value={formatCurrency(tagReportData.net)}
                    icon={
                      <Wallet
                        size={24}
                        className={
                          tagReportData.net >= 0
                            ? "text-emerald-500"
                            : "text-rose-500"
                        }
                      />
                    }
                    iconColor={
                      tagReportData.net >= 0 ? "bg-emerald-500" : "bg-rose-500"
                    }
                    colorClass="text-foreground"
                  />
                </div>

                {/* Charts Row */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  {/* Spending by Category */}
                  <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
                    <div className="flex items-baseline justify-between mb-4">
                      <h3 className="text-lg font-semibold text-foreground">
                        Spending by Category
                      </h3>
                      <span className="text-xs text-foreground-muted">
                        Hover a category for its subcategory split
                      </span>
                    </div>
                    <CategorySunburst
                      slices={tagCategorySlices}
                      formatValue={formatCurrency}
                    />
                  </Card>

                  {/* Distribution by Account */}
                  <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
                    <h3 className="text-lg font-semibold text-foreground mb-4">
                      Distribution by Account
                    </h3>
                    {tagReportData.distribution_by_account?.length > 0 ? (
                      <div className="h-[300px]">
                        <ResponsivePie
                          data={tagReportData.distribution_by_account.map(
                            (acc: any) => ({
                              id: acc.account,
                              label: acc.account,
                              value: absMoney(acc.amount),
                            }),
                          )}
                          margin={{
                            top: 20,
                            right: isMobile ? 20 : 80,
                            bottom: 20,
                            left: isMobile ? 20 : 80,
                          }}
                          innerRadius={0.5}
                          padAngle={0.7}
                          cornerRadius={3}
                          activeOuterRadiusOffset={8}
                          colors={[
                            "#3b82f6",
                            "#10b981",
                            "#f59e0b",
                            "#8b5cf6",
                            "#ec4899",
                            "#06b6d4",
                            "#84cc16",
                            "#ef4444",
                          ]}
                          borderWidth={1}
                          borderColor={{
                            from: "color",
                            modifiers: [["darker", 0.2]],
                          }}
                          arcLinkLabelsSkipAngle={10}
                          arcLinkLabelsTextColor="#888888"
                          arcLinkLabelsThickness={2}
                          arcLinkLabelsColor={{ from: "color" }}
                          arcLabelsSkipAngle={10}
                          arcLabelsTextColor={{
                            from: "color",
                            modifiers: [["darker", 2]],
                          }}
                          valueFormat={(value) => formatCurrency(value)}
                          theme={{
                            tooltip: {
                              container: {
                                background: "#0a0a0a",
                                border: "1px solid #2a2a2a",
                                borderRadius: "8px",
                                fontSize: "12px",
                              },
                            },
                          }}
                        />
                      </div>
                    ) : (
                      <div className="flex justify-center items-center h-[300px]">
                        <p className="text-foreground-muted">No account data</p>
                      </div>
                    )}
                  </Card>
                </div>

                {/* Monthly Trend */}
                {tagReportData.monthly_trend?.length > 0 && (
                  <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
                    <h3 className="text-lg font-semibold text-foreground mb-4">
                      Monthly Trend
                    </h3>
                    <ResponsiveContainer width="100%" height={300}>
                      <AreaChart data={tagReportData.monthly_trend}>
                        <defs>
                          <linearGradient
                            id="tagIncomeGradient"
                            x1="0"
                            y1="0"
                            x2="0"
                            y2="1"
                          >
                            <stop
                              offset="5%"
                              stopColor="#10b981"
                              stopOpacity={0.4}
                            />
                            <stop
                              offset="95%"
                              stopColor="#10b981"
                              stopOpacity={0}
                            />
                          </linearGradient>
                          <linearGradient
                            id="tagExpensesGradient"
                            x1="0"
                            y1="0"
                            x2="0"
                            y2="1"
                          >
                            <stop
                              offset="5%"
                              stopColor="#ef4444"
                              stopOpacity={0.4}
                            />
                            <stop
                              offset="95%"
                              stopColor="#ef4444"
                              stopOpacity={0}
                            />
                          </linearGradient>
                        </defs>
                        <CartesianGrid
                          strokeDasharray="3 3"
                          stroke="#2a2a2a"
                          opacity={0.2}
                          horizontal={true}
                          vertical={false}
                        />
                        <XAxis
                          dataKey="month"
                          stroke="#888888"
                          fontSize={12}
                          tickLine={false}
                          axisLine={false}
                        />
                        <YAxis
                          stroke="#888888"
                          fontSize={12}
                          tickLine={false}
                          axisLine={false}
                          tickFormatter={(value) =>
                            `${(value / 1000).toFixed(0)}k`
                          }
                        />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: "#0a0a0a",
                            border: "1px solid #2a2a2a",
                            borderRadius: "8px",
                            fontSize: "12px",
                          }}
                          labelStyle={{ color: "#888888" }}
                          itemStyle={{ color: "#e5e5e5" }}
                          formatter={(value: any) => formatCurrency(value)}
                        />
                        <Legend
                          iconType="circle"
                          wrapperStyle={{ paddingTop: "10px" }}
                        />
                        <Area
                          type="monotone"
                          dataKey="income"
                          stroke="#10b981"
                          strokeWidth={2}
                          fill="url(#tagIncomeGradient)"
                          name="Income"
                        />
                        <Area
                          type="monotone"
                          dataKey="expenses"
                          stroke="#ef4444"
                          strokeWidth={2}
                          fill="url(#tagExpensesGradient)"
                          name="Expenses"
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </Card>
                )}

                {/* Transactions Table */}
                {tagReportData.transactions?.length > 0 && (
                  <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
                    <h3 className="text-lg font-semibold text-foreground mb-4">
                      Transactions ({tagReportData.transactions.length})
                    </h3>
                    <div className="max-h-[400px] overflow-auto">
                      <Card className="overflow-hidden border border-border rounded-lg">
                        <Table>
                          <TableHeader>
                            <TableRow>
                              <TableHead>Date</TableHead>
                              <TableHead>Recipient</TableHead>
                              <TableHead>Description</TableHead>
                              <TableHead>Category</TableHead>
                              <TableHead>Account</TableHead>
                              <TableHead className="text-right">
                                Amount
                              </TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {tagReportData.transactions.map(
                              (transaction: any) => (
                                <TableRow key={transaction.id}>
                                  <TableCell>
                                    {format(
                                      new Date(transaction.transaction_date),
                                      "MMM dd, yyyy",
                                    )}
                                  </TableCell>
                                  <TableCell>
                                    {transaction.destinataire || "-"}
                                  </TableCell>
                                  <TableCell>
                                    {transaction.description}
                                  </TableCell>
                                  <TableCell>
                                    {/* The category name; `category` is only its
                                        classification (expense, income, transfer). */}
                                    <Badge variant="outline" size="sm">
                                      {transaction.subtype_name
                                        ? `${transaction.type_name} › ${transaction.subtype_name}`
                                        : transaction.type_name}
                                    </Badge>
                                  </TableCell>
                                  <TableCell>
                                    {transaction.account_name}
                                  </TableCell>
                                  <TableCell
                                    className={`text-right font-bold ${transaction.amount >= 0 ? "text-success" : "text-error"}`}
                                  >
                                    {formatCurrency(transaction.amount)}
                                  </TableCell>
                                </TableRow>
                              ),
                            )}
                          </TableBody>
                        </Table>
                      </Card>
                    </div>
                  </Card>
                )}
              </>
            ) : (
              <div className="p-4 rounded-lg bg-primary/10 border border-primary/20">
                <p className="text-foreground-muted">
                  No data available for the selected tag and date range
                </p>
              </div>
            )}
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
