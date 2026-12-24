/**
 * The app's colours come from CSS variables (`--n-…`, holding "R G B"), set
 * for the light and the dark theme in src/styles/new-look.css. A class such as
 * bg-card or text-foreground-muted therefore follows the theme by itself.
 *
 * The palette shades the pages use directly (emerald-500, rose-400…) are
 * mapped onto the same soft colours; other shades and colours keep Tailwind's
 * defaults (extend merges shade by shade).
 *
 * @type {import('tailwindcss').Config}
 */

/** A colour from a `--n-…` variable. */
const v = (name) => `rgb(var(--n-${name}) / <alpha-value>)`;
/** A colour that is see-through on its own (surfaces, borders): its own
 *  alpha in `--n-…-a`, times any /50 opacity modifier. */
const va = (name, alpha = name) =>
  `rgb(var(--n-${name}) / calc(var(--n-${alpha}-a) * <alpha-value>))`;
/** The palette shades the pages use directly, mapped onto the soft colours. */
const shade = (name) => ({ 400: v(name), 500: v(name), 600: v(name) });

module.exports = {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        primary: {
          DEFAULT: v('primary'), 50: v('primary'), 100: v('primary'), 200: v('primary'),
          300: v('primary'), 400: v('primary'), 500: v('primary'), 600: v('primary-solid'),
          700: v('primary-solid'), 800: v('primary-solid'), 900: v('primary-solid'),
        },
        success: { DEFAULT: v('good'), light: va('good', 'tint'), dark: v('good-solid') },
        error: { DEFAULT: v('bad'), light: va('bad', 'tint'), dark: v('bad-solid') },
        warning: { DEFAULT: v('warn'), light: va('warn', 'tint'), dark: v('warn-solid') },
        info: { DEFAULT: v('info'), light: va('info', 'tint'), dark: v('info') },
        destructive: v('bad'),
        // lib/chartColors.ts' money-out colour, for a legend in HTML.
        'chart-out': v('chart-out'),
        // The dashboard's coloured tiles: white text is readable on each, in both themes.
        tile: {
          blue: v('primary-solid'), green: v('good-solid'), red: v('bad-solid'),
          ochre: v('warn-solid'), teal: v('info-solid'), violet: v('violet-solid'),
        },
        background: { DEFAULT: v('bg'), paper: v('paper'), elevated: v('elevated') },
        surface: { DEFAULT: va('surface'), hover: va('hover'), border: va('line') },
        card: { DEFAULT: va('card'), hover: va('card', 'card-hover') },
        foreground: { DEFAULT: v('fg'), muted: v('muted'), subtle: v('subtle') },
        border: { DEFAULT: va('line'), strong: va('line', 'line-strong') },
        input: va('field'),
        ring: v('primary'),
        emerald: shade('good'),
        green: shade('good'),
        rose: shade('bad'),
        red: shade('bad'),
        amber: shade('warn'),
        orange: shade('warn'),
        yellow: shade('warn'),
        blue: shade('primary'),
        indigo: shade('primary'),
        sky: shade('info'),
        cyan: shade('info'),
        teal: shade('info'),
        violet: shade('violet'),
        purple: shade('violet'),
      },
      fontFamily: {
        sans: ['Inter Variable', 'Inter', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'Helvetica Neue', 'Arial', 'sans-serif'],
      },
      borderRadius: {
        lg: '0.5rem',
        md: '0.375rem',
        sm: '0.25rem',
      },
    },
  },
  plugins: [],
};
