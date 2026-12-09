/**
 * Settings › Appearance (2.32.0): the theme, light, dark or same as the device.
 * Each person chooses for themselves; it is saved with their account.
 */
import { Monitor, Moon, Sun } from 'lucide-react';
import Card from './shadcn/Card';
import { useAppearance, type Theme } from '../contexts/AppearanceContext';
import { useToast } from '../contexts/ToastContext';

const THEMES: { id: Theme; label: string; icon: typeof Sun; hint: string }[] = [
  { id: 'device', label: 'Same as my device', icon: Monitor,
    hint: 'Light during the day and dark at night, if your phone or computer does that.' },
  { id: 'light', label: 'Light', icon: Sun, hint: 'Always light.' },
  { id: 'dark', label: 'Dark', icon: Moon, hint: 'Always dark.' },
];

export default function AppearanceSettings() {
  const { theme, setAppearance } = useAppearance();
  const toast = useToast();

  const save = (next: { theme: Theme }) =>
    setAppearance(next).catch((error: any) =>
      toast.error(`Could not save: ${error.response?.data?.detail || error.message}`));

  const current = THEMES.find((t) => t.id === theme) ?? THEMES[0];

  return (
    <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
      <h2 className="text-lg font-semibold text-foreground">Appearance</h2>
      <p className="text-sm text-foreground-muted mt-1 mb-5">
        Each of you chooses your own. It is saved with your account, so it follows you on every
        computer and phone. Switching changes only how the screens look, never your data.
      </p>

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
              onClick={() => save({ theme: t.id })}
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
    </Card>
  );
}
