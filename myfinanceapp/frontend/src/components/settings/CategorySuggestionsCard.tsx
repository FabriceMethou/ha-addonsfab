import { Card, Button } from "../shadcn";
import { Brain, CheckCircle, AlertTriangle } from "lucide-react";

/** Moved out of the page unchanged; every prop is the page's own. */
export default function CategorySuggestionsCard(props: any) {
  const { categorizerStatus, trainCategorizerMutation } = props;
  return (
    <>
      {/* ML Model Training */}
      <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
        <div className="flex items-center gap-2 mb-4">
          <Brain className="w-5 h-5 text-primary" />
          <h2 className="text-lg font-semibold text-foreground">
            Auto-Categorization ML Model
          </h2>
        </div>
        <div className="border-t border-border pt-4">
          {categorizerStatus && (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-4">
                <div>
                  <p className="text-sm text-foreground-muted">Model Status:</p>
                  <div className="flex items-center gap-1">
                    {categorizerStatus.is_trained ? (
                      <>
                        <CheckCircle className="w-4 h-4 text-success" />
                        <span className="font-semibold text-success">
                          Trained
                        </span>
                      </>
                    ) : (
                      <>
                        <AlertTriangle className="w-4 h-4 text-warning" />
                        <span className="font-semibold text-warning">
                          Not Trained
                        </span>
                      </>
                    )}
                  </div>
                </div>

                {categorizerStatus.last_trained && (
                  <div>
                    <p className="text-sm text-foreground-muted">
                      Last Trained:
                    </p>
                    <p className="font-semibold text-foreground">
                      {new Date(
                        categorizerStatus.last_trained,
                      ).toLocaleString()}
                    </p>
                  </div>
                )}

                <div>
                  <p className="text-sm text-foreground-muted">
                    Total Transactions:
                  </p>
                  <p className="font-semibold text-foreground">
                    {categorizerStatus.total_transactions}
                  </p>
                </div>

                <div>
                  <p className="text-sm text-foreground-muted">Categorized:</p>
                  <p className="font-semibold text-foreground">
                    {categorizerStatus.categorized_transactions}
                  </p>
                </div>
              </div>

              {/* Staleness warning */}
              {categorizerStatus.is_trained &&
                (categorizerStatus.new_since_training ?? 0) > 50 && (
                  <div className="p-4 rounded-lg mb-4 bg-warning/10 border border-warning/30 flex items-start gap-2">
                    <span className="text-warning mt-0.5">⚠</span>
                    <p className="text-sm text-foreground">
                      <span className="font-semibold text-warning">
                        Model may be stale.
                      </span>{" "}
                      {categorizerStatus.new_since_training} new categorized
                      transactions have been added since the last training.
                      Retrain to improve suggestion accuracy.
                    </p>
                  </div>
                )}

              <div
                className={`p-4 rounded-lg mb-4 ${
                  categorizerStatus.ready_to_train
                    ? "bg-primary/10 border border-primary/20"
                    : "bg-warning/10 border border-warning/20"
                }`}
              >
                <p className="text-sm text-foreground">
                  {categorizerStatus.ready_to_train
                    ? "You have enough categorized transactions to train the model. Training will use your existing transaction categorizations to learn and suggest categories for new transactions."
                    : `You need at least 10 categorized transactions to train the model (currently ${categorizerStatus.categorized_transactions}). Add more transactions with categories first.`}
                </p>
              </div>

              <Button
                onClick={() => trainCategorizerMutation.mutate()}
                disabled={
                  !categorizerStatus.ready_to_train ||
                  trainCategorizerMutation.isPending
                }
                className="w-full"
              >
                <Brain className="w-4 h-4 mr-2" />
                {trainCategorizerMutation.isPending
                  ? "Training Model..."
                  : categorizerStatus.is_trained
                    ? "Retrain Model"
                    : "Train Model"}
              </Button>
            </>
          )}
        </div>
      </Card>
    </>
  );
}
