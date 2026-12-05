// Phone payments (2.44.0): what the payment apps' notifications propose,
// reviewed before anything is added. The server reads each notification
// (phone_reader.py), suggests the line (phone_payments.py) and writes it on
// "Add" through the usual routes; "Change" opens the usual add window,
// prefilled. What a review chooses is remembered for the next ones.
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { AlertTriangle, Check, Pencil, RotateCcw, Smartphone, X } from "lucide-react";
import {
  Badge,
  Button,
  Card,
  FormField,
  Input,
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
  Spinner,
  Tabs,
  TabsList,
  TabsTrigger,
} from "../components/shadcn";
import { AccountOptions } from "../components/AccountOptions";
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
  posted_at: string;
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
    description: string | null;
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

/** What the proposal is, in a few words. */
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
  const { data, isLoading } = useQuery({
    queryKey: ["phone-proposals", tab],
    queryFn: async () => (await phoneAPI.getProposals(tab)).data,
  });
  const { data: accounts } = useQuery({
    queryKey: ["accounts"],
    queryFn: async () => (await accountsAPI.getAll()).data.accounts,
  });
  const { data: categories } = useQuery({
    queryKey: ["categories-hierarchy"],
    queryFn: async () => (await categoriesAPI.getHierarchy()).data.categories,
  });
  const { data: loans } = useQuery({
    queryKey: ["debts"],
    queryFn: async () => (await debtsAPI.getAll()).data.debts,
  });
  const { data: holdings } = useQuery({
    queryKey: ["investment-holdings"],
    queryFn: async () => (await investmentsAPI.getHoldings()).data.holdings,
  });
  const counts: Record<string, number> = data?.counts || {};
  const list: Proposal[] = data?.proposals || [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
          <Smartphone className="h-6 w-6 text-primary" /> Phone payments
        </h1>
        <p className="text-sm text-foreground-muted mt-1">
          What Trade Republic and Google Wallet told your phone. Nothing is added to your
          accounts until you approve it here.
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
      ) : list.length === 0 ? (
        <Card className="p-6 text-sm text-foreground-muted">
          {tab === "new"
            ? "Nothing to review. New payments from your phone show up here."
            : "Nothing here."}
        </Card>
      ) : (
        <div className="space-y-4">
          {list.map((p) => (
            <ProposalCard
              key={p.id}
              p={p}
              accounts={accounts || []}
              categories={categories || []}
              loans={(loans || []).filter((d: any) => d.is_active === 1 || d.status === "active")}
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
  const [accountId, setAccountId] = useState(s.account_id ? String(s.account_id) : "");
  const [subtype, setSubtype] = useState(
    s.category ? `${s.category.type_id}:${s.category.subtype_id}` : "",
  );
  const [target, setTarget] = useState(
    s.loan_id ? `loan:${s.loan_id}` : s.to_account_id ? `acc:${s.to_account_id}` : "",
  );
  const [fromId, setFromId] = useState(s.from_account_id ? String(s.from_account_id) : "");
  const [holdingId, setHoldingId] = useState(s.holding_id ? String(s.holding_id) : "");
  const [shares, setShares] = useState(s.shares ? String(s.shares) : "");

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ["phone-proposals"] });
    queryClient.invalidateQueries({ queryKey: ["phone-waiting"] });
    queryClient.invalidateQueries({ queryKey: ["phone-links"] });
  };
  const errorText = (e: any) => e?.response?.data?.detail || e?.message || "Unknown error";
  const act = useMutation({
    mutationFn: ({ action, body }: { action: string; body?: any }) =>
      phoneAPI.act(p.id, action, body),
    onSuccess: (_r, v) => {
      if (v.action === "add") queryClient.invalidateQueries();
      refresh();
      toast.success(
        { add: "Added", skip: "Skipped", already: "Marked as already entered", reopen: "Back to review", done: "Done" }[
          v.action
        ] || "Done",
      );
    },
    onError: (e: any) => toast.error(`Could not save: ${errorText(e)}`),
  });

  const cardKinds = ["card", "wallet_card"];
  const investKinds = ["savings_plan", "saveback", "dividend"];
  const needsShares = p.kind === "savings_plan" || p.kind === "saveback";
  const expenseOptions = useMemo(
    () =>
      categories.filter(
        (c: any) =>
          c.category === "expense" && !["Debt Interest", "Debt Principal"].includes(c.name),
      ),
    [categories],
  );

  const ready =
    p.amount != null &&
    (cardKinds.includes(p.kind)
      ? !!accountId && !!subtype
      : p.kind === "transfer_out"
        ? !!accountId && !!target
        : p.kind === "transfer_in"
          ? !!accountId && !!fromId
          : investKinds.includes(p.kind)
            ? !!holdingId && (!needsShares || parseFloat(shares) > 0) && (p.kind !== "saveback" || !!accountId)
            : false);

  const add = () => {
    const body: Record<string, unknown> = { account_id: accountId ? Number(accountId) : null };
    if (cardKinds.includes(p.kind)) {
      const [type_id, subtype_id] = subtype.split(":").map(Number);
      Object.assign(body, { type_id, subtype_id });
    }
    if (p.kind === "transfer_out") {
      const [what, id] = target.split(":");
      body[what === "loan" ? "loan_id" : "to_account_id"] = Number(id);
    }
    if (p.kind === "transfer_in") body.from_account_id = Number(fromId);
    if (investKinds.includes(p.kind)) {
      body.holding_id = Number(holdingId);
      body.shares = needsShares ? parseFloat(shares) : s.shares_held || 0;
    }
    act.mutate({ action: "add", body });
  };

  // "Change": the usual add window, prefilled; saved there, marked done here.
  const change = () => {
    const preset: Record<string, string> = {
      date: p.date,
      amount: p.amount != null ? String(p.amount) : "",
      account_id: accountId,
      recipient: p.payee || "",
      description: p.original ? `${p.original} — read from ${p.app}` : "",
    };
    if (cardKinds.includes(p.kind) && subtype) {
      const [type_id, subtype_id] = subtype.split(":");
      Object.assign(preset, { type_id, subtype_id });
    }
    if (p.kind === "transfer_out" && target.startsWith("loan:")) {
      Object.assign(preset, { type_id: LOAN_CATEGORY, subtype_id: target.slice(5), recipient: "" });
    } else if (p.kind === "transfer_out" || p.kind === "transfer_in") {
      const transfer = categories.find((c: any) => c.name === "Transfer");
      Object.assign(preset, {
        type_id: transfer ? String(transfer.id) : "",
        subtype_id: transfer?.subtypes?.[0] ? String(transfer.subtypes[0].id) : "",
        recipient: "",
        transfer_account_id: p.kind === "transfer_out" && target.startsWith("acc:") ? target.slice(4) : fromId,
      });
    }
    const holding = holdings.find((h: any) => String(h.id) === holdingId);
    openAdd({
      preset,
      closeOnSave: true,
      incoming: p.kind === "transfer_in",
      description: `From the phone (${p.app}): "${p.text || p.title}"`,
      trade:
        investKinds.includes(p.kind) && holding
          ? { account_id: String(holding.account_id), holding_id: String(holding.id) }
          : undefined,
      onSaved: () => act.mutate({ action: "done" }),
    });
  };

  return (
    <Card className="p-5 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-base font-semibold text-foreground">{headline(p)}</p>
          <p className="text-xs text-foreground-muted">
            {format(parseISO(p.date), "EEEE d MMMM yyyy")} · {p.app}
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
        {p.merged.map((m) => (
          <span key={m.id} className="block text-xs mt-1">
            Also reported by {m.app}: {m.title} — {m.text}
          </span>
        ))}
      </blockquote>

      {isNew && p.possible_duplicate && (
        <p className="text-sm text-warning flex items-start gap-2">
          <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
          Looks already entered: {format(parseISO(p.possible_duplicate.transaction_date), "d MMM")} ·{" "}
          {formatCurrency(p.possible_duplicate.amount, "EUR")}
          {p.possible_duplicate.destinataire ? ` · ${p.possible_duplicate.destinataire}` : ""}
        </p>
      )}

      {isNew && p.kind !== "unknown" && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {(cardKinds.includes(p.kind) ||
            p.kind === "transfer_out" ||
            p.kind === "transfer_in" ||
            p.kind === "saveback") && (
            <FormField
              label={
                p.kind === "transfer_in" || p.kind === "saveback"
                  ? "Account it arrived on"
                  : "Account it was paid from"
              }
              helperText={s.account_id ? "Remembered from before" : "Chosen once, then remembered"}
            >
              <Select value={accountId || undefined} onValueChange={setAccountId}>
                <SelectTrigger>
                  <SelectValue placeholder="Choose the account" />
                </SelectTrigger>
                <SelectContent>
                  <AccountOptions accounts={accounts.filter((a: any) => a.account_type !== "investment")} />
                </SelectContent>
              </Select>
            </FormField>
          )}

          {cardKinds.includes(p.kind) && (
            <FormField
              label="Category"
              helperText={
                s.category
                  ? s.category.source === "rule"
                    ? "From your rule for this shop"
                    : `How you usually file ${p.payee}`
                  : "A shop never seen: choose its category"
              }
            >
              <Select value={subtype || undefined} onValueChange={setSubtype}>
                <SelectTrigger>
                  <SelectValue placeholder="Choose the category" />
                </SelectTrigger>
                <SelectContent>
                  {expenseOptions.map((c: any) => (
                    <SelectGroup key={c.id}>
                      <SelectLabel>{c.name}</SelectLabel>
                      {(c.subtypes || []).map((sub: any) => (
                        <SelectItem key={sub.id} value={`${c.id}:${sub.id}`}>
                          {c.name} › {sub.name}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
          )}

          {p.kind === "transfer_out" && (
            <FormField label="Where the money went" helperText="One of your accounts, or a loan you pay back">
              <Select value={target || undefined} onValueChange={setTarget}>
                <SelectTrigger>
                  <SelectValue placeholder="Choose" />
                </SelectTrigger>
                <SelectContent>
                  {loans.length > 0 && (
                    <SelectGroup>
                      <SelectLabel>Loan payment</SelectLabel>
                      {loans.map((d: any) => (
                        <SelectItem key={d.id} value={`loan:${d.id}`}>
                          Loan payment: {d.creditor}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  )}
                  <SelectGroup>
                    <SelectLabel>To one of your accounts</SelectLabel>
                    {accounts
                      .filter((a: any) => String(a.id) !== accountId)
                      .map((a: any) => (
                        <SelectItem key={a.id} value={`acc:${a.id}`}>
                          {a.name} ({a.currency})
                        </SelectItem>
                      ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </FormField>
          )}

          {p.kind === "transfer_in" && (
            <FormField label="Where it came from" helperText="Your account it left">
              <Select value={fromId || undefined} onValueChange={setFromId}>
                <SelectTrigger>
                  <SelectValue placeholder="Choose the account" />
                </SelectTrigger>
                <SelectContent>
                  <AccountOptions accounts={accounts.filter((a: any) => String(a.id) !== accountId)} />
                </SelectContent>
              </Select>
            </FormField>
          )}

          {investKinds.includes(p.kind) && (
            <FormField
              label="Investment"
              helperText={s.holding_id ? "Found by its name" : "Not found by its name: choose it"}
            >
              <Select value={holdingId || undefined} onValueChange={setHoldingId}>
                <SelectTrigger>
                  <SelectValue placeholder="Choose the investment" />
                </SelectTrigger>
                <SelectContent>
                  {holdings.map((h: any) => (
                    <SelectItem key={h.id} value={String(h.id)}>
                      {h.name} ({h.symbol}) · {h.account_name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
          )}

          {needsShares && (
            <FormField
              label="Shares bought"
              helperText={
                s.price
                  ? `Estimated at the last price, ${formatCurrency(s.price, "EUR")}: check it on the Trade Republic statement`
                  : "Not given by the notification: see the Trade Republic statement"
              }
            >
              <Input type="number" step="0.000001" value={shares} onChange={(e) => setShares(e.target.value)} />
            </FormField>
          )}
        </div>
      )}

      {isNew && p.kind === "unknown" && (
        <p className="text-sm text-foreground-muted">
          The app does not know this wording yet. Skip it, or add what it means with the usual window.
        </p>
      )}

      {p.result && <p className="text-xs text-foreground-muted">Added as: {p.result}</p>}

      <div className="flex flex-wrap gap-2">
        {isNew ? (
          <>
            {p.kind !== "unknown" && (
              <Button size="sm" onClick={add} disabled={!ready || act.isPending}>
                <Check className="h-4 w-4 mr-1" /> Add
              </Button>
            )}
            <Button size="sm" variant="outline" onClick={change} disabled={act.isPending}>
              <Pencil className="h-4 w-4 mr-1" /> Change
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
    queryFn: async () => (await phoneAPI.getLinks()).data.links,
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
          const [user, app] = (l.key as string).split("|");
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
