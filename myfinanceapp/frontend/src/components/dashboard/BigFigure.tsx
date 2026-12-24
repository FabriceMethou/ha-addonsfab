/** A large amount on one line: as big as its box allows, up to `max` pixels. */
export function BigFigure({ text, max, className = "" }: { text: string; max: number; className?: string }) {
  return (
    <div className="[container-type:inline-size]">
      <div className={`font-semibold tabular-nums whitespace-nowrap leading-[1.08] tracking-[-0.045em] ${className}`}
           // A digit is about 0.6 of the type size wide.
           style={{ fontSize: `min(${max}px, ${(100 / (text.length * 0.6)).toFixed(1)}cqw)` }}>
        {text}
      </div>
    </div>
  );
}
