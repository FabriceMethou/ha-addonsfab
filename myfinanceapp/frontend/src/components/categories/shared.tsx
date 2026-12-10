// Categories: helpers the page and its parts share.
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Label, Dialog, DialogContent, DialogHeader, DialogFooter, DialogTitle, DialogDescription, Select, SelectContent, SelectGroup, SelectLabel, SelectItem, SelectTrigger, SelectValue } from "../shadcn";
import { categoriesAPI } from "../../services/api";
import { useToast } from "../../contexts/ToastContext";

export interface CategoryFormData {
  name: string;
  category: string;
  icon: string;
  color: string;
}

export interface SubtypeFormData {
  name: string;
  type_id: number;
}

/** Categories only the app files rows under: nothing is moved into them. */
/** The categories with their subcategories. */
export function useCategoryHierarchy() {
  return useQuery({
    queryKey: ['categories-hierarchy'],
    queryFn: async () => (await categoriesAPI.getHierarchy()).data.categories,
    staleTime: 30 * 60 * 1000,
  });
}

export const errorText = (error: any) =>
  error.response?.data?.detail || error.message || 'Unknown error';

export const APP_ONLY_CATEGORIES = ['Investments', 'Debt Interest', 'Debt Principal'];

export function ManagedBadge() {
  return (
    <span
      className="text-xs text-foreground-muted"
      title="The app files lines here itself (trades, loan payments, transfers). It cannot be renamed or deleted."
    >
      Managed by the app
    </span>
  );
}

/** Move the lines entered by hand under a subcategory to another one. Lines
 * written by a trade or loan payment stay; a refund follows its expense. */
export function MoveLinesDialog({
  from,
  categories,
  onClose,
}: {
  from: { category: any; subtype: any } | null;
  categories: any[];
  onClose: () => void;
}) {
  const [target, setTarget] = useState('');
  const queryClient = useQueryClient();
  const toast = useToast();
  const mutation = useMutation({
    mutationFn: () => categoriesAPI.moveRows(from!.subtype.id, Number(target)),
    onSuccess: (response) => {
      queryClient.invalidateQueries();
      toast.success(response.data.message);
      setTarget('');
      onClose();
    },
    onError: (error: any) =>
      toast.error(`Could not move them: ${error.response?.data?.detail || error.message}`),
  });
  const manual = from?.subtype.manual_count || 0;

  return (
    <Dialog open={!!from} onOpenChange={(open) => !open && onClose()}>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>Move its lines</DialogTitle>
          <DialogDescription>
            {from &&
              `${manual} line${manual !== 1 ? 's' : ''} entered by hand under ${from.category.name} › ${from.subtype.name}.`}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2 py-4">
          <Label htmlFor="move-target">Move them to</Label>
          <Select value={target} onValueChange={setTarget}>
            <SelectTrigger id="move-target">
              <SelectValue placeholder="Choose a subcategory" />
            </SelectTrigger>
            <SelectContent>
              {categories
                .filter((c: any) => !APP_ONLY_CATEGORIES.includes(c.name))
                .map((c: any) => (
                  <SelectGroup key={c.id}>
                    <SelectLabel>{c.name}</SelectLabel>
                    {c.subtypes
                      ?.filter((s: any) => !s.app_owned && s.id !== from?.subtype.id)
                      .map((s: any) => (
                        <SelectItem key={s.id} value={String(s.id)}>
                          {s.name}
                        </SelectItem>
                      ))}
                  </SelectGroup>
                ))}
            </SelectContent>
          </Select>
          {from?.subtype.app_owned && (
            <p className="text-xs text-foreground-muted">
              The lines written by trades or loan payments stay where they are.
            </p>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={() => mutation.mutate()}
            disabled={!target}
            loading={mutation.isPending}
          >
            Move {manual} line{manual !== 1 ? 's' : ''}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
