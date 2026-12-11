// Add or edit a security.
import { Button, Input, Label, Spinner, Dialog, DialogContent, DialogHeader, DialogFooter, DialogTitle, DialogDescription, Textarea, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../shadcn";
import type { InvestmentsState } from "./useInvestments";

export default function SecurityDialog({ inv }: { inv: InvestmentsState }) {
  const {
    securityDialog,
    setSecurityDialog,
    editingSecurity,
    securityForm,
    setSecurityForm,
    lookingUpISIN,
    handleSecurityISINLookup,
    createSecurityMutation,
    updateSecurityMutation,
    handleSubmitSecurity,
    securitiesData,
  } = inv;
  // The same ISIN already in the list: no second security for it.
  const isin = (securityForm.isin || "").replace(/\s+/g, "").toUpperCase();
  const sameIsin =
    isin.length >= 12
      ? (securitiesData || []).find(
          (security: any) =>
            (security.isin || "").replace(/\s+/g, "").toUpperCase() === isin &&
            security.id !== editingSecurity?.id,
        )
      : undefined;

  return (
    <>
      {/* Add/Edit Security Dialog */}
      <Dialog open={securityDialog} onOpenChange={setSecurityDialog}>
        <DialogContent size="lg">
          <DialogHeader>
            <DialogTitle>
              {editingSecurity ? "Edit security" : "Add a security"}
            </DialogTitle>
            <DialogDescription>
              {editingSecurity
                ? "Update security details in your master list."
                : "Add a new security to your master list for easy holding creation."}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="securitySymbol">Symbol</Label>
                <Input
                  id="securitySymbol"
                  value={securityForm.symbol}
                  onChange={(e) =>
                    setSecurityForm({
                      ...securityForm,
                      symbol: e.target.value.toUpperCase(),
                    })
                  }
                  placeholder="AAPL, VWRL"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="securityName">Name</Label>
                <Input
                  id="securityName"
                  value={securityForm.name}
                  onChange={(e) =>
                    setSecurityForm({ ...securityForm, name: e.target.value })
                  }
                  placeholder="Apple"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="security-type">Type</Label>
                <Select
                  value={securityForm.investment_type}
                  onValueChange={(value) =>
                    setSecurityForm({ ...securityForm, investment_type: value })
                  }
                >
                  <SelectTrigger id="security-type">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="stock">Stock</SelectItem>
                    <SelectItem value="etf">ETF</SelectItem>
                    <SelectItem value="mutual_fund">Mutual fund</SelectItem>
                    <SelectItem value="bond">Fonds euros (savings, no units)</SelectItem>
                    <SelectItem value="crypto">Crypto</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="securityISIN">
                  ISIN (Optional)
                  <span className="text-xs text-foreground-muted ml-1">
                    12-character code (e.g., US0378331005)
                  </span>
                </Label>
                <div className="flex gap-2">
                  <Input
                    id="securityISIN"
                    value={securityForm.isin}
                    onChange={(e) =>
                      setSecurityForm({
                        ...securityForm,
                        isin: e.target.value.toUpperCase(),
                      })
                    }
                    placeholder="US0378331005"
                  />
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleSecurityISINLookup}
                    disabled={lookingUpISIN}
                  >
                    {lookingUpISIN ? <Spinner size="sm" /> : "Lookup"}
                  </Button>
                </div>
                {sameIsin && (
                  <p className="text-xs text-warning">
                    Already in your list: {sameIsin.name} ({sameIsin.symbol}). Choose it when you add the holding instead of adding it again.
                  </p>
                )}
                <p className="text-xs text-foreground-muted mt-1">
                  ISIN lookup works best for stocks, ETFs, and some mutual
                  funds. For a fonds euros or crypto, enter details manually.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="securityExchange">Exchange (Optional)</Label>
                <Input
                  id="securityExchange"
                  value={securityForm.exchange}
                  onChange={(e) =>
                    setSecurityForm({
                      ...securityForm,
                      exchange: e.target.value,
                    })
                  }
                  placeholder="NASDAQ, XETRA"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="security-currency">Currency</Label>
                <Select
                  value={securityForm.currency}
                  onValueChange={(value) =>
                    setSecurityForm({ ...securityForm, currency: value })
                  }
                >
                  <SelectTrigger id="security-currency">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="EUR">EUR</SelectItem>
                    <SelectItem value="USD">USD</SelectItem>
                    <SelectItem value="GBP">GBP</SelectItem>
                    <SelectItem value="CHF">CHF</SelectItem>
                    <SelectItem value="JPY">JPY</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="securitySector">Sector (optional)</Label>
                <Input
                  id="securitySector"
                  list="security-sectors"
                  value={securityForm.sector}
                  onChange={(e) =>
                    setSecurityForm({ ...securityForm, sector: e.target.value })
                  }
                  placeholder="Technology, health, diversified"
                />
                <datalist id="security-sectors">
                  {["Diversified", "Technology", "Health", "Finance", "Energy", "Industry",
                    "Consumer", "Real estate", "Government bonds", "Gold"].map((v) => <option key={v} value={v} />)}
                </datalist>
                <p className="text-xs text-foreground-muted">
                  Used in Reports › Investments. For a fund covering everything: Diversified.
                </p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="securityCountry">Region or country (optional)</Label>
                <Input
                  id="securityCountry"
                  list="security-regions"
                  value={securityForm.country}
                  onChange={(e) =>
                    setSecurityForm({
                      ...securityForm,
                      country: e.target.value,
                    })
                  }
                  placeholder="World, Europe, France"
                />
                <datalist id="security-regions">
                  {["World", "Europe", "United States", "Emerging markets", "Asia", "France",
                    "Germany", "Sweden", "Denmark"].map((v) => <option key={v} value={v} />)}
                </datalist>
                <p className="text-xs text-foreground-muted">
                  Where it invests. For a fund, its main region, not where the fund is registered.
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="securityNotes">Notes (Optional)</Label>
              <Textarea
                id="securityNotes"
                value={securityForm.notes}
                onChange={(e) =>
                  setSecurityForm({ ...securityForm, notes: e.target.value })
                }
                rows={2}
              />
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setSecurityDialog(false)}>
              Cancel
            </Button>
            <Button
              onClick={handleSubmitSecurity}
              disabled={
                createSecurityMutation.isPending ||
                updateSecurityMutation.isPending
              }
            >
              {editingSecurity ? "Update" : "Add"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
