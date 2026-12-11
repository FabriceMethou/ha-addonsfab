/**
 * "Close the month" (2.48.0): last month's checklist, on both dashboards.
 * Each account with a bank statement is stamped ("Mark as checked" on Import
 * bank statement) up to the month's last day, and each person ticks "I've
 * added all my lines". Once everything is ticked, the month's review is sent
 * on Signal (app/month_close.py). Colours by name, so it suits both looks.
 */
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import { Link } from 'react-router-dom';
import { CalendarCheck, CheckCircle2, Circle } from 'lucide-react';
import { monthCloseAPI } from '../services/api';
import { Button } from './shadcn';
import { useToast } from '../contexts/ToastContext';

interface CloseAccount {
  id: number;
  name: string;
  bank: string | null;
  owner: string | null;
  /** Checked by hand ("I've checked it"), not with a bank statement. */
  manual: boolean;
  last_check: string | null;
  checked_by: string | null;
  checked_at: string | null;
  checked: boolean;
}

interface ClosePerson { username: string; done: boolean; at: string | null }

export interface MonthCloseState {
  enabled: boolean;
  month: string;
  label: string;
  month_end: string;
  reminders_from: string;
  reminders: 'on' | 'paused' | 'off';
  paused_until: string | null;
  accounts: CloseAccount[];
  people: ClosePerson[];
  me: string | null;
  me_on_list: boolean;
  has_work: boolean;
  done: boolean;
  review_sent_at: string | null;
}

export function useMonthClose() {
  return useQuery({
    queryKey: ['month-close'],
    queryFn: async () => (await monthCloseAPI.status()).data as MonthCloseState,
    staleTime: 60 * 1000,
  });
}

/** Whether the dashboard shows the card at all. */
export function showsMonthClose(state?: MonthCloseState) {
  return !!state && state.enabled && state.has_work;
}

const day = (iso: string) => format(new Date(`${iso.slice(0, 10)}T00:00:00`), 'd MMMM');
// SQLite's CURRENT_TIMESTAMP is UTC, written with a space.
const moment = (stamp: string) => format(new Date(`${stamp.replace(' ', 'T')}Z`), 'd MMMM');
const nameOf = (username: string) => username.charAt(0).toUpperCase() + username.slice(1);

/** compact (the new-look dashboard): one line until opened, so a chore does not outshout the month. */
export default function MonthClose({ className = '', compact = false }: { className?: string; compact?: boolean }) {
  const { data } = useMonthClose();
  // Folded on the compact dashboard once started; open while nothing is done.
  const [openChoice, setOpen] = useState<boolean | null>(null);
  const toast = useToast();
  const queryClient = useQueryClient();

  const checkAccount = useMutation({
    mutationFn: ({ id, done }: { id: number; done: boolean }) => monthCloseAPI.checkAccount(data!.month, id, done),
    onMutate: () => setOpen(true),
    onSuccess: (response) => {
      queryClient.setQueryData(['month-close'], response.data);
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
      if (response.data.review_sent_at) toast.success(`${response.data.label} is closed. Its review is on its way.`);
    },
    onError: (error: any) =>
      toast.error(`Could not save: ${error.response?.data?.detail || error.message}`),
  });

  const tick = useMutation({
    mutationFn: (done: boolean) => monthCloseAPI.tick(data!.month, done),
    onMutate: () => setOpen(true),
    onSuccess: (response) => {
      queryClient.setQueryData(['month-close'], response.data);
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
      if (response.data.review_sent_at) toast.success(`${response.data.label} is closed. Its review is on its way.`);
    },
    onError: (error: any) =>
      toast.error(`Could not save: ${error.response?.data?.detail || error.message}`),
  });

  if (!showsMonthClose(data)) return null;
  const state = data!;
  const steps = state.accounts.length + state.people.length;
  const doneSteps = state.accounts.filter((a) => a.checked).length + state.people.filter((p) => p.done).length;
  const open = openChoice ?? (!compact || doneSteps === 0);
  const accountsLeft = state.accounts.filter((a) => !a.checked).length;
  const peopleLeft = state.people.filter((p) => !p.done).length;
  const left = [
    accountsLeft && `${accountsLeft} account${accountsLeft > 1 ? 's' : ''}`,
    peopleLeft && `${peopleLeft} ${peopleLeft > 1 ? 'people' : 'person'}`,
  ].filter(Boolean).join(' and ');
  const mine = state.people.find((p) => p.username === state.me);
  // Once its review went, the month is closed: the list is history.
  const closed = !!state.review_sent_at;

  return (
    <section aria-labelledby="close-title" className={`flex flex-col gap-3 ${className}`}>
      <div className="flex items-center gap-2">
        <CalendarCheck className="w-5 h-5 text-primary" />
        <h2 id="close-title" className="text-base font-semibold text-foreground">Close {state.label}</h2>
        {!closed && (
          <span className="ml-auto text-sm tabular-nums text-foreground-muted whitespace-nowrap" title={`${doneSteps} of ${steps} done`}>
            {left ? `${left} left` : 'All done'}
          </span>
        )}
        {!closed && compact && (
          <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-controls="close-steps"
                  className="h-10 px-4 rounded-lg border border-border text-sm text-foreground hover:bg-surface-hover transition-colors">
            {open ? 'Hide' : doneSteps === 0 ? 'Start' : 'Continue'}
          </button>
        )}
      </div>

      {closed ? (
        <p className="flex items-center gap-2 text-sm text-foreground">
          <CheckCircle2 className="w-5 h-5 flex-shrink-0 text-success" />
          <span>
            {state.label} is closed. Its review was sent on {moment(state.review_sent_at!)}.{' '}
            <Link to="/reports" className="text-primary hover:underline">Open the review</Link>
          </span>
        </p>
      ) : open && (
        <p id="close-steps" className="text-sm text-foreground-muted">
          Check that every line of {state.label} is in, and that each account below agrees with the bank.
          When everything here is ticked, the month's review is sent on Signal.
        </p>
      )}

      {!closed && open && state.accounts.length > 0 && (
        <div>
          <div className="text-xs font-semibold text-foreground-muted mb-1.5">Accounts checked up to {day(state.month_end)}</div>
          <ul className="flex flex-col gap-2">
            {state.accounts.map((account) => (
              <li key={account.id} className="flex items-center gap-3 text-sm">
                {account.checked
                  ? <CheckCircle2 className="w-5 h-5 flex-shrink-0 text-success" aria-label="Done" />
                  : <Circle className="w-5 h-5 flex-shrink-0 text-foreground-subtle" aria-label="Not yet" />}
                <div className="flex-1 min-w-0">
                  <div className="truncate text-foreground">{account.name}</div>
                  <div className="text-xs text-foreground-subtle truncate">
                    {[account.owner, account.bank].filter(Boolean).join(' · ')}
                    {account.checked_by
                      ? ` · checked by ${nameOf(account.checked_by)}${account.checked_at ? ` on ${moment(account.checked_at)}` : ''}`
                      : account.manual
                        ? ' · checked by hand'
                        : account.last_check ? ` · last checked ${day(account.last_check)}` : ' · never checked'}
                  </div>
                </div>
                {(!account.checked || account.checked_by) && (
                  <Button
                    variant="outline"
                    aria-pressed={account.checked}
                    loading={checkAccount.isPending && checkAccount.variables?.id === account.id}
                    onClick={() => checkAccount.mutate({ id: account.id, done: !account.checked })}
                    className="flex-shrink-0 text-primary"
                  >
                    {account.checked_by ? 'Undo' : "I've checked it"}
                  </Button>
                )}
                {!account.manual && !account.checked && (
                  <Link to={`/reconcile?account=${account.id}`}
                        className="flex-shrink-0 inline-flex items-center h-10 px-3 rounded-lg border border-border text-sm text-primary hover:bg-surface-hover">
                    Import statement
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {!closed && open && state.people.length > 0 && (
        <div>
          <div className="text-xs font-semibold text-foreground-muted mb-1.5">All lines added</div>
          <ul className="flex flex-col gap-2">
            {state.people.map((person) => (
              <li key={person.username} className="flex items-center gap-3 text-sm">
                {person.done
                  ? <CheckCircle2 className="w-5 h-5 flex-shrink-0 text-success" aria-label="Done" />
                  : <Circle className="w-5 h-5 flex-shrink-0 text-foreground-subtle" aria-label="Not yet" />}
                <span className="flex-1 truncate text-foreground">
                  {nameOf(person.username)}{person.username === state.me ? ' (you)' : ''}
                </span>
                <span className="text-xs text-foreground-subtle">
                  {person.done && person.at ? `on ${moment(person.at)}` : 'not yet'}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {!closed && open && state.reminders !== 'on' && (
        <p className="text-xs text-foreground-subtle">
          {state.reminders === 'paused' && state.paused_until
            ? `Reminders are paused until ${day(state.paused_until)}.`
            : 'Reminders are off.'}{' '}
          <Link to="/notifications" className="text-primary hover:underline">Change</Link>
        </p>
      )}

      {!closed && open && mine && (
        <Button
          variant={mine.done ? 'outline' : 'default'}
          aria-pressed={mine.done}
          loading={tick.isPending}
          onClick={() => tick.mutate(!mine.done)}
          className="whitespace-normal h-auto min-h-10 py-2"
        >
          {mine.done ? `Undo: I still have lines to add for ${state.label}` : `I've added all my lines for ${state.label}`}
        </Button>
      )}
    </section>
  );
}
