// Import bank statement: the shapes the API sends back.


// Types for reconciliation data
interface CSVTransaction {
  date: string;
  original_date: string;
  type: string;
  amount: number;
  balance: number | null;
  description: string;
  suggested_recipient: string | null;
  // Read from a PDF statement: what the line is, and for a trade its security.
  kind?: string;
  isin?: string | null;
  quantity?: number | null;
  security?: string | null;
  holding_id?: number;
  investment_account_id?: number;
  // A dividend: the shares held on its day (found from the ISIN).
  shares_held?: number;
  // A transfer with one of your accounts, found from the IBAN on the line.
  other_account_id?: number;
  other_account_name?: string | null;
}

/** Why a line is left over, when the server can tell. */
export interface BankHint {
  kind: 'cancels_out' | 'amount_differs' | 'ipo' | 'trade_cost' | 'savings_pot' | 'other_account';
  count?: number;
  // other_account: the line as it is in the app, on another account.
  account_name?: string;
  transaction?: SystemTransaction;
  missing?: number;
  with_index?: number;
  net?: number;
  system_id?: number;
  difference?: number;
}

export interface AppHint {
  kind: 'duplicate' | 'amount_differs' | 'trade_cost';
  trade_id?: number;
  csv_indices?: number[];
  missing?: number;
  suggest?: 'fees' | 'tax' | null;
  reason?: 'savings_plan' | 'order_fee' | null;
  other_id?: number;
  other_date?: string;
  csv_index?: number;
  bank_amount?: number;
  difference?: number;
}

interface BalanceCheck {
  start: { date: string; statement: number; app: number; difference: number };
  date: string;
  statement: number;
  app: number;
  difference: number;
  agrees: boolean;
  last_agreed: string | null;
}

/** The difference that was there before the days compared, and its lines. */
export interface BeforeStart {
  start: string;
  end: string;
  difference: number;
  already: number;
  unexplained: number;
  lines: {
    side: 'app' | 'bank';
    date: string;
    amount: number;
    name: string | null;
    transaction: SystemTransaction | null;
    twin: SystemTransaction | null;
  }[];
}

interface SharesLine {
  isin: string;
  name: string;
  holding_id: number | null;
  account_name: string | null;
  statement_shares: number;
  statement_trades: number;
  app_shares: number;
  app_trades: number;
  difference: number;
}

export interface SystemTransaction {
  id: number;
  transaction_date: string;
  amount: number;
  type_name: string;
  subtype_name: string;
  destinataire: string | null;
  description: string | null;
  tags: string | null;
}

interface MatchedTransaction {
  csv_index: number;
  system_id: number;
  date_mismatch: boolean;
  csv_date: string;
  system_date: string;
  days_difference: number;
}

export interface MatchDetail {
  csv_index: number;
  csv_date: string;
  csv_amount: number;
  csv_description: string;
  system_id: number;
  system_date: string | null;
  system_amount: number | null;
  system_destinataire: string | null;
  date_mismatch: boolean;
  days_difference: number;
  // One bank payment for several purchases in an investment account.
  purchases?: number | null;
  purchases_account?: string | null;
  purchases_total?: number | null;
  // Revolut: the fee entered as its own line; a savings pot's transfers.
  fee_apart?: number | null;
  savings_pot?: number | null;
}

/** An account of the statement's summary (Caisse d'Épargne lists them all). */
export interface StatementAccount {
  number: string;
  label: string;
  date: string;
  balance: number;
  app_account_id: number | null;
  app_account_name: string | null;
  how: 'saved' | 'guessed' | 'compared' | null;
  app_balance: number | null;
  difference: number | null;
  agrees: boolean;
  checked_on: string | null;
}

/** What the chosen file covers, before comparing. */
export interface StatementPreview {
  bank: string | null;
  first_day: string | null;
  last_day: string | null;
  lines: number;
  start: string;
  end: string;
  last_check: string | null;
  other_accounts: number;
}

export interface ReconciliationData {
  csv_transactions: CSVTransaction[];
  system_transactions: SystemTransaction[];
  matched: MatchedTransaction[];
  match_details?: MatchDetail[];
  missing_from_system: number[];
  not_in_csv: number[];
  csv_ending_balance: number | null;
  statement?: { bank: string; period_start: string; period_end: string; account_number?: string | null } | null;
  period?: { start: string; end: string };
  hints?: { bank: Record<string, BankHint>; app: Record<string, AppHint> };
  balance_check?: BalanceCheck | null;
  before_start?: BeforeStart | null;
  shares_check?: SharesLine[];
  accounts_check?: StatementAccount[];
  parse_errors: string[];
  summary: {
    total_csv: number;
    total_system: number;
    matched: number;
    exact_matches: number;
    date_mismatch_matches: number;
    missing: number;
    extra: number;
    parse_errors: number;
  };
}

/** What a part needs of a save the page runs: is it running, and start it. */
export interface Action<V = void> {
  isPending: boolean;
  mutate: (variables: V) => void;
}
