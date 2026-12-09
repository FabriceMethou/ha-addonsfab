import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { Bell, CheckCircle, Minus, Pencil, Plus, RefreshCw, Repeat, ShoppingCart, Trash2, TrendingUp, Archive, ArrowRightLeft } from "lucide-react";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger, Button, Card, Progress, Spinner } from "../shadcn";
import { envelopesAPI } from "../../services/api";
import { formatCurrency } from "../../lib/utils";
import { type Goal, type Entry, KIND_WORDS } from "./shared";

/** "On track" in one sentence, coloured by her rule. */
export function PlanLine({ goal }: { goal: Goal }) {
  const p = goal.plan;
  const money = (v: number) => formatCurrency(v, goal.currency);
  if (goal.kind === "invest") {
    if (p.status === "no_plan")
      return (
        <p className="text-sm text-error">
          Its account was deleted: choose another one with the pencil.
        </p>
      );
    if (p.status === "done")
      return (
        <p className="text-sm text-success flex items-center gap-1">
          <CheckCircle className="h-4 w-4" /> This month's{" "}
          {money(p.monthly || 0)} is invested.
        </p>
      );
    return (
      <p className="text-sm text-foreground">
        <span className="font-semibold">{money(p.this_month_left)}</span> still
        to invest this month
        <span className="text-foreground-muted">
          {" "}
          (plan: {money(p.monthly || 0)} a month
          {p.this_month > 0 ? `, ${money(p.this_month)} in so far` : ""})
        </span>
      </p>
    );
  }
  if (p.status === "reached")
    return (
      <p className="text-sm text-success font-semibold flex items-center gap-1">
        <CheckCircle className="h-4 w-4" /> Goal reached!
      </p>
    );
  if (p.status === "late")
    return (
      <p className="text-sm text-error">
        The date has passed: {money(p.left)} still missing. Change the date to
        make a new plan.
      </p>
    );
  if (p.status === "no_plan")
    return (
      <p className="text-sm text-foreground-muted">
        Add a date or a monthly amount to see what to put aside each month.
      </p>
    );
  if (p.status === "done")
    return (
      <p className="text-sm text-success flex items-center gap-1">
        <CheckCircle className="h-4 w-4" /> This month's {money(p.monthly || 0)}{" "}
        is put aside.
      </p>
    );
  return (
    <p className="text-sm text-foreground">
      <span className="font-semibold">{money(p.this_month_left)}</span> still to
      put aside this month
      <span className="text-foreground-muted">
        {" "}
        (plan: {money(p.monthly || 0)} a month)
      </span>
    </p>
  );
}

export function GoalCard({
  goal,
  owner,
  account,
  onEdit,
  onIn,
  onOut,
  onEditEntry,
  onDeleteEntry,
  onClose,
  onReopen,
  onDelete,
  onMove,
  onAddPurchase,
}: {
  goal: Goal;
  owner?: string;
  account?: string;
  onEdit: () => void;
  onIn: () => void;
  onOut: () => void;
  onEditEntry: (e: Entry) => void;
  onDeleteEntry: (e: Entry) => void;
  onClose: () => void;
  onReopen: () => void;
  onDelete: () => void;
  onMove: () => void;
  onAddPurchase: () => void;
}) {
  const closed = !goal.is_active;
  const invest = goal.kind === "invest";
  const p = goal.plan;
  const money = (v: number) => formatCurrency(v, goal.currency);
  return (
    <Card className={`p-6 ${closed ? "opacity-70" : ""}`}>
      <div className="flex justify-between items-start gap-3 mb-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            {goal.color && (
              <span
                aria-hidden
                className="w-3 h-3 rounded-full shrink-0"
                style={{ backgroundColor: goal.color }}
              />
            )}
            <h3 className="text-lg font-semibold text-foreground truncate">
              {goal.name}
            </h3>
          </div>
          <p className="text-xs text-foreground-muted mt-1">
            {invest && (
              <>
                <TrendingUp className="inline h-3 w-3 mr-1" />
                Monthly investment{account ? ` in ${account}` : ""} ·{" "}
              </>
            )}
            {owner ? `${owner}'s goal` : "For both of you"}
            {goal.deadline &&
              ` · by ${format(parseISO(goal.deadline), "d MMMM yyyy")}`}
            {closed && " · closed"}
          </p>
          {goal.description && (
            <p className="text-sm text-foreground-muted mt-1">
              {goal.description}
            </p>
          )}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {closed ? (
            <>
              <Button
                variant="ghost"
                size="icon"
                onClick={onReopen}
                aria-label="Open the goal again"
                title="Open again"
              >
                <RefreshCw className="h-4 w-4" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                onClick={onDelete}
                aria-label="Delete the goal for good"
                title="Delete for good"
                className="text-foreground-muted hover:text-error"
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </>
          ) : (
            <>
              <Button
                variant="ghost"
                size="icon"
                onClick={onEdit}
                aria-label="Edit the goal"
                title="Edit"
              >
                <Pencil className="h-4 w-4" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                onClick={onClose}
                aria-label="Close the goal"
                title="Close the goal"
              >
                <Archive className="h-4 w-4" />
              </Button>
            </>
          )}
        </div>
      </div>

      {invest ? (
        <div className="mb-3">
          <span className="text-xl font-semibold tabular-nums text-foreground">
            {money(p.value || 0)}
          </span>
          <span className="text-sm text-foreground-muted"> worth today</span>
          {(p.invested_total || 0) > 0 && goal.created_at && (
            <p className="text-xs text-foreground-muted tabular-nums">
              {money(p.invested_total || 0)} invested since{" "}
              {format(parseISO(goal.created_at.slice(0, 10)), "d MMMM yyyy")}
            </p>
          )}
        </div>
      ) : goal.target_amount > 0 ? (
        <>
          <div className="flex justify-between items-baseline mb-1">
            <span
              className={`text-xl font-semibold tabular-nums ${goal.current_amount > 0 ? "text-success" : "text-foreground-muted"}`}
            >
              {money(goal.current_amount)}
            </span>
            <span className="text-sm text-foreground-muted tabular-nums">
              of {money(goal.target_amount)}
              {p.percent != null && ` · ${p.percent}%`}
            </span>
          </div>
          <Progress
            value={Math.min(p.percent || 0, 100)}
            variant={p.status === "reached" ? "success" : "default"}
            className="h-2.5 mb-3"
          />
        </>
      ) : (
        <div className="flex justify-between items-baseline mb-3">
          <span
            className={`text-xl font-semibold tabular-nums ${goal.current_amount > 0 ? "text-success" : "text-foreground-muted"}`}
          >
            {money(goal.current_amount)}
          </span>
          <span className="text-sm text-foreground-muted">
            saved · keeps going, no amount to reach
          </span>
        </div>
      )}

      {!closed && <PlanLine goal={goal} />}
      {goal.by_account.length > 0 && (
        <div className="mt-3 space-y-1.5" aria-label="Where its money is kept">
          <p className="text-xs text-foreground-muted">Kept on</p>
          {goal.by_account.map((part) => (
            <div
              key={part.account_id ?? "none"}
              className="flex items-center gap-3 text-sm"
            >
              <span className="w-48 truncate text-foreground">
                {part.account_name || "Not on a specific account"}
              </span>
              {goal.by_account.length > 1 ? (
              <span className="flex-1 h-1.5 rounded-full bg-surface-hover overflow-hidden">
                <span
                  className="block h-full rounded-full bg-primary"
                  style={{
                    width: `${goal.current_amount > 0 ? Math.max(2, Math.min(100, (part.amount / goal.current_amount) * 100)) : 0}%`,
                  }}
                />
              </span>
              ) : (
                <span className="flex-1" />
              )}
              <span className="tabular-nums text-foreground w-28 text-right">
                {money(part.amount)}
              </span>
            </div>
          ))}
        </div>
      )}
      {!closed &&
      (goal.auto_put_aside || goal.reminder) &&
      p.status !== "reached" ? (
        <p className="text-xs text-foreground-muted mt-1 flex items-center gap-1">
          {goal.auto_put_aside ? (
            <>
              <Repeat className="h-3 w-3" /> Put aside automatically on the{" "}
              {goal.day}
              {ordinal(goal.day)}
              {account ? `, on ${account}` : ""}
            </>
          ) : (
            <>
              <Bell className="h-3 w-3" /> Reminder on the {goal.day}
              {ordinal(goal.day)} if it is not done
            </>
          )}
        </p>
      ) : null}

      {!closed && invest && (
        <div className="flex flex-wrap gap-2 mt-4">
          <Button onClick={onAddPurchase} disabled={!goal.account_id}>
            <ShoppingCart className="h-4 w-4 mr-1" />
            Add a purchase
          </Button>
        </div>
      )}
      {!closed && !invest && (
        <div className="flex flex-wrap gap-2 mt-4">
          {p.status === "reached" ? (
            <Button onClick={onClose}>
              <Archive className="h-4 w-4 mr-1" />
              Close the goal
            </Button>
          ) : (
            <Button onClick={onIn}>
              <Plus className="h-4 w-4 mr-1" />
              Put money aside
            </Button>
          )}
          <Button
            variant="outline"
           
            onClick={onOut}
            disabled={goal.current_amount <= 0}
          >
            <Minus className="h-4 w-4 mr-1" />
            Take money out
          </Button>
          <Button
            variant="outline"
           
            onClick={onMove}
            disabled={goal.by_account.length === 0}
            title="Keep some of it on another account"
          >
            <ArrowRightLeft className="h-4 w-4 mr-1" />
            Move
          </Button>
        </div>
      )}

      {!invest && (
        <Accordion className="mt-4">
          <AccordionItem className="border-0 bg-transparent">
            <AccordionTrigger className="px-0 py-2 hover:bg-transparent">
              <span className="text-sm text-foreground-muted">
                What went in and out
              </span>
            </AccordionTrigger>
            <AccordionContent className="px-0">
              <GoalEntries
                goal={goal}
                onEdit={onEditEntry}
                onDelete={onDeleteEntry}
              />
            </AccordionContent>
          </AccordionItem>
        </Accordion>
      )}
    </Card>
  );
}

export function ordinal(day: number) {
  if (day % 10 === 1 && day !== 11) return "st";
  if (day % 10 === 2 && day !== 12) return "nd";
  if (day % 10 === 3 && day !== 13) return "rd";
  return "th";
}

export function GoalEntries({
  goal,
  onEdit,
  onDelete,
}: {
  goal: Goal;
  onEdit: (e: Entry) => void;
  onDelete: (e: Entry) => void;
}) {
  const { data, isLoading, error } = useQuery({
    queryKey: ["envelope-transactions", goal.id],
    queryFn: async () =>
      (await envelopesAPI.getTransactions(goal.id)).data
        .transactions as Entry[],
  });
  if (isLoading)
    return (
      <div className="flex justify-center p-4">
        <Spinner size="sm" />
      </div>
    );
  if (error)
    return <p className="text-sm text-error">Could not load the entries.</p>;
  if (!data || data.length === 0)
    return (
      <p className="text-sm text-foreground-muted py-3">
        Nothing yet: use "Put money aside".
      </p>
    );
  return (
    <div className="divide-y divide-border">
      {data.map((e) => (
        <div key={e.id} className="flex items-center gap-3 py-2">
          <span className="text-xs text-foreground-muted tabular-nums w-20 shrink-0">
            {format(parseISO(e.date), "d MMM yyyy")}
          </span>
          <span className="flex-1 min-w-0">
            <span className="block text-sm text-foreground truncate">
              {e.description ||
                KIND_WORDS[e.kind] ||
                (e.amount < 0 ? "Taken out" : "Put aside")}
            </span>
            <span className="block text-xs text-foreground-muted truncate">
              {[
                KIND_WORDS[e.kind] && e.description !== KIND_WORDS[e.kind]
                  ? KIND_WORDS[e.kind]
                  : null,
                e.account_name,
                e.linked_transaction?.description
                  ? `for "${e.linked_transaction.description}"`
                  : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </span>
          <span
            className={`text-sm tabular-nums font-semibold ${e.amount >= 0 ? "text-success" : "text-error"}`}
          >
            {e.amount > 0 ? "+" : ""}
            {formatCurrency(e.amount, goal.currency)}
          </span>
          {e.kind === "spent" ? (
            <Link
              to="/transactions"
              className="text-xs text-primary underline shrink-0"
            >
              Edit the expense
            </Link>
          ) : (
            <span className="flex shrink-0">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => onEdit(e)}
                aria-label="Correct this entry"
                title="Correct"
              >
                <Pencil className="h-3.5 w-3.5" />
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => onDelete(e)}
                aria-label="Delete this entry"
                title="Delete"
                className="text-foreground-muted hover:text-error"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </span>
          )}
        </div>
      ))}
    </div>
  );
}
