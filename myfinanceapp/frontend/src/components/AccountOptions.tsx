// The options of an account picker, the same everywhere: grouped by kind of
// account, each named first, then whose it is, at which bank, in which currency.
import { SelectGroup, SelectItem, SelectLabel } from "./shadcn";
import { formatCurrency } from "../lib/utils";

const GROUPS: { type: string; label: string }[] = [
  { type: "checking", label: "Bank accounts" },
  { type: "savings", label: "Savings" },
  { type: "cash", label: "Cash" },
  { type: "investment", label: "Investment accounts" },
];

/** "Fabrice · BNP · EUR": who, where and which currency, without the blanks. */
export const accountDetails = (account: any) =>
  [account.owner_name, account.bank_name, account.currency]
    .filter(Boolean)
    .join(" · ");

export function AccountOptions({
  accounts,
  exclude,
  showBalance = false,
}: {
  accounts: any[] | undefined;
  /** An account not offered, such as the other side of a transfer. */
  exclude?: string;
  /** Adds the balance, where choosing depends on what is on the account. */
  showBalance?: boolean;
}) {
  const list = (accounts || []).filter((a) => String(a.id) !== exclude);
  const known = GROUPS.map((g) => g.type);
  const groups = [
    ...GROUPS.map((g) => ({
      ...g,
      items: list.filter((a) => a.account_type === g.type),
    })),
    {
      type: "other",
      label: "Other",
      items: list.filter((a) => !known.includes(a.account_type)),
    },
  ].filter((g) => g.items.length > 0);
  // A single kind needs no heading.
  const headed = groups.length > 1;

  return (
    <>
      {groups.map((group) => (
        <SelectGroup key={group.type}>
          {headed && <SelectLabel>{group.label}</SelectLabel>}
          {group.items.map((account) => (
            <SelectItem key={account.id} value={String(account.id)}>
              <span className="font-medium">{account.name}</span>
              <span className="text-foreground-muted">
                {" "}
                — {accountDetails(account)}
                {showBalance &&
                  account.balance != null &&
                  ` · ${formatCurrency(account.balance, account.currency)}`}
              </span>
            </SelectItem>
          ))}
        </SelectGroup>
      ))}
    </>
  );
}
