import { AccountOptions } from "../AccountOptions";
import { Card, Button, Input, Label, Autocomplete, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../shadcn";
import { Filter, X } from "lucide-react";

/** The filters panel above the list. The page keeps the filters: these are
 * the ones being edited, applied with Apply. */
export default function TransactionFilters(props: any) {
  const {
    fromReports, tradesOf, pendingFilters, setPendingFilters, accountsData,
    categoriesData, ownersData, recipientsData, tagsData, hasActiveFilters,
    hasUnappliedChanges, applyFilters, clearFilters, totalTransactions,
  } = props;
  return (
    <Card className="relative z-10 p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
      {fromReports && (
        <div className="flex items-center gap-2 mb-4 px-3 py-2 rounded-lg bg-primary/10 border border-primary/20">
          <span className="text-xs text-primary font-medium">
            Filtered from Reports
          </span>
          <button
            className="ml-auto text-primary/60 hover:text-primary transition-colors"
            onClick={() => {
              clearFilters();
            }}
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        <div className="space-y-1.5">
          <Label htmlFor="filter-account">Account</Label>
          <Select
            value={pendingFilters.account_id}
            onValueChange={(value) =>
              setPendingFilters({ ...pendingFilters, account_id: value })
            }
          >
            <SelectTrigger id="filter-account">
              <SelectValue placeholder="All Accounts" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="">All Accounts</SelectItem>
              <AccountOptions accounts={accountsData} />
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="filter-owner">Owner</Label>
          <Select
            value={pendingFilters.owner_id}
            onValueChange={(value) =>
              setPendingFilters({ ...pendingFilters, owner_id: value })
            }
          >
            <SelectTrigger id="filter-owner">
              <SelectValue placeholder="All Owners" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="">All Owners</SelectItem>
              {ownersData?.map((owner: any) => (
                <SelectItem key={owner.id} value={owner.id.toString()}>
                  {owner.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="filter-trades">Show</Label>
          <Select
            value={pendingFilters.trades}
            onValueChange={(value) =>
              setPendingFilters({ ...pendingFilters, trades: value })
            }
          >
            <SelectTrigger id="filter-trades">
              <SelectValue placeholder="All transactions" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="">All transactions</SelectItem>
              <SelectItem value="all">Investment trades only</SelectItem>
              {pendingFilters.trades &&
                pendingFilters.trades !== "all" && (
                  <SelectItem value={pendingFilters.trades}>
                    Trades of {tradesOf}
                  </SelectItem>
                )}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="filter-category">Category</Label>
          <Select
            value={pendingFilters.category_id}
            onValueChange={(value) =>
              // A subcategory only makes sense within its parent category
              setPendingFilters({
                ...pendingFilters,
                category_id: value,
                subcategory_id: "",
              })
            }
          >
            <SelectTrigger id="filter-category">
              <SelectValue placeholder="All Categories" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="">All Categories</SelectItem>
              {categoriesData?.map((category: any) => (
                <SelectItem
                  key={category.id}
                  value={category.id.toString()}
                >
                  {category.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="filter-subcategory">Subcategory</Label>
          <Select
            value={pendingFilters.subcategory_id}
            onValueChange={(value) =>
              setPendingFilters({
                ...pendingFilters,
                subcategory_id: value,
              })
            }
            disabled={!pendingFilters.category_id}
          >
            <SelectTrigger id="filter-subcategory">
              <SelectValue placeholder="All Subcategories" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="">All Subcategories</SelectItem>
              {categoriesData
                ?.find(
                  (c: any) =>
                    c.id.toString() === pendingFilters.category_id,
                )
                ?.subtypes?.map((subtype: any) => (
                  <SelectItem
                    key={subtype.id}
                    value={subtype.id.toString()}
                  >
                    {subtype.name}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="filter-recipient">Recipient</Label>
          <Autocomplete
            id="filter-recipient"
            options={recipientsData || []}
            value={pendingFilters.recipient}
            onChange={(value) =>
              setPendingFilters({ ...pendingFilters, recipient: value })
            }
            placeholder="Search recipient..."
            freeSolo
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="filter-start-date">Start Date</Label>
          <Input
            id="filter-start-date"
            type="date"
            value={pendingFilters.start_date}
            onChange={(e) =>
              setPendingFilters({
                ...pendingFilters,
                start_date: e.target.value,
              })
            }
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="filter-end-date">End Date</Label>
          <Input
            id="filter-end-date"
            type="date"
            value={pendingFilters.end_date}
            onChange={(e) =>
              setPendingFilters({
                ...pendingFilters,
                end_date: e.target.value,
              })
            }
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="filter-tag">Tag</Label>
          <Autocomplete
            id="filter-tag"
            options={tagsData || []}
            value={pendingFilters.tags}
            onChange={(value) =>
              setPendingFilters({ ...pendingFilters, tags: value })
            }
            placeholder="Filter by tag..."
            freeSolo
          />
        </div>
      </div>
      <div className="flex justify-between items-center mt-4">
        <p className="text-sm text-foreground-muted">
          Found {totalTransactions} transaction
          {totalTransactions !== 1 ? "s" : ""}
          {hasUnappliedChanges && (
            <span className="text-warning ml-2">
              (filters changed - click Apply)
            </span>
          )}
        </p>
        <div className="flex gap-2">
          <Button
            variant="default"
            size="sm"
            onClick={applyFilters}
            disabled={!hasUnappliedChanges}
          >
            <Filter className="w-4 h-4 mr-2" />
            Apply Filters
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={clearFilters}
            disabled={!hasActiveFilters}
          >
            <X className="w-4 h-4 mr-2" />
            Clear Filters
          </Button>
        </div>
      </div>
    </Card>
  );
}
