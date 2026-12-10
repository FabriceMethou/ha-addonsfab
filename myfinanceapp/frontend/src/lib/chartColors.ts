// Every chart colour, per theme. SVG attributes cannot read the CSS variables
// of styles/new-look.css, so the values are repeated here; the money-in /
// money-out pair passed the dataviz palette validator on each background.
import { useAppearance } from "../contexts/AppearanceContext";

export type Colors = {
  /** The accent of styles/new-look.css (--n-primary). */
  accent: string;
  in: string;
  out: string;
  compared: string;
  ink: string;
  muted: string;
  grid: string;
  good: string;
  bad: string;
  idle: string;
  /** A hover panel drawn by the chart library itself (nivo). */
  tooltip: string;
};

const COLORS: Record<"light" | "dark", Colors> = {
  light: {
    accent: "rgb(58, 95, 192)",
    in: "#3a5fc0",
    out: "#c4621c",
    compared: "#8a93a3",
    ink: "rgb(39, 49, 66)",
    muted: "rgb(86, 97, 115)",
    grid: "rgba(15, 23, 42, 0.08)",
    good: "rgb(42, 125, 93)",
    bad: "rgb(181, 71, 60)",
    idle: "rgba(15, 23, 42, 0.1)",
    tooltip: "rgb(255, 255, 255)",
  },
  dark: {
    accent: "rgb(155, 188, 243)",
    in: "#5b8def",
    out: "#dd7f30",
    compared: "#7c8597",
    ink: "rgb(221, 226, 234)",
    muted: "rgb(163, 172, 186)",
    grid: "rgba(255, 255, 255, 0.08)",
    good: "rgb(122, 207, 164)",
    bad: "rgb(238, 154, 146)",
    idle: "rgba(255, 255, 255, 0.1)",
    tooltip: "rgb(22, 27, 37)",
  },
};

export function useChartColors(): Colors {
  return COLORS[useAppearance().resolvedTheme];
}

// Colours for charts with several series (categories, tags), per theme.
// No red or green: in this app they mean money out / over and money in.
const SERIES_COLORS = {
  light: ["#3a5fc0", "#c4621c", "#7a5bb5", "#2f8a9c", "#a8862c", "#a3507f", "#5a6b8c", "#8a93a3"],
  dark: ["#5b8def", "#dd7f30", "#a48be0", "#5bb3c4", "#cfae4f", "#cf7fae", "#8fa0c2", "#7c8597"],
};

export function useSeriesColors(): string[] {
  return SERIES_COLORS[useAppearance().resolvedTheme];
}
