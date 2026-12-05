// Phone payments (2.44.0, reworked in 2.44.1): what the payment apps'
// notifications propose, reviewed before anything is added. Each proposal is
// shown complete, prefilled from what the app knows (phone_payments.py):
// Accept adds it as shown; Modify opens the same add window as the
// Transactions page, prefilled, to correct any part (owner, category…);
// what was chosen there is remembered for the next ones.
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { format, parseISO } from "date-fns";
import { AlertTriangle, Check, Pencil, RotateCcw, Smartphone, X } from "lucide-react";
import { Badge, Button, Card, Spinner, Tabs, TabsList, TabsTrigger } from "../components/shadcn";
import { useTransactionDialog } from "../components/TransactionDialog";
import { LOAN_CATEGORY } from "../components/Refunds";
import { accountsAPI, categoriesAPI, debtsAPI, investmentsAPI, phoneAPI } from "../services/api";
import { useToast } from "../contexts/ToastContext";
import { formatCurrency } from "../lib/utils";

type Proposal = {
  id: number;
  kind: string;
  status: string;
  app: string;
  date: string;
  amount: number | null;
  original: string | null;
  payee: string | null;
  card: string | null;
  security_name: string | null;
  title: string | null;
  text: string | null;
  merged: { id: number; app: string; title: string; text: string }[];
  result: string | null;
  decided_by: string | null;
  suggestion: Record<string, any>;
  possible_duplicate: {
    transaction_date: string;
    amount: number;
    destinataire: string | null;
  } | null;
};

const TABS = [
  { value: "new", label: "To review" },
  { value: "added", label: "Added" },
  { value: "already", label: "Already entered" },
  { value: "skipped", label: "Skipped" },
  { value: "dropped", label: "Dropped" },
  { value: "merged", label: "Merged" },
];

const CARD = ["card", "wallet_card"];
const INVEST = ["savings_plan", "saveback", "dividend"];

/** A list, whatever came back: the page never trusts a shape. */
const list = (value: any): any[] => (Array.isArray(value) ? value : []);

function headline(p: Proposal) {
  const money = p.amount != null ? formatCurrency(p.amount, "EUR") : "";
  switch (p.kind) {
    case "card":
    case "wallet_card":
      return `Expense of ${money} at ${p.payee}`;
    case "transfer_out":
      return `${money} sent to ${p.payee}`;
    case "transfer_in":
      return `${money} received from ${p.payee}`;
    case "savings_plan":
      return `Savings plan: ${money} invested in ${p.security_name}`;
    case "saveback":
      return `Saveback: ${money} received and invested`;
    case "dividend":
      return `Dividend of ${money} from ${p.security_name}`;
    case "confirm":
      return "Payment confirmation (a security check, not a payment)";
    default:
      return "Not understood";
  }
}

export default function PhonePaymentsPage() {
  const [tab, setTab] = useState("new");
  // Own cache names: other pages keep these lists in other shapes (2.44.1).
  const { data, isLoading } = useQuery({
    queryKey: ["phone-proposals", tab],
    queryFn: async () => (await phoneAPI.getProposals(tab)).data,
  });
  const { data: accounts } = useQuery({
    queryKey: ["phone-accounts"],
    queryFn: async () => list((await accountsAPI.getAll()).data.accounts),
  });
  const { data: categories } = useQuery({
    queryKey: ["phone-categories"],
    queryFn: async () => list((await categoriesAPI.getHierarchy()).data.categories),
  });
  const { data: loans } = useQuery({
    queryKey: ["phone-loans"],
    queryFn: async () => list((await debtsAPI.getAll()).data.debts),
  });
  const { data: holdings } = useQuery({
    queryKey: ["phone-holdings"],
    queryFn: async () => list((await investmentsAPI.getHoldings()).data.holdings),
  });
  const counts: Record<string, number> = data?.counts || {};
  const proposals: Proposal[] = list(data?.proposals);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
          <Smartphone className="h-6 w-6 text-primary" /> Phone payments
        </h1>
        <p className="text-sm text-foreground-muted mt-1">
          What Trade Republic and Google Wallet told your phone, already filled in. Nothing is
          added until you accept it; Modify opens the usual window to correct anything first.
        </p>
      </div>

      <Tabs value={tab} onValueChange={(v) => setTab(String(v))}>
        <TabsList className="flex-wrap">
          {TABS.map((t) => (
            <TabsTrigger key={t.value} value={t.value}>
              {t.label}
              {counts[t.value] ? ` (${counts[t.value]})` : ""}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      {isLoading ? (
        <div className="flex justify-center py-12">
          <Spinner />
        </div>
      ) : proposals.length === 0 ? (
        <Card className="p-6 text-sm text-foreground-muted">
          {tab === "new" ? "Nothing to review. New payments from your phone show up here." : "Nothing here."}
        </Card>
      ) : (
        <div className="space-y-4">
          {proposals.map((p) => (
            <ProposalCard
              key={p.id}
              p={p}
              accounts={accounts || []}
              categories={categories || []}
              loans={loans || []}
              holdings={holdings || []}
            />
          ))}
        </div>
      )}

      <Pairings />
    </div>
  );
}

function ProposalCard({
  p,
  accounts,
  categories,
  loans,
  holdings,
}: {
  p: Proposal;
  accounts: any[];
  categories: any[];
  loans: any[];
  holdings: any[];
}) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const { openAdd } = useTransactionDialog();
  const s = p.suggestion || {};
  const isNew = p.status === "new";

  const account = accounts.find((a) => a.id === s.account_id);
  const toAccount = accounts.find((a) => a.id === s.to_account_id);
  const fromAccount = accounts.find((a) => a.id === s.from_account_id);
  const loan = loans.find((d) => d.id === s.loan_id);
  const holding = holdings.find((h) => h.id === s.holding_id);
  const category = s.category;

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ["phone-proposals"] });
    queryClient.invalidateQueries({ queryKey: ["phone-waiting"] });
    queryClient.invalidateQueries({ queryKey: ["phone-links"] });
  };
  const errorText = (e: any) => e?.response?.data?.detail || e?.message || "Unknown error";
  const act = useMutation({
    mutationFn: ({ action, body }: { action: string; body?: any }) => phoneAPI.act(p.id, action, body),
    onSuccess: (_r, v) => {
      if (v.action === "add") queryClient.invalidateQueries();
      refresh();
      const words: Record<string, string> = {
        add: "Added",
        skip: "Skipped",
        already: "Marked as already entered",
        reopen: "Back to review",
        done: "Done",
      };
      toast.success(words[v.action] || "Done");
    },
    onError: (e: any) => toast.error(`Could not save: ${errorText(e)}`),
  });

  // The line, as Accept would add it: one row per part, "to choose" when unknown.
  const TO_CHOOSE = null;
  const rows: { label: string; value: string | null }[] = [
    { label: "Date", value: format(parseISO(p.date), "EEEE d MMMM yyyy") },
    { label: "Amount", value: p.amount != null ? formatCurrency(p.amount, "EUR") : TO_CHOOSE },
  ];
  if (CARD.includes(p.kind)) {
    rows.push(
      { label: "Account", value: account ? account.name : TO_CHOOSE },
      { label: "Owner", value: account ? account.owner_name || "" : TO_CHOOSE },
      { label: "Shop", value: p.payee },
      { label: "Category", value: category ? category.name : TO_CHOOSE },
    );
  } else if (p.kind === "transfer_out") {
    rows.push(
      { label: "From", value: account ? account.name : TO_CHOOSE },
      {
        label: loan ? "Loan payment" : "To",
        value: loan ? loan.creditor : toAccount ? toAccount.name : TO_CHOOSE,
      },
    );
  } else if (p.kind === "transfer_in") {
    rows.push(
      { label: "To", value: account ? account.name : TO_CHOOSE },
      { label: "From", value: fromAccount ? fromAccount.name : TO_CHOOSE },
    );
  } else if (INVEST.includes(p.kind)) {
    rows.push({ label: "Investment", value: holding ? `${holding.name} · ${holding.account_name}` : TO_CHOOSE });
    if (p.kind !== "dividend")
      rows.push({
        label: "Shares bought",
        value: s.shares ? `${s.shares} (at ${formatCurrency(s.price, "EUR")}, the last price: check it)` : TO_CHOOSE,
      });
    if (p.kind === "saveback")
      rows.push({ label: "Income on", value: account ? `${account.name} · Other Income › Saveback` : TO_CHOOSE });
  }
  const complete = p.kind !== "unknown" && rows.every((r) => r.value !== TO_CHOOSE);

  const accept = () => {
    const body: Record<string, unknown> = { account_id: s.account_id ?? null };
    if (CARD.includes(p.kind)) Object.assign(body, { type_id: category?.type_id, subtype_id: category?.subtype_id });
    if (p.kind === "transfer_out")
      Object.assign(body, s.loan_id ? { loan_id: s.loan_id } : { to_account_id: s.to_account_id });
    if (p.kind === "transfer_in") body.from_account_id = s.from_account_id;
    if (INVEST.includes(p.kind))
      Object.assign(body, {
        holding_id: s.holding_id,
        shares: p.kind === "dividend" ? s.shares_held || 0 : s.shares,
      });
    act.mutate({ action: "add", body });
  };

  // Modify: the Transactions page's window, filled in with all of it.
  const modify = () => {
    const done = (saved?: { transaction_id?: number; payment_id?: number }) =>
      act.mutate({ action: "done", body: saved || {} });
    const description = `From the phone (${p.app}): "${p.text || p.title}"`;
    if (INVEST.includes(p.kind) && holding) {
      openAdd({
        closeOnSave: true,
        description,
        onSaved: done,
        trade: {
          account_id: String(holding.account_id),
          holding_id: String(holding.id),
          transaction_type: p.kind === "dividend" ? "dividend" : "buy",
          quantity: p.kind === "dividend" ? String(s.shares_held || "") : String(s.shares || ""),
          price:
            p.kind === "dividend"
              ? String(p.amount ?? "")
              : s.shares && p.amount
                ? String(Math.round((p.amount / s.shares) * 1e6) / 1e6)
                : "",
          transaction_date: p.date,
        },
      });
      return;
    }
    const preset: Record<string, string> = {
      date: p.date,
      amount: p.amount != null ? String(p.amount) : "",
      account_id: s.account_id ? String(s.account_id) : "",
      recipient: p.payee || "",
      description: p.original ? `${p.original} — read from ${p.app}` : "",
    };
    if (CARD.includes(p.kind) && category)
      Object.assign(preset, { type_id: String(category.type_id), subtype_id: String(category.subtype_id) });
    if (p.kind === "transfer_out" && s.loan_id) {
      Object.assign(preset, { type_id: LOAN_CATEGORY, subtype_id: String(s.loan_id), recipient: "" });
    } else if (p.kind === "transfer_out" || p.kind === "transfer_in") {
      const transfer = categories.find((c) => c.name === "Transfer");
      Object.assign(preset, {
        type_id: transfer ? String(transfer.id) : "",
        subtype_id: transfer?.subtypes?.[0] ? String(transfer.subtypes[0].id) : "",
        recipient: "",
        transfer_account_id:
          p.kind === "transfer_out"
            ? s.to_account_id
              ? String(s.to_account_id)
              : ""
            : s.from_account_id
              ? String(s.from_account_id)
              : "",
      });
    }
    openAdd({ preset, closeOnSave: true, incoming: p.kind === "transfer_in", description, onSaved: done });
  };

  return (
    <Card className="p-5 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-base font-semibold text-foreground">{headline(p)}</p>
          <p className="text-xs text-foreground-muted">
            {p.app}
            {p.card ? ` · ${p.card}` : ""}
            {p.original ? ` · paid ${p.original}` : ""}
          </p>
        </div>
        {!isNew && (
          <Badge variant="outline">
            {TABS.find((t) => t.value === p.status)?.label}
            {p.decided_by ? ` by ${p.decided_by}` : ""}
          </Badge>
        )}
      </div>

      <blockquote className="text-sm text-foreground-muted border-l-2 border-border pl-3">
        {p.title && <span className="font-semibold text-foreground">{p.title} — </span>}
        {p.text}
        {list(p.merged).map((m) => (
          <span key={m.id} className="block text-xs mt-1">
            Also reported by {m.app}: {m.title} — {m.text}
          </span>
        ))}
      </blockquote>

      {isNew && p.kind !== "unknown" && p.kind !== "confirm" && (
        <dl className="grid grid-cols-[8rem_1fr] gap-x-4 gap-y-1 text-sm">
          {rows.map((r) => (
            <div key={r.label} className="contents">
              <dt className="text-foreground-muted">{r.label}</dt>
              <dd className={r.value === TO_CHOOSE ? "text-warning" : "text-foreground"}>
                {r.value === TO_CHOOSE ? "to choose: use Modify" : r.value}
              </dd>
            </div>
          ))}
        </dl>
      )}

      {isNew && p.possible_duplicate && (
        <p className="text-sm text-warning flex items-start gap-2">
          <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
          Looks already entered: {format(parseISO(p.possible_duplicate.transaction_date), "d MMM")} ·{" "}
          {formatCurrency(p.possible_duplicate.amount, "EUR")}
          {p.possible_duplicate.destinataire ? ` · ${p.possible_duplicate.destinataire}` : ""}
        </p>
      )}

      {isNew && p.kind === "unknown" && (
        <p className="text-sm text-foreground-muted">
          The app does not know this wording yet. Skip it, or add what it means with Modify.
        </p>
      )}

      {p.result && <p className="text-xs text-foreground-muted">Added as: {p.result}</p>}

      <div className="flex flex-wrap gap-2">
        {isNew ? (
          <>
            <Button
              size="sm"
              onClick={accept}
              disabled={!complete || act.isPending}
              title={complete ? "Add it as shown" : "Something is still to choose: use Modify"}
            >
              <Check className="h-4 w-4 mr-1" /> Accept
            </Button>
            <Button size="sm" variant="outline" onClick={modify} disabled={act.isPending}>
              <Pencil className="h-4 w-4 mr-1" /> Modify
            </Button>
            {p.possible_duplicate && (
              <Button size="sm" variant="outline" onClick={() => act.mutate({ action: "already" })}>
                Already entered
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={() => act.mutate({ action: "skip" })}>
              <X className="h-4 w-4 mr-1" /> Skip
            </Button>
          </>
        ) : (
          p.status !== "added" && (
            <Button size="sm" variant="outline" onClick={() => act.mutate({ action: "reopen" })}>
              <RotateCcw className="h-4 w-4 mr-1" /> Back to review
            </Button>
          )
        )}
      </div>
    </Card>
  );
}

const LINK_WORDS: Record<string, string> = {
  cash: "Payments from",
  invest: "Investments from",
  card: "Card",
  transfer_to: "Sent to",
  transfer_from: "Received from",
  loan_to: "Sent to",
};

/** What the review has learnt, with a way to forget it. */
function Pairings() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const { data } = useQuery({
    queryKey: ["phone-links"],
    queryFn: async () => list((await phoneAPI.getLinks()).data.links),
  });
  const forget = useMutation({
    mutationFn: (id: number) => phoneAPI.forgetLink(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["phone-links"] });
      queryClient.invalidateQueries({ queryKey: ["phone-proposals"] });
      toast.success("Forgotten");
    },
    onError: (e: any) => toast.error(`Could not forget: ${e?.response?.data?.detail || e?.message}`),
  });
  if (!data?.length) return null;
  return (
    <Card className="p-5">
      <h2 className="text-base font-semibold text-foreground">What the app has learnt</h2>
      <p className="text-sm text-foreground-muted mb-3">
        From your reviews: used to fill in the next ones. Forget one to choose again.
      </p>
      <div className="divide-y divide-border">
        {data.map((l: any) => {
          const [user, app] = String(l.key).split("|");
          const who =
            l.what === "cash" || l.what === "invest"
              ? `${app?.includes("traderepublic") ? "Trade Republic" : app} (${user || "phone"})`
              : l.what === "card"
                ? `••${l.key}`
                : l.key;
          return (
            <div key={l.id} className="flex items-center gap-3 py-2 text-sm">
              <span className="flex-1 text-foreground">
                {LINK_WORDS[l.what] || l.what} {who}
              </span>
              <span className="text-foreground-muted">
                → {l.loan_name ? `Loan payment: ${l.loan_name}` : l.account_name}
              </span>
              <Button variant="ghost" size="sm" onClick={() => forget.mutate(l.id)} aria-label="Forget">
                <X className="h-4 w-4" />
              </Button>
            </div>
          );
        })}
      </div>
    </Card>
  );
}
