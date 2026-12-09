import PeriodFilter from "../PeriodFilter";
import { Card, Spinner, Table, TableHeader, TableBody, TableHead, TableRow, TableCell, Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "../shadcn";
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from "recharts";
import { Users } from "lucide-react";
import { NET_WORTH_PRESETS } from "./shared";

/** Moved out of the page unchanged; every prop is the page's own. */
export default function NetWorthTab(props: any) {
  const { extendedNetWorthData, extendedNetWorthLoading, formatCurrency, netWorthPeriod, owners, selectedOwner, setSelectedOwner } = props;
  return (
    <>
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
    </>
  );
}
