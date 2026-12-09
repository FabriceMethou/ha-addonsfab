// Reports Page - Financial Analytics with Modern Design
import { useState, useMemo, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import PageHeader from "../components/PageHeader";
import type { SunburstSlice } from "../components/CategorySunburst";
import { usePeriodFilter } from "../hooks/usePeriodFilter";
import { useIsMobile } from "../hooks/useBreakpoint";
import { useQuery } from "@tanstack/react-query";
import {
  Tabs,
  TabsList,
  TabsTrigger,
  TabsContent,
  ReportsSkeleton,
} from "../components/shadcn";
import {
  Tag,
  Calendar,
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
  percentChange,
  addMoney,
} from "../lib/money";

// Nivo
import InvestmentsReport from "../components/reports/InvestmentsReport";
import ReviewReport from "../components/reports/ReviewReport";
import OverviewTab from "../components/reports/OverviewTab";
import TrendsTab from "../components/reports/TrendsTab";
import MonthlySummaryTab from "../components/reports/MonthlySummaryTab";
import NetWorthTab from "../components/reports/NetWorthTab";
import ByCategoryTab from "../components/reports/ByCategoryTab";
import MoneyFlowTab from "../components/reports/MoneyFlowTab";
import TagsTab from "../components/reports/TagsTab";

import { trendMonthLabel, toSunburstSlices } from "../components/reports/shared";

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
          <OverviewTab
            calculatePercentageChange={calculatePercentageChange}
            cashFlowData={cashFlowData}
            dateRange={dateRange}
            endDate={endDate}
            endDateInput={endDateInput}
            formatCurrency={formatCurrency}
            handleDateRangeChange={handleDateRangeChange}
            hasErrors={hasErrors}
            incomeExpensesBarData={incomeExpensesBarData}
            incomeExpensesData={incomeExpensesData}
            incomeExpensesError={incomeExpensesError}
            isCompleteDate={isCompleteDate}
            navigateToTransactions={navigateToTransactions}
            netWorthData={netWorthData}
            netWorthError={netWorthError}
            netWorthPeriodChange={netWorthPeriodChange}
            overviewFlow={overviewFlow}
            owners={owners}
            periodIsPast={periodIsPast}
            previousIncomeExpensesData={previousIncomeExpensesData}
            selectedOwner={selectedOwner}
            setEndDateInput={setEndDateInput}
            setSelectedOwner={setSelectedOwner}
            setStartDateInput={setStartDateInput}
            spendingError={spendingError}
            spendingSlices={spendingSlices}
            startDate={startDate}
            startDateInput={startDateInput}
            transactionsData={transactionsData}
          />
        </TabsContent>

        {/* Spending Trends Tab */}
        <TabsContent value="trends">
          <TrendsTab
            debtLabel={debtLabel}
            formatCurrency={formatCurrency}
            navigateToTransactions={navigateToTransactions}
            owners={owners}
            selectedOwner={selectedOwner}
            setSelectedOwner={setSelectedOwner}
            setTrendCategory={setTrendCategory}
            spendingTrendsData={spendingTrendsData}
            trendCategory={trendCategory}
            trendChartRows={trendChartRows}
            trendInProgress={trendInProgress}
            trendPeriod={trendPeriod}
            trendSlices={trendSlices}
            trendsLoading={trendsLoading}
          />
        </TabsContent>

        {/* Monthly Summary Tab */}
        <TabsContent value="monthly">
          <MonthlySummaryTab
            expandedSummaryCategories={expandedSummaryCategories}
            formatCurrency={formatCurrency}
            monthlySummaryData={monthlySummaryData}
            monthlySummarySlices={monthlySummarySlices}
            navigateToTransactions={navigateToTransactions}
            owners={owners}
            selectedOwner={selectedOwner}
            setExpandedSummaryCategories={setExpandedSummaryCategories}
            setSelectedOwner={setSelectedOwner}
            setSummaryYear={setSummaryYear}
            summaryLoading={summaryLoading}
            summaryPeriod={summaryPeriod}
            summaryYear={summaryYear}
          />
        </TabsContent>

        {/* Net Worth History Tab */}
        <TabsContent value="networth">
          <NetWorthTab
            extendedNetWorthData={extendedNetWorthData}
            extendedNetWorthLoading={extendedNetWorthLoading}
            formatCurrency={formatCurrency}
            netWorthPeriod={netWorthPeriod}
            owners={owners}
            selectedOwner={selectedOwner}
            setSelectedOwner={setSelectedOwner}
          />
        </TabsContent>

        {/* By Category Tab */}
        <TabsContent value="bycategory">
          <ByCategoryTab
            categoryOptions={categoryOptions}
            categoryPeriod={categoryPeriod}
            categoryReportData={categoryReportData}
            categoryReportLoading={categoryReportLoading}
            categoryReportSeries={categoryReportSeries}
            categoryReportSlices={categoryReportSlices}
            categoryReportTrend={categoryReportTrend}
            categoryReportType={categoryReportType}
            formatCurrency={formatCurrency}
            navigateToTransactions={navigateToTransactions}
            owners={owners}
            selectedOwner={selectedOwner}
            setCategoryReportType={setCategoryReportType}
            setSelectedOwner={setSelectedOwner}
          />
        </TabsContent>

        {/* Money Flow Tab */}
        <TabsContent value="investments">
          <InvestmentsReport owners={owners} />
        </TabsContent>

        <TabsContent value="yearbyyear">
          <MoneyFlowTab
            expandedExpenseCategories={expandedExpenseCategories}
            expandedIncomeCategories={expandedIncomeCategories}
            filteredExpenseCategories={filteredExpenseCategories}
            filteredExpenseEntities={filteredExpenseEntities}
            filteredExpenseTags={filteredExpenseTags}
            filteredIncomeCategories={filteredIncomeCategories}
            filteredIncomeEntities={filteredIncomeEntities}
            filteredIncomeTags={filteredIncomeTags}
            formatCurrency={formatCurrency}
            isMobile={isMobile}
            moneyFlowPeriod={moneyFlowPeriod}
            monthOptions={monthOptions}
            setExpandedExpenseCategories={setExpandedExpenseCategories}
            setExpandedIncomeCategories={setExpandedIncomeCategories}
            setYearByYearSearch={setYearByYearSearch}
            setYearByYearSelected={setYearByYearSelected}
            yearByYearData={yearByYearData}
            yearByYearLoading={yearByYearLoading}
            yearByYearOptions={yearByYearOptions}
            yearByYearSearch={yearByYearSearch}
            yearByYearSelected={yearByYearSelected}
          />
        </TabsContent>

        {/* Tag Reports Tab */}
        <TabsContent value="tags">
          <TagsTab
            allTags={allTags}
            dateRange={dateRange}
            endDateInput={endDateInput}
            formatCurrency={formatCurrency}
            handleDateRangeChange={handleDateRangeChange}
            isMobile={isMobile}
            selectedTag={selectedTag}
            setEndDateInput={setEndDateInput}
            setSelectedTag={setSelectedTag}
            setStartDateInput={setStartDateInput}
            startDateInput={startDateInput}
            tagCategorySlices={tagCategorySlices}
            tagReportData={tagReportData}
            tagReportLoading={tagReportLoading}
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}
