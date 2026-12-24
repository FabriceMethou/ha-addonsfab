/**
 * "Bills coming up" (2.34.0): the bills still to come in the next 30 days,
 * then the quarterly and yearly ones later in the year. Found from what was
 * paid in past months (predictions.upcoming_bills). ✕ says a line is not a
 * bill (2.75.0); only that choice is saved. "Add it" (2.79.0) opens the add
 * window on what is due this month.
 * Opens under the month's dial on the dashboard (2.80.0, dashboard/MonthAhead).
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import { CalendarClock, Plus, X } from 'lucide-react';
import { reportsAPI, transactionsAPI } from '../services/api';
import { formatCurrency, formatDate } from '../lib/utils';
import { Button } from './shadcn';
import { useToast } from '../contexts/ToastContext';
import { LOAN_CATEGORY } from './Refunds';
import { useTransactionDialog } from './TransactionDialog';

interface Bill {
  payee: string;
  category: string;
  amount: number;
  kind: 'monthly' | 'quarterly' | 'yearly';
  due_date: string;
  late: boolean;
  /** What "Add it" starts from: its latest payment, or its loan. */
  add?: { line_id: number } | { loan_id: number; amount: number; account_id: number | null } | null;
}

const KIND = { monthly: 'every month', quarterly: 'every 3 months', yearly: 'every year' };

export function useUpcomingBills() {
  return useQuery({
    queryKey: ['upcoming-bills'],
    queryFn: async () => (await reportsAPI.getUpcomingBills()).data as {
      soon: Bill[]; later: Bill[]; soon_total: number; currency: string;
      hidden: { payee: string; category: string }[];
    },
    staleTime: 10 * 60 * 1000,
  });
}

function day(date: string) {
  return new Date(`${date}T00:00:00`);
}

export default function UpcomingBills({ className = '' }: { className?: string }) {
  const { data, isLoading } = useUpcomingBills();
  const money = (amount: number) => formatCurrency(amount, data?.currency || 'EUR');
  const soon = data?.soon || [];
  const later = (data?.later || []).slice(0, 4);
  const hidden = data?.hidden || [];

  const toast = useToast();
  const queryClient = useQueryClient();
  const setHidden = useMutation({
    mutationFn: (v: { payee: string; category: string; hidden: boolean }) =>
      reportsAPI.setBillHidden(v.payee, v.category, v.hidden),
    // The forecast and the review read the same choice.
    onSuccess: () => queryClient.invalidateQueries(),
    onError: (error: any) =>
      toast.error(`Could not save: ${error.response?.data?.detail || error.message}`),
  });
  const { openAdd } = useTransactionDialog();
  const addIt = async (bill: Bill) => {
    if (!bill.add) return;
    // A late one was most likely paid on its usual day, and not entered.
    const date = bill.late ? bill.due_date : format(new Date(), 'yyyy-MM-dd');
    if ('loan_id' in bill.add) {
      const { loan_id, amount, account_id } = bill.add;
      openAdd({
        preset: {
          type_id: LOAN_CATEGORY, subtype_id: String(loan_id), amount: String(amount), date,
          account_id: account_id ? String(account_id) : '',
        },
        closeOnSave: true,
        description: "Filled in with this loan's monthly payment. Check the amount and the date, then add it.",
      });
      return;
    }
    try {
      const line = (await transactionsAPI.getById(bill.add.line_id)).data;
      openAdd({
        copyOf: line,
        preset: { date },
        closeOnSave: true,
        description: `Filled in from your payment of ${formatDate(line.date)}. Check the amount and the date, then add it.`,
      });
    } catch (error: any) {
      toast.error(`Could not open the bill: ${error.response?.data?.detail || error.message}`);
    }
  };
  // A loan's line comes from the loan itself, so it keeps an empty slot.
  const notABill = (bill: Bill) => bill.category === 'Loan payment' ? <span className="w-10 flex-shrink-0" /> : (
    <Button
      variant="ghost"
      size="icon"
      onClick={() => setHidden.mutate({ payee: bill.payee, category: bill.category, hidden: true })}
      disabled={setHidden.isPending}
      aria-label={`${bill.payee} is not a bill: hide it`}
      title="Not a bill: hide it"
      className="flex-shrink-0 text-foreground-subtle"
    >
      <X className="w-4 h-4" />
    </Button>
  );

  return (
    <section aria-labelledby="bills-title" className={`flex flex-col gap-3 ${className}`}>
      <div className="flex items-center gap-2">
        <CalendarClock className="w-5 h-5 text-primary" />
        <h2 id="bills-title" className="text-base font-semibold text-foreground">Bills coming up</h2>
        {soon.length > 0 && (
          <span className="ml-auto text-sm tabular-nums text-foreground-muted">{money(data!.soon_total)} in 30 days</span>
        )}
      </div>

      {isLoading ? (
        <p className="text-sm text-foreground-muted">Looking at the past months…</p>
      ) : soon.length === 0 && later.length === 0 ? (
        <p className="text-sm text-foreground-muted">
          No regular bills found yet. A shop or person paid every month (or every quarter or year)
          for about the same amount shows up here after three payments.
        </p>
      ) : (
        <>
          <ul className="flex flex-col gap-2">
            {soon.map((bill) => (
              <li key={`${bill.payee}|${bill.category}|${bill.due_date}`} className="flex items-center gap-3 text-sm">
                <div className="w-12 flex-shrink-0 text-center rounded-lg bg-surface-hover py-1">
                  <div className="text-[11px] uppercase text-foreground-subtle">{format(day(bill.due_date), 'MMM')}</div>
                  <div className="text-base font-semibold tabular-nums text-foreground leading-tight">{format(day(bill.due_date), 'd')}</div>
                </div>
                <div className="flex-1 min-w-0">
                  <div className="truncate text-foreground">{bill.payee}</div>
                  <div className={`text-xs ${bill.late ? 'text-warning' : 'text-foreground-subtle'}`}>
                    {bill.late ? 'Usually paid by now, not seen yet' : `${bill.category} · ${KIND[bill.kind]}`}
                  </div>
                </div>
                {bill.add && (
                  <Button variant="outline" onClick={() => addIt(bill)} aria-label={`Add it: ${bill.payee}`} className="flex-shrink-0 px-3">
                    <Plus className="w-4 h-4 sm:mr-1" />
                    <span className="hidden sm:inline">Add it</span>
                  </Button>
                )}
                <span className="sm:w-24 flex-shrink-0 text-right tabular-nums font-semibold text-foreground">{money(bill.amount)}</span>
                {notABill(bill)}
              </li>
            ))}
          </ul>
          {later.length > 0 && (
            <div className="pt-2 border-t border-border">
              <div className="text-xs font-semibold text-foreground-muted mb-1.5">Later this year</div>
              <ul className="flex flex-col gap-1">
                {later.map((bill) => (
                  <li key={`${bill.payee}|${bill.category}|${bill.due_date}`} className="flex items-center gap-3 text-sm">
                    <span className="flex-1 truncate text-foreground">{bill.payee}</span>
                    <span className="text-foreground-subtle">{format(day(bill.due_date), 'MMMM')}</span>
                    <span className="tabular-nums text-foreground w-24 text-right">{money(bill.amount)}</span>
                    {notABill(bill)}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <p className="text-xs text-foreground-subtle mt-auto">Found from what you paid in past months, and from your loans. Once a bill is paid, press + Add it. Press ✕ if a line is not a bill.</p>
        </>
      )}

      {hidden.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer text-xs text-foreground-muted">Hidden, not bills ({hidden.length})</summary>
          <ul className="flex flex-col gap-1 pt-1.5">
            {hidden.map((bill) => (
              <li key={`${bill.payee}|${bill.category}`} className="flex items-center gap-3">
                <span className="flex-1 truncate text-foreground">{bill.payee}</span>
                <span className="text-xs text-foreground-subtle">{bill.category}</span>
                <button
                  type="button"
                  onClick={() => setHidden.mutate({ ...bill, hidden: false })}
                  disabled={setHidden.isPending}
                  aria-label={`Restore ${bill.payee}`}
                  className="text-xs font-semibold text-primary hover:underline"
                >
                  Restore
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
