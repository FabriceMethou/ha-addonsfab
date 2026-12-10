import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { transactionsAPI } from "../../services/api";
import { useToast } from "../../contexts/ToastContext";
import { Button, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../shadcn";
import { OCCASIONS } from "../../lib/occasions";

/** Lines whose category can change: a trade's or loan payment's keeps the
 * app's, and a refund takes its expense's. */
export const canRecategorize = (t: any) =>
  !t.refund_of && t.origin !== "trade" && t.origin !== "loan_payment";

/** Categories only the app files lines under. */
const APP_ONLY_CATEGORIES = ["Investments", "Debt Interest", "Debt Principal"];

/** Above the list: tick all the lines of the page, and give the ticked lines
 * another category and subcategory, or mark what they were for, in one go. */
export default function SelectionBar({
  selected,
  selectable,
  categories,
  onSelect,
}: {
  selected: Set<number>;
  selectable: any[];
  categories: any[];
  onSelect: (ids: Set<number>) => void;
}) {
  const [categoryId, setCategoryId] = useState("");
  const [subtypeId, setSubtypeId] = useState("");
  const queryClient = useQueryClient();
  const toast = useToast();
  const mutation = useMutation({
    mutationFn: () =>
      transactionsAPI.recategorize([...selected], Number(subtypeId)),
    onSuccess: (response) => {
      queryClient.invalidateQueries();
      toast.success(response.data.message);
      onSelect(new Set());
      setCategoryId("");
      setSubtypeId("");
    },
    onError: (error: any) =>
      toast.error(`Could not change them: ${error.response?.data?.detail || error.message}`),
  });
  const markOccasion = useMutation({
    mutationFn: (occasion: string) =>
      transactionsAPI.setOccasion([...selected], occasion === "usual" ? null : occasion),
    onSuccess: (response) => {
      queryClient.invalidateQueries();
      toast.success(response.data.message);
      onSelect(new Set());
    },
    onError: (error: any) =>
      toast.error(`Could not mark them: ${error.response?.data?.detail || error.message}`),
  });
  const allTicked =
    selectable.length > 0 && selectable.every((t) => selected.has(t.id));
  const category = categories.find((c: any) => String(c.id) === categoryId);

  return (
    <div className="flex flex-wrap items-center gap-3 px-1">
      <label className="flex items-center gap-2 text-sm text-foreground-muted">
        <input
          type="checkbox"
          className="h-4 w-4 accent-primary"
          checked={allTicked}
          disabled={selectable.length === 0}
          onChange={(e) =>
            onSelect(
              new Set(e.target.checked ? selectable.map((t) => t.id) : []),
            )
          }
        />
        Select all on this page
      </label>
      {selected.size > 0 && (
        <>
          <span className="text-sm font-medium text-foreground">
            {selected.size} selected — change their category to
          </span>
          <Select
            value={categoryId}
            onValueChange={(value) => {
              setCategoryId(value);
              setSubtypeId("");
            }}
          >
            <SelectTrigger className="w-44" aria-label="New category">
              <SelectValue placeholder="Category" />
            </SelectTrigger>
            <SelectContent>
              {categories
                .filter((c: any) => !APP_ONLY_CATEGORIES.includes(c.name))
                .map((c: any) => (
                  <SelectItem key={c.id} value={String(c.id)}>
                    {c.name}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
          <Select
            value={subtypeId}
            onValueChange={setSubtypeId}
            disabled={!category}
          >
            <SelectTrigger className="w-44" aria-label="New subcategory">
              <SelectValue placeholder="Subcategory" />
            </SelectTrigger>
            <SelectContent>
              {category?.subtypes
                ?.filter((sub: any) => !sub.app_owned)
                .map((sub: any) => (
                  <SelectItem key={sub.id} value={String(sub.id)}>
                    {sub.name}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
          <Button
            size="sm"
            onClick={() => mutation.mutate()}
            disabled={!subtypeId}
            loading={mutation.isPending}
          >
            Apply
          </Button>
          <span className="text-sm text-foreground-muted">or mark them as</span>
          <Select value="" onValueChange={(value) => value && markOccasion.mutate(value)}>
            <SelectTrigger className="w-48" aria-label="Mark what they were for">
              <SelectValue placeholder="What they were for" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="usual">Our usual spending</SelectItem>
              {OCCASIONS.map((o) => (
                <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button size="sm" variant="outline" onClick={() => onSelect(new Set())}>
            Clear
          </Button>
        </>
      )}
    </div>
  );
}
