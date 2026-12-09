import { Card, Button, Badge, Spinner, Table, TableHeader, TableBody, TableHead, TableRow, TableCell, Switch, Label } from "../shadcn";
import { Plus, Pencil, Trash2, Euro, RefreshCw } from "lucide-react";
import { reciprocalRate } from "../../lib/money";

/** Moved out of the page unchanged; every prop is the page's own. */
export default function CurrenciesCard(props: any) {
  const { autoRates, autoRatesMutation, currenciesData, currenciesLoading, handleEditCurrency, rateStatus, refreshRatesMutation, resetCurrencyForm, setCurrencyDialog, setDeleteCurrencyConfirm, setEditingCurrency, user } = props;
  return (
    <>
      {/* Currency Management */}
      <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <Euro className="w-5 h-5 text-primary" />
            <h2 className="text-lg font-semibold text-foreground">
              Currency Management
            </h2>
          </div>
          <Button
            size="sm"
            onClick={() => {
              setEditingCurrency(null);
              resetCurrencyForm();
              setCurrencyDialog(true);
            }}
          >
            <Plus className="w-4 h-4 mr-2" />
            Add Currency
          </Button>
        </div>
        <div className="border-t border-border pt-4">
          <div className="flex flex-wrap items-start justify-between gap-4 mb-4">
            <div className="min-w-0">
              <Label className="text-base font-medium text-foreground">
                Update the rates every day
              </Label>
              <p className="text-sm text-foreground-muted">
                Rates from the European Central Bank, which publishes them on
                working days. Each transaction is converted at the rate of its
                own date; balances at the latest rate. This sends only currency
                codes and dates to api.frankfurter.dev.
                {rateStatus?.rates_date && ` Latest rates: ${rateStatus.rates_date}.`}
              </p>
            </div>
            <div className="flex items-center gap-3">
              {user?.is_admin && (
                <Button
                  size="sm"
                  variant="outline"
                  loading={refreshRatesMutation.isPending}
                  onClick={() => refreshRatesMutation.mutate()}
                >
                  <RefreshCw className="w-4 h-4 mr-2" />
                  Refresh now
                </Button>
              )}
              <Switch
                checked={autoRates}
                onChange={(checked) => autoRatesMutation.mutate(checked)}
              />
            </div>
          </div>

          {currenciesLoading ? (
            <div className="flex justify-center p-6">
              <Spinner />
            </div>
          ) : (
            <Card className="overflow-hidden border border-border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Code</TableHead>
                    <TableHead>Name</TableHead>
                    <TableHead>Symbol</TableHead>
                    <TableHead className="text-right">Exchange Rate</TableHead>
                    <TableHead className="text-center">Source</TableHead>
                    <TableHead className="text-center">Status</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {Array.isArray(currenciesData) &&
                    currenciesData.map((currency: any) => (
                      <TableRow key={currency.code}>
                        <TableCell className="font-semibold">
                          {currency.code}
                        </TableCell>
                        <TableCell>{currency.name}</TableCell>
                        <TableCell>{currency.symbol || "-"}</TableCell>
                        <TableCell className="text-right">
                          1 € ={" "}
                          {currency.exchange_rate_to_eur === 1
                            ? "1.00"
                            : reciprocalRate(
                                currency.exchange_rate_to_eur,
                              )}{" "}
                          {currency.code}
                        </TableCell>
                        <TableCell className="text-center text-sm text-foreground-muted">
                          {currency.rate_source === "ecb"
                            ? "ECB"
                            : currency.rate_source === "base"
                              ? "Base"
                              : "Manual"}
                        </TableCell>
                        <TableCell className="text-center">
                          <Badge
                            variant={currency.is_active ? "success" : "outline"}
                            size="sm"
                          >
                            {currency.is_active ? "Active" : "Inactive"}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-1">
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => handleEditCurrency(currency)}
                            >
                              <Pencil className="w-4 h-4" />
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => setDeleteCurrencyConfirm(currency)}
                              disabled={currency.code === "EUR"}
                              className="text-error hover:text-error hover:bg-error/10"
                            >
                              <Trash2 className="w-4 h-4" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                </TableBody>
              </Table>
            </Card>
          )}

          <div className="mt-4 p-4 rounded-lg bg-primary/10 border border-primary/20">
            <p className="text-sm text-foreground">
              <strong>Note:</strong> Exchange rates represent how many units of
              EUR equal 1 unit of the currency. For example, if 1 € = 7.5 DKK,
              the exchange rate is 0.134 (1/7.5). A currency the ECB does not
              publish keeps the rate you type here.
            </p>
          </div>
        </div>
      </Card>
    </>
  );
}
