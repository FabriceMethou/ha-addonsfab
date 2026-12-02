/**
 * The new look's colours (2.32.0), compiled into src/styles/new-look.css.
 *
 * The classic look is tailwind.config.cjs and is never touched by this file.
 * Here every colour the app uses by name (bg-card, text-foreground-muted,
 * text-emerald-500…) is regenerated from CSS variables, and every rule is
 * prefixed with html[data-look="new"] (the `important` selector), so it only
 * applies to someone who chose the new look, and wins over the classic rule.
 * Only colour utilities are generated: spacing, sizes and the rest stay the
 * classic ones. The variable values (light and dark) are in new-look.css.
 *
 * @type {import('tailwindcss').Config}
 */

/** A colour from a `--n-…` variable holding "R G B". */
const v = (name) => `rgb(var(--n-${name}) / <alpha-value>)`;
/** A colour that is see-through on its own (surfaces, borders): its own
 *  alpha in `--n-…-a`, times any /50 opacity modifier. */
const va = (name, alpha = name) =>
  `rgb(var(--n-${name}) / calc(var(--n-${alpha}-a) * <alpha-value>))`;

/** The palette shades the pages use directly, mapped onto the soft colours. */
const shade = (name) => ({ 400: v(name), 500: v(name), 600: v(name) });

module.exports = {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  important: 'html[data-look="new"]',
  corePlugins: [
    'backgroundColor', 'backgroundOpacity', 'textColor', 'textOpacity',
    'borderColor', 'borderOpacity', 'divideColor', 'divideOpacity',
    'ringColor', 'ringOpacity', 'ringOffsetColor', 'placeholderColor',
    'placeholderOpacity', 'gradientColorStops', 'fill', 'stroke',
    'outlineColor', 'accentColor', 'caretColor', 'boxShadowColor',
    'textDecorationColor',
  ],
  theme: {
    colors: {
      transparent: 'transparent',
      current: 'currentColor',
      white: '#ffffff',
      black: '#000000',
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
  },
  plugins: [],
};
