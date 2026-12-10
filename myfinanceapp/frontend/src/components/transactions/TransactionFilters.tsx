import { AccountOptions } from "../AccountOptions";
import { Card, Button, Input, Label, Autocomplete, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../shadcn";
import { X } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { transactionsAPI } from "../../services/api";
import { useAccounts, useOwners } from "../../hooks/useLists";
import type { TransactionFilters as Filters } from "./useTransactionFilters";
import { OCCASIONS } from "../../lib/occasions";

interface Props {
  fromReports: boolean;
  tradesOf: string;
  pendingFilters: Filters;
  setPendingFilters: (filters: Filters) => void;
  categoriesData: any[] | undefined;
  hasActiveFilters: boolean;
  hasUnappliedChanges: boolean;
  applyFilters: () => void;
  clearFilters: () => void;
}

/** The filters panel above the list. The page keeps the filters: these are
 * the ones being edited, applied with Apply. */
export default function TransactionFilters({
  fromReports, tradesOf, pendingFilters, setPendingFilters, categoriesData,
  hasActiveFilters, hasUnappliedChanges, applyFilters, clearFilters,
}: Props) {
  const { data: accountsData } = useAccounts();
  const { data: ownersData } = useOwners();
  const { data: tagsData } = useQuery({
    queryKey: ["tags"],
    queryFn: async () => (await transactionsAPI.getAllTags()).data.tags,
    staleTime: 30 * 60 * 1000,
  });
  const { data: recipientsData } = useQuery({
    queryKey: ["recipients"],
    queryFn: async () => (await transactionsAPI.getAllRecipients()).data.recipients,
    staleTime: 30 * 60 * 1000,
  });
  return (
    <Card className="relative z-10 p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
      {fromReports && (
        <div className="flex items-center gap-2 mb-4 pl-3 rounded-lg bg-surface-hover">
          <span className="text-sm text-foreground-muted">
            Filtered from Reports
          </span>
          <button
            type="button"
            aria-label="Clear the filters from Reports"
            className="ml-auto w-10 h-10 flex items-center justify-center text-foreground-muted hover:text-foreground transition-colors"
            onClick={() => {
              clearFilters();
            }}
          >
            <X className="w-4 h-4" />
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
              <SelectValue placeholder="All accounts" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="">All accounts</SelectItem>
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
              <SelectValue placeholder="All owners" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="">All owners</SelectItem>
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
              <SelectValue placeholder="All categories" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="">All categories</SelectItem>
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
              <SelectValue placeholder="All subcategories" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="">All subcategories</SelectItem>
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
            placeholder="Any recipient"
            freeSolo
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="filter-start-date">From</Label>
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
          <Label htmlFor="filter-end-date">To</Label>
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
            placeholder="Any tag"
            freeSolo
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="filter-occasion">What it was for</Label>
          <Select
            value={pendingFilters.occasion}
            onValueChange={(value) =>
              setPendingFilters({ ...pendingFilters, occasion: value })
            }
          >
            <SelectTrigger id="filter-occasion">
              <SelectValue placeholder="Everything" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="">Everything</SelectItem>
              <SelectItem value="usual">Our usual spending</SelectItem>
              <SelectItem value="exceptional">Exceptional (all kinds)</SelectItem>
              {OCCASIONS.map((o) => (
                <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      <div className="flex flex-wrap justify-between items-center gap-3 mt-4">
        <p className="text-sm text-foreground-muted">
          {hasUnappliedChanges && "Filters changed: press Apply to see the lines"}
        </p>
        <div className="flex gap-2">
          <Button
            variant="outline"
            onClick={clearFilters}
            disabled={!hasActiveFilters}
          >
            Clear
          </Button>
          <Button
            onClick={applyFilters}
            disabled={!hasUnappliedChanges}
          >
            Apply
          </Button>
        </div>
      </div>
    </Card>
  );
}
