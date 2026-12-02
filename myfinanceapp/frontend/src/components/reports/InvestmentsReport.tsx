// Reports › Investments: what the portfolio did in a period. The figures add up:
// end value = start value + net contributed + market gain.
import { Link } from "react-router-dom";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { format, parseISO, startOfYear, subMonths } from "date-fns";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Banknote, Coins, LineChart as LineChartIcon, PiggyBank, Receipt, TrendingUp, Users } from "lucide-react";
import {
  Card,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Spinner,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../shadcn";
import KPICard from "../KPICard";
import CategorySunburst from "../CategorySunburst";
import PeriodFilter from "../PeriodFilter";
import QueryError from "../QueryError";
import { accountsAPI, reportsAPI, investmentsAPI } from "../../services/api";
import { usePeriodFilter } from "../../hooks/usePeriodFilter";
import { sliceMoney } from "../../lib/money";
import { formatCurrency as formatCurrencyUtil } from "../../lib/utils";

const YEAR_TO_DATE = "ytd";
const ALL_TIME = "all";
const PERIODS = [
  { value: YEAR_TO_DATE, label: "Year to date" },
  { value: "12", label: "12 Months" },
  { value: "36", label: "3 Years" },
  { value: ALL_TIME, label: "All time" },
];
/** Earlier than any trade the app can hold. */
const ALL_TIME_START = "2000-01-01";

function periodDates(preset: string, startDate?: string, endDate?: string) {
  const today = format(new Date(), "yyyy-MM-dd");
  if (preset === YEAR_TO_DATE)
    return { start: format(startOfYear(new Date()), "yyyy-MM-dd"), end: today };
  if (preset === ALL_TIME) return { start: ALL_TIME_START, end: today };
  if (Number(preset) > 0)
    return {
      start: format(subMonths(new Date(), Number(preset)), "yyyy-MM-dd"),
      end: today,
    };
  return { start: startDate || today, end: endDate || today };
}

export default function InvestmentsReport({ owners }: { owners?: any[] }) {
  const period = usePeriodFilter(YEAR_TO_DATE, 12);
  const [ownerId, setOwnerId] = useState("");
  const [accountId, setAccountId] = useState("");
  const { start, end } = periodDates(period.preset, period.startDate, period.endDate);

  const { data: accounts } = useQuery({
    queryKey: ["accounts"],
    queryFn: async () => (await accountsAPI.getAll()).data.accounts,
  });
  const investmentAccounts = (accounts || []).filter(
    (a: any) =>
      a.account_type === "investment" &&
      (!ownerId || String(a.owner_id) === ownerId),
  );

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["investments-report", start, end, ownerId, accountId],
    queryFn: async () =>
      (
        await reportsAPI.getInvestments({
          start_date: start,
          end_date: end,
          ...(ownerId ? { owner_id: Number(ownerId) } : {}),
          ...(accountId ? { account_id: Number(accountId) } : {}),
        })
      ).data,
  });

  // Since the first purchase, whatever the period: what the Investments page's
  // "Total return" card showed before it moved here.
  const { data: sinceStart } = useQuery({
    queryKey: ["investments-summary", ownerId, accountId],
    queryFn: async () =>
      (
        await investmentsAPI.getSummary({
          ...(ownerId ? { owner_id: Number(ownerId) } : {}),
          ...(accountId ? { account_id: Number(accountId) } : {}),
        })
      ).data,
  });

  // "+12.3 %", or "—" when there is nothing to compare with.
  const pct = (value: number | null | undefined, signed = true) =>
    value == null
      ? "—"
      : `${signed && value > 0 ? "+" : ""}${value.toLocaleString(undefined, {
          maximumFractionDigits: 1,
          minimumFractionDigits: 1,
        })} %`;
  // The value chart in euros or as a return in percent.
  const [chartInPercent, setChartInPercent] = useState(false);

  const money = (amount: number) =>
    formatCurrencyUtil(amount, data?.currency || "EUR");

  // All time starts before the first trade: draw from where something exists.
  const chartRows = useMemo(() => {
    const series = data?.series || [];
    const first = series.findIndex((p: any) => p.value || p.contributed);
    return (first > 0 ? series.slice(first - 1) : series).map((p: any) => ({
      ...p,
      label: format(parseISO(p.date), "MMM yy"),
    }));
  }, [data]);

  const allocationSlices = useMemo(
    () =>
      (data?.allocation || []).map((kind: any) => ({
        name: kind.category,
        value: sliceMoney(kind.total),
        subcategories: kind.subcategories.map((sub: any) => ({
          name: sub.category,
          value: sliceMoney(sub.total),
        })),
      })),
    [data],
  );

  const filters = (
    <div className="flex flex-col sm:flex-row flex-wrap gap-2">
      <Select
        value={ownerId}
        onValueChange={(value) => {
          setOwnerId(value);
          setAccountId("");
        }}
      >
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
      <Select value={accountId} onValueChange={setAccountId}>
        <SelectTrigger className="w-full sm:w-[190px]">
          <SelectValue placeholder="All accounts" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="">All accounts</SelectItem>
          {investmentAccounts.map((account: any) => (
            <SelectItem key={account.id} value={String(account.id)}>
              {account.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <PeriodFilter period={period} options={PERIODS} />
    </div>
  );

  if (isError) {
    return (
      <div className="space-y-4 mt-4">
        {filters}
        <QueryError message="Failed to load the investments report" onRetry={refetch} />
      </div>
    );
  }

  const summary = data?.summary;

  return (
    <div className="space-y-6 mt-4">
      {filters}

      {isLoading || !summary ? (
        <div className="flex justify-center items-center min-h-[40vh]">
          <Spinner size="lg" />
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {/* Money-weighted (XIRR): per year from one year on, else for the period. */}
            <KPICard
              title="Your yearly return"
              value={
                summary.yearly_return_pct != null
                  ? `${pct(summary.yearly_return_pct)} a year`
                  : summary.period_return_pct != null
                    ? `${pct(summary.period_return_pct)} in this period`
                    : "—"
              }
              subtitle={
                summary.yearly_return_pct != null
                  ? "What your money earned per year, whenever you put it in or took it out, dividends included"
                  : "Less than a year: shown for the period, not per year (one good month would look like a huge yearly rate)"
              }
              icon={<TrendingUp size={24} className="text-violet-500" />}
              iconColor="bg-violet-500"
            />
            {sinceStart && (
              <KPICard
                title="Total return since the start"
                value={`${money(sinceStart.total_return)} · ${pct(sinceStart.total_return_on_bought_percent)}`}
                subtitle={`On ${money(sinceStart.total_bought)} put in. Value today, less what it cost, plus ${money(sinceStart.total_dividends)} dividends and ${money(sinceStart.realised_gains)} realised gains`}
                icon={<TrendingUp size={24} className="text-indigo-500" />}
                iconColor="bg-indigo-500"
              />
            )}
            <KPICard
              title="Value at period end"
              value={money(summary.end_value)}
              subtitle={`Started at ${money(summary.start_value)}`}
              icon={<LineChartIcon size={24} className="text-blue-500" />}
              iconColor="bg-blue-500"
            />
            <KPICard
              title="Net contributed"
              value={money(summary.net_contributed)}
              subtitle="Bought, less what sales brought in"
              icon={<PiggyBank size={24} className="text-amber-500" />}
              iconColor="bg-amber-500"
            />
            <KPICard
              title="Market gain"
              value={`${money(summary.market_gain)} · ${pct(summary.market_gain_pct)}`}
              subtitle="How much the investments themselves moved: on the value at the start plus what was bought"
              icon={<TrendingUp size={24} className="text-emerald-500" />}
              iconColor="bg-emerald-500"
            />
            <KPICard
              title="Dividends, net"
              value={money(summary.dividends)}
              subtitle={`${pct(summary.dividend_yield_pct, false)} yield: on the average value held`}
              icon={<Banknote size={24} className="text-teal-500" />}
              iconColor="bg-teal-500"
            />
            <KPICard
              title="Realised gain"
              value={money(summary.realised_gains)}
              icon={<Coins size={24} className="text-violet-500" />}
              iconColor="bg-violet-500"
            />
            <KPICard
              title="Fees and tax"
              value={money(summary.fees_and_tax)}
              subtitle={`${pct(summary.fees_pct, false)} of what you bought`}
              icon={<Receipt size={24} className="text-rose-500" />}
              iconColor="bg-rose-500"
            />
          </div>

          <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <h3 className="text-lg font-semibold text-foreground">
                {chartInPercent
                  ? "Return on the money contributed"
                  : "Value against money contributed"}
              </h3>
              <div className="inline-flex rounded-lg border border-border p-0.5" role="group">
                {[
                  { label: "€", percent: false },
                  { label: "%", percent: true },
                ].map((option) => (
                  <button
                    key={option.label}
                    type="button"
                    aria-pressed={chartInPercent === option.percent}
                    onClick={() => setChartInPercent(option.percent)}
                    className={`px-3 py-1 text-sm rounded-md ${
                      chartInPercent === option.percent
                        ? "bg-primary text-white"
                        : "text-foreground-muted hover:text-foreground"
                    }`}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>
            <ResponsiveContainer width="100%" height={320}>
              <LineChart data={chartRows}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                <XAxis dataKey="label" tick={{ fontSize: 12 }} />
                <YAxis
                  tick={{ fontSize: 12 }}
                  width={70}
                  tickFormatter={chartInPercent ? (v: number) => `${v} %` : undefined}
                />
                <Tooltip
                  formatter={(value: number) =>
                    chartInPercent ? pct(value) : money(value)
                  }
                />
                <Legend />
                {chartInPercent ? (
                  <Line
                    type="monotone"
                    dataKey="gain_pct"
                    name="Return"
                    stroke="#10b981"
                    strokeWidth={3}
                    dot={false}
                  />
                ) : (
                  <>
                    <Line
                      type="monotone"
                      dataKey="value"
                      name="Portfolio value"
                      stroke="#3b82f6"
                      strokeWidth={3}
                      dot={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="contributed"
                      name="Money contributed"
                      stroke="#94a3b8"
                      strokeWidth={2}
                      strokeDasharray="5 4"
                      dot={false}
                    />
                  </>
                )}
              </LineChart>
            </ResponsiveContainer>
            <p className="text-xs text-foreground-muted mt-3">
              Past values use the latest known price on each date: a daily quote
              where one was saved, otherwise the price of your last trade.
            </p>
          </Card>

          <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
            <h3 className="text-lg font-semibold text-foreground mb-4">Holdings</h3>
            {data.holdings.length === 0 ? (
              <p className="text-sm text-foreground-muted">
                Nothing held or traded in this period.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Holding</TableHead>
                      <TableHead className="text-right">Start</TableHead>
                      <TableHead className="text-right">Bought</TableHead>
                      <TableHead className="text-right">Sold</TableHead>
                      <TableHead className="text-right">Income</TableHead>
                      <TableHead className="text-right">End</TableHead>
                      <TableHead className="text-right">Gain in period</TableHead>
                      <TableHead className="text-right" title="Gain on the value at the start plus what was bought">
                        Gain %
                      </TableHead>
                      <TableHead className="text-right" title="Money-weighted: what the money in this holding earned per year (from one year on)">
                        Per year
                      </TableHead>
                      <TableHead className="text-right" title="Share of the portfolio at the end of the period">
                        Weight
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.holdings.map((row: any) => (
                      <TableRow key={row.holding_id ?? row.symbol}>
                        <TableCell>
                          <span className="font-medium text-foreground">{row.symbol}</span>
                          {row.name !== row.symbol && (
                            <span className="block text-xs text-foreground-muted">{row.name}</span>
                          )}
                        </TableCell>
                        <TableCell className="text-right whitespace-nowrap">{money(row.start_value)}</TableCell>
                        <TableCell className="text-right whitespace-nowrap">{money(row.bought)}</TableCell>
                        <TableCell className="text-right whitespace-nowrap">{money(row.sold)}</TableCell>
                        <TableCell className="text-right whitespace-nowrap">{money(row.income)}</TableCell>
                        <TableCell className="text-right whitespace-nowrap">{money(row.end_value)}</TableCell>
                        <TableCell
                          className={`text-right whitespace-nowrap font-medium ${row.gain >= 0 ? "text-success" : "text-error"}`}
                        >
                          {money(row.gain)}
                        </TableCell>
                        <TableCell
                          className={`text-right whitespace-nowrap ${row.gain >= 0 ? "text-success" : "text-error"}`}
                        >
                          {pct(row.gain_pct)}
                        </TableCell>
                        <TableCell
                          className={`text-right whitespace-nowrap ${
                            row.yearly_return_pct == null ? "text-foreground-muted" : row.yearly_return_pct >= 0 ? "text-success" : "text-error"
                          }`}
                        >
                          {pct(row.yearly_return_pct)}
                        </TableCell>
                        <TableCell className="text-right whitespace-nowrap text-foreground-muted">
                          {pct(row.weight_pct, false)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </Card>

          {/* Where the money is: by region and by sector (2.36.0) */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Breakdown
              title="By region"
              rows={data.by_country || []}
              money={money}
              notSet="Region not set"
              hint="The region or country set on each investment. For a fund, the main region it invests in."
            />
            <Breakdown
              title="By sector"
              rows={data.by_sector || []}
              money={money}
              notSet="Sector not set"
              hint="The sector set on each investment. For a fund covering everything, Diversified."
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
              <h3 className="text-lg font-semibold text-foreground mb-4">
                Allocation at period end
              </h3>
              <CategorySunburst
                slices={allocationSlices}
                formatValue={(value: number) =>
                  summary.end_value > 0
                    ? `${money(value)} · ${pct((value / summary.end_value) * 100, false)}`
                    : money(value)
                }
                height={320}
              />
            </Card>
            <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
              <h3 className="text-lg font-semibold text-foreground mb-4">
                Dividends by month
              </h3>
              {data.dividends_by_month.length === 0 ? (
                <p className="text-sm text-foreground-muted">
                  No dividends in this period.
                </p>
              ) : (
                <ResponsiveContainer width="100%" height={320}>
                  <BarChart data={data.dividends_by_month}>
                    <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                    <XAxis dataKey="month" tick={{ fontSize: 12 }} />
                    <YAxis tick={{ fontSize: 12 }} width={60} />
                    <Tooltip formatter={(value: number) => money(value)} />
                    <Bar dataKey="amount" name="Dividends" fill="#14b8a6" />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </Card>
          </div>

          <DividendsAhead money={money} />
        </>
      )}
    </div>
  );
}


/** Ranked bars of where the money is, "not set" last with where to set it. */
function Breakdown({
  title, rows, money, notSet, hint,
}: {
  title: string;
  rows: { name: string | null; total: number; percent: number | null }[];
  money: (value: number) => string;
  notSet: string;
  hint: string;
}) {
  const top = rows.reduce((max, row) => Math.max(max, row.total), 0);
  const missing = rows.find((row) => row.name === null);
  return (
    <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
      <h3 className="text-lg font-semibold text-foreground">{title}</h3>
      <p className="text-sm text-foreground-muted mb-4">{hint}</p>
      {rows.length === 0 ? (
        <p className="text-sm text-foreground-muted">Nothing held at the end of this period.</p>
      ) : (
        <div className="flex flex-col gap-2.5">
          {rows.map((row) => (
            <div key={row.name ?? "-"} className="grid items-center gap-3 text-sm"
                 style={{ gridTemplateColumns: "minmax(90px, 160px) minmax(0, 1fr) auto" }}>
              <span className={`truncate ${row.name ? "text-foreground" : "text-foreground-muted italic"}`}>
                {row.name ?? notSet}
              </span>
              <div className="h-2 rounded-full bg-surface-hover overflow-hidden">
                <div className={`h-full rounded-full bg-gradient-to-r ${row.name ? "from-primary/30 to-primary" : "from-foreground-subtle/20 to-foreground-subtle/50"}`}
                     style={{ width: `${top > 0 ? Math.max(2, (row.total / top) * 100) : 0}%` }} />
              </div>
              <span className="tabular-nums text-right text-foreground whitespace-nowrap">
                {money(row.total)}{row.percent != null ? ` · ${Math.round(row.percent)}%` : ""}
              </span>
            </div>
          ))}
        </div>
      )}
      {missing && (
        <p className="text-xs text-foreground-subtle mt-4">
          {money(missing.total)} has no {title === "By region" ? "region" : "sector"} yet: set it on the{" "}
          <Link to="/investments" className="text-primary hover:underline">Holdings</Link> page,
          in each security&apos;s window (Securities tab).
        </p>
      )}
    </Card>
  );
}


/** Dividends expected over the next 12 months (2.37.0): last year's, per share,
 *  for what is held today. Not tied to the period chosen above. */
function DividendsAhead({ money }: { money: (value: number) => string }) {
  const { data } = useQuery({
    queryKey: ["dividends-ahead"],
    queryFn: async () => (await reportsAPI.getDividendsAhead()).data as {
      total: number; months: { month: string; total: number; items: { name: string; amount: number }[] }[];
    },
    staleTime: 10 * 60 * 1000,
  });
  const top = (data?.months || []).reduce((max, m) => Math.max(max, m.total), 0);
  return (
    <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-lg font-semibold text-foreground">Dividends expected in the next 12 months</h3>
        {data && data.total > 0 && (
          <span className="text-lg font-semibold tabular-nums text-foreground">{money(data.total)}</span>
        )}
      </div>
      <p className="text-sm text-foreground-muted mb-4">
        The same as the last 12 months, per share, for what you hold today. Companies can change
        their dividend: this is an expectation, not a promise.
      </p>
      {!data || data.months.length === 0 ? (
        <p className="text-sm text-foreground-muted">No dividends received in the last 12 months, so none expected.</p>
      ) : (
        <div className="flex flex-col gap-2.5">
          {data.months.map((month) => (
            <div key={month.month} className="grid items-center gap-3 text-sm"
                 style={{ gridTemplateColumns: "minmax(80px, 120px) minmax(0, 1fr) auto" }}>
              <span className="text-foreground">{format(parseISO(`${month.month}-01`), "MMMM yyyy")}</span>
              <div title={month.items.map((i) => `${i.name}: ${money(i.amount)}`).join(", ")}
                   className="h-2 rounded-full bg-surface-hover overflow-hidden">
                <div className="h-full rounded-full bg-gradient-to-r from-success/30 to-success"
                     style={{ width: `${top > 0 ? Math.max(2, (month.total / top) * 100) : 0}%` }} />
              </div>
              <span className="tabular-nums text-right text-foreground whitespace-nowrap">
                {money(month.total)}
                <span className="block text-xs text-foreground-subtle truncate max-w-[220px]">
                  {month.items.map((i) => i.name).join(", ")}
                </span>
              </span>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
