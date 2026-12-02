/**
 * Settings › Appearance (2.32.0): Classic or New look, and the new look's theme.
 * Each person chooses for themselves; it is saved with their account.
 */
import { Monitor, Moon, Sun } from 'lucide-react';
import Card from './shadcn/Card';
import { useAppearance, type Look, type Theme } from '../contexts/AppearanceContext';
import { useToast } from '../contexts/ToastContext';

const THEMES: { id: Theme; label: string; icon: typeof Sun; hint: string }[] = [
  { id: 'device', label: 'Same as my device', icon: Monitor,
    hint: 'Light during the day and dark at night, if your phone or computer does that.' },
  { id: 'light', label: 'Light', icon: Sun, hint: 'Always light.' },
  { id: 'dark', label: 'Dark', icon: Moon, hint: 'Always dark.' },
];

/** A small picture of each look, drawn with fixed colours so it shows the
 *  look itself whichever one is on. */
function Preview({ look }: { look: Look }) {
  if (look === 'new') {
    return (
      <div aria-hidden="true" className="h-28 w-full rounded-lg p-3 flex gap-2"
           style={{ background: 'radial-gradient(120px 80px at 15% 0%, rgba(59,130,246,.18), transparent), #EEF1F6', border: '1px solid #E2E5EA' }}>
        <div className="w-1/5 rounded-md" style={{ background: 'rgba(255,255,255,.7)', border: '1px solid #E2E5EA' }} />
        <div className="flex-1 flex flex-col gap-1.5">
          <div className="h-9 rounded-md p-2" style={{ background: 'rgba(255,255,255,.7)', border: '1px solid #E2E5EA' }}>
            <div className="h-1.5 w-2/3 rounded-full" style={{ background: '#3F68CF' }} />
          </div>
          <div className="flex-1 flex gap-1.5">
            {[0, 1, 2].map((i) => (
              <div key={i} className="flex-1 rounded-md" style={{ background: 'rgba(255,255,255,.7)', border: '1px solid #E2E5EA' }} />
            ))}
          </div>
        </div>
      </div>
    );
  }
  return (
    <div aria-hidden="true" className="h-28 w-full rounded-lg p-3 flex gap-2 relative overflow-hidden"
         style={{ background: 'linear-gradient(180deg, #040617, #071022)' }}>
      <div className="absolute -top-5 -right-3 w-24 h-24 rounded-full"
           style={{ background: 'rgba(59,130,246,.35)', filter: 'blur(24px)' }} />
      <div className="w-1/5 rounded-md" style={{ background: 'rgba(255,255,255,.06)', border: '1px solid rgba(255,255,255,.08)' }} />
      <div className="flex-1 flex flex-col gap-1.5">
        <div className="flex-1 flex gap-1.5">
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex-1 rounded-md" style={{ background: 'rgba(255,255,255,.07)' }} />
          ))}
        </div>
        <div className="flex-1 rounded-md" style={{ background: 'rgba(255,255,255,.07)' }} />
      </div>
    </div>
  );
}

export default function AppearanceSettings() {
  const { look, theme, setAppearance } = useAppearance();
  const toast = useToast();

  const save = (next: { look: Look; theme: Theme }) =>
    setAppearance(next).catch((error: any) =>
      toast.error(`Could not save: ${error.response?.data?.detail || error.message}`));

  const lookOption = (id: Look, title: string, text: string) => {
    const on = look === id;
    return (
      <button
        type="button"
        aria-pressed={on}
        onClick={() => save({ look: id, theme })}
        className={`flex flex-col items-start gap-2 p-3 rounded-xl text-left transition-colors ${
          on ? 'border-2 border-primary bg-primary/10' : 'border border-border hover:bg-surface-hover'
        }`}
      >
        <Preview look={id} />
        <span className="flex items-center gap-2 text-sm font-semibold text-foreground">
          {title}
          {id === 'new' && (
            <span className="text-xs font-semibold rounded-full px-2 py-0.5 bg-primary/15 text-primary">New</span>
          )}
        </span>
        <span className="text-sm text-foreground-muted">{text}</span>
      </button>
    );
  };

  const current = THEMES.find((t) => t.id === theme) ?? THEMES[0];

  return (
    <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
      <h2 className="text-lg font-semibold text-foreground">Appearance</h2>
      <p className="text-sm text-foreground-muted mt-1 mb-5">
        Each of you chooses your own. It is saved with your account, so it follows you on every
        computer and phone. Switching changes only how the screens look, never your data.
      </p>

      <h3 className="text-sm font-semibold text-foreground mb-2">Look</h3>
      <div role="group" aria-label="Look" className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-3xl">
        {lookOption('new', 'New look', 'Calmer and easier to read. Light or dark.')}
        {lookOption('classic', 'Classic', 'The look you know. Dark only.')}
      </div>

      {look === 'new' ? (
        <div className="mt-6">
          <h3 className="text-sm font-semibold text-foreground mb-2">Theme</h3>
          <div role="group" aria-label="Theme" className="inline-flex flex-wrap gap-1 p-1 rounded-xl bg-surface-hover">
            {THEMES.map((t) => {
              const Icon = t.icon;
              const on = theme === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => save({ look, theme: t.id })}
                  className={`flex items-center gap-2 h-10 px-4 rounded-lg text-sm transition-colors ${
                    on ? 'bg-background-paper text-foreground font-semibold shadow-sm' : 'text-foreground-muted hover:text-foreground'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  {t.label}
                </button>
              );
            })}
          </div>
          <p className="text-sm text-foreground-subtle mt-2">{current.hint}</p>
        </div>
      ) : (
        <p className="mt-6 text-sm text-foreground-muted rounded-lg bg-surface-hover px-4 py-3 max-w-3xl">
          The classic look has only a dark theme. You can come back to the new look here at any time.
        </p>
      )}
    </Card>
  );
}
