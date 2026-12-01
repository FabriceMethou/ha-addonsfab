// The icon and colour of a category, picked in place: icons in groups with a
// search, colours on a bar you move along (the preview follows the cursor,
// a click or a drag keeps it), with quick picks underneath.
import { useMemo, useRef, useState } from "react";
import { Input } from "./shadcn";

/** Emoji by theme, each with words to search by. */
const ICON_GROUPS: { label: string; icons: [string, string][] }[] = [
  {
    label: "Food & drink",
    icons: [
      ["🍔", "burger fastfood"], ["🍕", "pizza"], ["🥖", "bread bakery"], ["🥐", "croissant bakery"],
      ["🛒", "groceries supermarket cart"], ["🥦", "vegetables groceries"], ["🍎", "fruit"],
      ["☕", "coffee cafe"], ["🍺", "beer bar"], ["🍷", "wine bar"], ["🍽️", "restaurant meal"],
      ["🍣", "sushi restaurant"], ["🍰", "cake dessert"], ["🥡", "takeaway"], ["🧃", "drink"],
    ],
  },
  {
    label: "Home",
    icons: [
      ["🏠", "home house rent"], ["🏡", "house"], ["🔑", "key rent"], ["🛋️", "furniture sofa"],
      ["🧹", "cleaning"], ["🧺", "laundry"], ["🔧", "repair maintenance tools"], ["🔨", "diy tools"],
      ["💡", "electricity light"], ["🔌", "electricity power"], ["🚿", "water shower"],
      ["🔥", "heating gas"], ["📶", "internet broadband"], ["📺", "tv"], ["🌿", "garden plants"],
    ],
  },
  {
    label: "Transport & travel",
    icons: [
      ["🚗", "car"], ["⛽", "fuel petrol"], ["🅿️", "parking"], ["🚌", "bus public transport"],
      ["🚆", "train"], ["🚇", "metro subway"], ["🚕", "taxi uber"], ["🚲", "bike"],
      ["🛵", "scooter"], ["✈️", "plane flight"], ["🧳", "luggage travel"], ["🏨", "hotel"],
      ["🏖️", "vacation beach"], ["⛷️", "ski"], ["🗺️", "trip"], ["🛣️", "tolls road"],
    ],
  },
  {
    label: "Money & work",
    icons: [
      ["💰", "money salary"], ["💵", "cash"], ["💶", "euro"], ["💳", "card debt"],
      ["🏦", "bank"], ["📈", "investments growth"], ["📊", "investments chart"],
      ["🪙", "coin gold"], ["🥇", "gold"], ["🐷", "savings piggy"], ["🧾", "receipt bill tax"],
      ["💼", "work job"], ["🏢", "office company"], ["👔", "work clothes"], ["🔄", "transfer"],
      ["🤝", "loan deal"], ["↩️", "refund return"], ["🎯", "goal"],
    ],
  },
  {
    label: "Health & care",
    icons: [
      ["⚕️", "health"], ["🏥", "hospital doctor"], ["💊", "pharmacy medicine"],
      ["🦷", "dentist"], ["👓", "glasses optician"], ["🏋️", "gym sport"], ["🧘", "yoga wellness"],
      ["💆", "wellness spa"], ["💇", "hairdresser"], ["🧴", "personal care"], ["🛡️", "insurance"],
    ],
  },
  {
    label: "Shopping & leisure",
    icons: [
      ["🛍️", "shopping"], ["👗", "clothes"], ["👟", "shoes"], ["📱", "phone mobile"],
      ["💻", "computer electronics"], ["🎧", "audio electronics"], ["🎮", "games"],
      ["🎬", "movies cinema"], ["🎵", "music"], ["📚", "books education"], ["🎨", "hobby art"],
      ["⚽", "sports football"], ["🎾", "tennis sports"], ["🎪", "events"], ["🎟️", "tickets"],
      ["📸", "photo"], ["🎁", "gift"], ["🪴", "plants"],
    ],
  },
  {
    label: "Family & life",
    icons: [
      ["👶", "baby kids"], ["🧸", "toys kids"], ["🎓", "school tuition education"],
      ["✏️", "supplies school"], ["🐕", "dog pet"], ["🐈", "cat pet"], ["💍", "wedding"],
      ["🎂", "birthday"], ["❤️", "love charity"], ["🙏", "donation charity"],
      ["⛪", "church"], ["✈️", "pilot"], ["📝", "admin paperwork"], ["⚖️", "legal"],
    ],
  },
];

export function IconPicker({
  value,
  onChange,
}: {
  value: string;
  onChange: (icon: string) => void;
}) {
  const [search, setSearch] = useState("");
  const groups = useMemo(() => {
    const words = search.trim().toLowerCase();
    if (!words) return ICON_GROUPS;
    const found = ICON_GROUPS.flatMap((g) => g.icons).filter(
      ([icon, tags]) => tags.includes(words) || icon === words,
    );
    return [{ label: `Matching “${search.trim()}”`, icons: found }];
  }, [search]);

  return (
    <div className="space-y-2">
      <Input
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Search: food, car, bank, gift…"
        aria-label="Search icons"
      />
      <div className="max-h-56 overflow-y-auto rounded-lg border border-border p-2 space-y-3">
        {groups.map((group) => (
          <div key={group.label}>
            <p className="text-xs font-medium text-foreground-muted mb-1">
              {group.label}
            </p>
            <div className="flex flex-wrap gap-1">
              {group.icons.map(([icon, tags]) => (
                <button
                  key={`${group.label}-${icon}`}
                  type="button"
                  title={tags}
                  onClick={() => onChange(icon)}
                  className={`w-9 h-9 text-xl rounded-md flex items-center justify-center hover:bg-surface-hover ${
                    value === icon ? "bg-primary/20 ring-2 ring-primary" : ""
                  }`}
                >
                  {icon}
                </button>
              ))}
              {group.icons.length === 0 && (
                <p className="text-sm text-foreground-muted">No icon for that word</p>
              )}
            </div>
          </div>
        ))}
      </div>
      {value && (
        <button
          type="button"
          onClick={() => onChange("")}
          className="text-xs text-foreground-muted underline"
        >
          No icon
        </button>
      )}
    </div>
  );
}

const QUICK_COLORS = [
  "#FF6B6B", "#E17055", "#FDCB6E", "#FFEAA7", "#00B894", "#55EFC4", "#4ECDC4", "#81ECEC",
  "#45B7D1", "#74B9FF", "#6C5CE7", "#A29BFE", "#FD79A8", "#96CEB4", "#636E72", "#DFE6E9",
];

function hslToHex(h: number, s: number, l: number) {
  const a = (s * Math.min(l, 1 - l)) / 1;
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    const c = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(255 * c).toString(16).padStart(2, "0");
  };
  return `#${f(0)}${f(8)}${f(4)}`.toUpperCase();
}

function hexToHsl(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || "");
  if (!m) return [210, 0.7, 0.55];
  const n = parseInt(m[1], 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h =
    max === r ? ((g - b) / d + (g < b ? 6 : 0)) * 60
    : max === g ? ((b - r) / d + 2) * 60
    : ((r - g) / d + 4) * 60;
  return [h, s, l];
}

/** A bar of colours: the preview follows the cursor, a click or a drag keeps it. */
function Bar({
  background,
  position,
  onPick,
  onHover,
  label,
}: {
  background: string;
  position: number;
  onPick: (fraction: number) => void;
  onHover: (fraction: number | null) => void;
  label: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const fraction = (clientX: number) => {
    const box = ref.current!.getBoundingClientRect();
    return Math.min(1, Math.max(0, (clientX - box.left) / box.width));
  };
  return (
    <div
      ref={ref}
      role="slider"
      aria-label={label}
      aria-valuenow={Math.round(position * 100)}
      tabIndex={0}
      className="relative h-8 rounded-md cursor-crosshair touch-none select-none"
      style={{ background }}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        onPick(fraction(e.clientX));
      }}
      onPointerMove={(e) => {
        if (e.buttons) onPick(fraction(e.clientX));
        else onHover(fraction(e.clientX));
      }}
      onPointerLeave={() => onHover(null)}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft") onPick(Math.max(0, position - 0.01));
        if (e.key === "ArrowRight") onPick(Math.min(1, position + 0.01));
      }}
    >
      <span
        className="absolute top-0 h-full w-1.5 -translate-x-1/2 rounded bg-white shadow ring-1 ring-black/40"
        style={{ left: `${position * 100}%` }}
      />
    </div>
  );
}

export function ColorPicker({
  value,
  onChange,
}: {
  value: string;
  onChange: (color: string) => void;
}) {
  const [h, s, l] = hexToHsl(value);
  const [preview, setPreview] = useState<string | null>(null);
  const saturation = Math.max(s, 0.55);
  const hues = Array.from({ length: 13 }, (_, i) => hslToHex(i * 30, saturation, 0.55))
    .join(", ");
  const shades = [0.2, 0.35, 0.5, 0.65, 0.8].map((x) => hslToHex(h, saturation, x)).join(", ");

  return (
    <div className="space-y-2">
      <Bar
        label="Colour"
        background={`linear-gradient(to right, ${hues})`}
        position={h / 360}
        onPick={(f) => onChange(hslToHex(f * 360, saturation, l || 0.55))}
        onHover={(f) => setPreview(f === null ? null : hslToHex(f * 360, saturation, l || 0.55))}
      />
      <Bar
        label="Light or dark"
        background={`linear-gradient(to right, ${shades})`}
        position={(l - 0.2) / 0.6}
        onPick={(f) => onChange(hslToHex(h, saturation, 0.2 + f * 0.6))}
        onHover={(f) => setPreview(f === null ? null : hslToHex(h, saturation, 0.2 + f * 0.6))}
      />
      <div className="flex items-center gap-2">
        <div
          className="w-9 h-9 rounded-md border border-border flex-shrink-0"
          style={{ backgroundColor: preview || value }}
          title={preview ? "Under the cursor" : "Chosen"}
        />
        <span className="text-sm text-foreground-muted w-20">{preview || value}</span>
        <div className="flex flex-wrap gap-1">
          {QUICK_COLORS.map((color) => (
            <button
              key={color}
              type="button"
              aria-label={color}
              onClick={() => onChange(color)}
              className={`w-6 h-6 rounded ${value?.toUpperCase() === color ? "ring-2 ring-foreground ring-offset-1 ring-offset-background" : ""}`}
              style={{ backgroundColor: color }}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
