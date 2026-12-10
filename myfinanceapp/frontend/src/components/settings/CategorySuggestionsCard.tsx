import { Card, Button } from "../shadcn";
import { formatDate } from "../../lib/utils";
import { useMutation, useQuery } from "@tanstack/react-query";
import { transactionsAPI } from "../../services/api";
import { useToast } from "../../contexts/ToastContext";

/** The local model that suggests a category for a new line. */
export default function CategorySuggestionsCard() {
  const toast = useToast();
  const { data: s, refetch } = useQuery({
    queryKey: ["categorizer-status"],
    queryFn: async () => (await transactionsAPI.getCategorizerStatus()).data,
  });
  const trainCategorizerMutation = useMutation({
    mutationFn: () => transactionsAPI.trainCategorizer(),
    onSuccess: (data: any) => {
      toast.success(`Model trained successfully with ${data.data.training_samples} transactions!`);
      refetch();
    },
    onError: (error: any) => toast.error(error.response?.data?.detail || "Failed to train model"),
  });
  if (!s) return null;
  const stale = s.is_trained && (s.new_since_training ?? 0) > 50;
  return (
    <Card className="p-5 rounded-xl border border-border bg-card/70">
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-foreground mb-1">Category suggestions</h2>
          <p className="text-sm text-foreground-muted">
            {s.is_trained
              ? `Learned from your lines${s.last_trained ? ` on ${formatDate(s.last_trained)}` : ""}. ${s.categorized_transactions} of ${s.total_transactions} lines have a category.`
              : s.ready_to_train
                ? `Not trained yet. ${s.categorized_transactions} of ${s.total_transactions} lines have a category, enough to learn from.`
                : `Needs at least 10 lines with a category to learn from (${s.categorized_transactions} so far).`}
          </p>
          {stale && (
            <p className="text-sm text-warning mt-1">
              {s.new_since_training} lines were categorised since then. Train again to keep suggestions accurate.
            </p>
          )}
        </div>
        <Button
          variant={stale || !s.is_trained ? "default" : "outline"}
          className="flex-shrink-0"
          onClick={() => trainCategorizerMutation.mutate()}
          disabled={!s.ready_to_train || trainCategorizerMutation.isPending}
        >
          {trainCategorizerMutation.isPending ? "Training…" : s.is_trained ? "Train again" : "Train"}
        </Button>
      </div>
    </Card>
  );
}
