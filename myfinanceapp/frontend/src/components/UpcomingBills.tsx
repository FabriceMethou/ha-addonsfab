/**
 * "Bills coming up" (2.34.0): the bills still to come in the next 30 days,
 * then the quarterly and yearly ones later in the year. Found from what was
 * paid in past months (predictions.upcoming_bills); nothing is written.
 * One component on both dashboards; colours by name, so it suits both looks.
 */
import { useQuery } from '@tanstack/react-query';
import { format } from 'date-fns';
import { CalendarClock } from 'lucide-react';
import { reportsAPI } from '../services/api';
import { formatCurrency } from '../lib/utils';

interface Bill {
  payee: string;
  category: string;
  amount: number;
  kind: 'monthly' | 'quarterly' | 'yearly';
  due_date: string;
  late: boolean;
}

const KIND = { monthly: 'every month', quarterly: 'every 3 months', yearly: 'every year' };

export function useUpcomingBills() {
  return useQuery({
    queryKey: ['upcoming-bills'],
    queryFn: async () => (await reportsAPI.getUpcomingBills()).data as {
      soon: Bill[]; later: Bill[]; soon_total: number; currency: string;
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
                <span className="tabular-nums font-semibold text-foreground">{money(bill.amount)}</span>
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
                  </li>
                ))}
              </ul>
            </div>
          )}
          <p className="text-xs text-foreground-subtle mt-auto">Found from what you paid in past months, and from your loans.</p>
        </>
      )}
    </section>
  );
}
