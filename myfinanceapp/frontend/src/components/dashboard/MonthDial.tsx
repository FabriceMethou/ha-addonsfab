/**
 * The month as a dial (2.80.0): one mark per day, today in the text colour,
 * each bill to come a longer mark, each salary a green one, with its name
 * beside it. On a narrow screen the names are left to the list under it.
 */
import { useChartColors } from "../../lib/chartColors";
import { ordinal } from "../../lib/utils";

export interface DialEvent { day: number; name: string; amount: number; kind: "bill" | "income"; late: boolean }

const CX = 380, CY = 350, INNER = 190, DAY = 34;
const LABEL_HEIGHT = 46;
const LONGEST_NAME = 15;

export default function MonthDial({ days, today, events, money, title, figure, note }: {
  days: number; today: number; events: DialEvent[]; money: (amount: number) => string;
  title: string; figure: string; note: string;
}) {
  const chart = useChartColors();
  const at = (day: number, r: number) => {
    const angle = ((day - 1) / days) * 2 * Math.PI - Math.PI / 2;
    return { x: CX + r * Math.cos(angle), y: CY + r * Math.sin(angle), cos: Math.cos(angle), sin: Math.sin(angle) };
  };

  // One mark and one name per day and kind: "Rent +2" for three bills on a day.
  const groups = (["bill", "income"] as const).flatMap((kind) =>
    Array.from({ length: days }, (_, i) => i + 1).flatMap((day) => {
      const here = events.filter((e) => e.kind === kind && e.day === day).sort((a, b) => b.amount - a.amount);
      if (here.length === 0) return [];
      const name = here[0].name.length > LONGEST_NAME ? `${here[0].name.slice(0, LONGEST_NAME - 1).trim()}…` : here[0].name;
      return [{
        kind, day, late: here.some((e) => e.late),
        name: here.length > 1 ? `${name} +${here.length - 1}` : name,
        amount: here.reduce((sum, e) => sum + e.amount, 0),
      }];
    }));
  const largest = Math.max(1, ...groups.filter((g) => g.kind === "bill").map((g) => g.amount));
  const lengthOf = (g: { kind: string; amount: number }) => (g.kind === "income" ? 64 : 42 + 54 * (g.amount / largest));

  const marks = Array.from({ length: days }, (_, i) => i + 1).flatMap((day) => {
    const here = groups.filter((g) => g.day === day);
    const plain = { day, width: 22, shift: 0, length: DAY, colour: day === today ? chart.ink : chart.muted,
                    opacity: day === today ? 1 : day < today ? 0.16 : 0.42 };
    if (here.length === 0) return [plain];
    return here.map((g, i) => ({
      ...plain, length: lengthOf(g), colour: g.kind === "income" ? chart.good : chart.out, opacity: 1,
      // A bill and a salary on one day share its width.
      width: 22 / here.length, shift: here.length === 1 ? 0 : i === 0 ? -5.5 : 5.5,
    }));
  }).map((m) => {
    const from = at(m.day, INNER), to = at(m.day, INNER + m.length);
    const dx = -from.sin * m.shift, dy = from.cos * m.shift;
    return { ...m, x1: from.x + dx, y1: from.y + dy, x2: to.x + dx, y2: to.y + dy };
  });

  // The names, on the left and the right: kept apart from each other, then
  // moved out until no mark is under them.
  const labels = ([1, -1] as const).flatMap((side) => {
    const placed = groups
      .map((g) => ({ ...g, end: at(g.day, INNER + lengthOf(g) + 12) }))
      .filter((g) => (g.end.cos > -0.001 ? 1 : -1) === side)
      .map((g) => ({ ...g, y: g.end.y - 4 }))
      .sort((a, b) => a.y - b.y);
    // Down first, then back up from the bottom of the dial.
    placed.forEach((g, i) => { if (i) g.y = Math.max(g.y, placed[i - 1].y + LABEL_HEIGHT); });
    for (let i = placed.length - 1; i >= 0; i--) {
      placed[i].y = Math.min(placed[i].y, i === placed.length - 1 ? 650 : placed[i + 1].y - LABEL_HEIGHT);
    }
    return placed.map((g) => {
      const reach = marks
        .filter((m) => side * (m.x2 - CX) > 0
          && Math.max(m.y1, m.y2) + 12 > g.y - 16 && Math.min(m.y1, m.y2) - 12 < g.y + 26)
        .map((m) => Math.max(side * (m.x1 - CX), side * (m.x2 - CX)) + 14);
      return {
        ...g, side, x: CX + side * Math.max(side * (g.end.x - CX), ...reach),
        text: `${g.kind === "income" ? "+ " : ""}${money(g.amount)}, ${ordinal(g.day)}${g.late ? ", not seen" : ""}`,
      };
    });
  });

  const top = Math.min(CY - INNER - DAY, ...marks.map((m) => m.y2), ...labels.map((l) => l.y - 18)) - 8;
  const bottom = Math.max(CY + INNER + DAY, ...marks.map((m) => m.y2), ...labels.map((l) => l.y + 26)) + 8;
  // No wider than its names need: a letter is about 9 units.
  const outer = (l: (typeof labels)[number]) => l.x + l.side * 9 * Math.max(l.name.length + 1, l.text.length);
  const left = Math.min(CX - INNER - DAY, ...marks.map((m) => m.x2), ...labels.map(outer)) - 8;
  const right = Math.max(CX + INNER + DAY, ...marks.map((m) => m.x2), ...labels.map(outer)) + 8;
  const marked = new Set(groups.map((g) => g.day));
  const said = groups.map((g) => `${g.name} ${money(g.amount)} on day ${g.day}${g.late ? ", not seen yet" : ""}`).join("; ");

  const dial = (
    <>
      {marks.map((m) => (
        <line key={`${m.day}|${m.shift}`} x1={m.x1} y1={m.y1} x2={m.x2} y2={m.y2}
              stroke={m.colour} strokeOpacity={m.opacity} strokeWidth={m.width} />
      ))}
      {Array.from({ length: days }, (_, i) => i + 1).map((day) => {
        const p = at(day, 165);
        const strong = day === today || marked.has(day);
        return (
          <text key={day} x={p.x} y={p.y + (strong ? 7 : 5)} textAnchor="middle" fontSize={strong ? 20 : 15}
                fontWeight={strong ? 600 : 400} fill={strong ? chart.ink : chart.muted}>{day}</text>
        );
      })}
      <g textAnchor="middle" fill={chart.muted} fontSize={19}>
        <text x={CX} y={300}>{title}</text>
        {/* 230 units fit between the day numbers. */}
        <text x={CX} y={374} fontSize={Math.min(80, 230 / (figure.length * 0.56))} fontWeight={600}
              letterSpacing="-0.04em" fill={chart.ink}>{figure}</text>
        <text x={CX} y={408}>{note}</text>
      </g>
    </>
  );
  return (
    <div role="img"
         aria-label={`${title}: ${figure}, ${note}. Today is day ${today} of ${days}.${said ? ` ${said}.` : ""}`}>
      <svg viewBox={`84 ${CY - 296} 592 592`} aria-hidden="true" className="sm:hidden block w-full h-auto">{dial}</svg>
      <svg viewBox={`${left} ${top} ${right - left} ${bottom - top}`} aria-hidden="true"
           className="hidden sm:block mx-auto w-full max-h-[540px]">
        {dial}
        {labels.map((l) => (
          <g key={`${l.kind}|${l.day}`} textAnchor={l.side === 1 ? "start" : "end"} fontSize={17}>
            <text x={l.x} y={l.y} fontWeight={600} fill={chart.ink}>{l.name}</text>
            <text x={l.x} y={l.y + 20} fill={l.kind === "income" ? chart.good : chart.muted}>
              {l.text}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
}
