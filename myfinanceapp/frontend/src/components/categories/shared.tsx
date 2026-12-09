// Categories: helpers the page and its parts share.
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Button, Card, Label, Badge, Spinner, Dialog, DialogContent, DialogHeader, DialogFooter, DialogTitle, DialogDescription, Select, SelectContent, SelectGroup, SelectLabel, SelectItem, SelectTrigger, SelectValue } from "../shadcn";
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

// KPI Card Component
export interface KPICardProps {
  title: string;
  value: string;
  icon: React.ReactNode;
  iconColor: string;
  loading?: boolean;
}

export function KPICard({ title, value, icon, iconColor, loading }: KPICardProps) {
  return (
    <Card className="relative overflow-hidden p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
      {/* Background gradient effect */}
      <div className={`absolute top-0 right-0 w-32 h-32 ${iconColor} opacity-5 blur-3xl rounded-full`} />

      <div className="relative">
        <div className="flex items-start justify-between mb-4">
          <div className={`p-3 rounded-lg ${iconColor} bg-opacity-10`}>
            {icon}
          </div>
        </div>

        <div>
          <p className="text-sm text-foreground-muted mb-1">{title}</p>
          {loading ? (
            <div className="h-8 flex items-center">
              <Spinner className="w-5 h-5" />
            </div>
          ) : (
            <p className="text-2xl font-bold text-foreground">{value}</p>
          )}
        </div>
      </div>
    </Card>
  );
}

/** Categories only the app files rows under: nothing is moved into them. */
export const APP_ONLY_CATEGORIES = ['Investments', 'Debt Interest', 'Debt Principal'];

export function ManagedBadge() {
  return (
    <Badge
      variant="default"
      size="sm"
      title="The app files lines here itself (trades, loan payments, transfers). It cannot be renamed or deleted."
    >
      Managed by the app
    </Badge>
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
