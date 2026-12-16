/**
 * A team color that reads on both themes: the primary when it sits in the middle of the
 * luminance range, else the secondary, else the primary lightened or darkened until it does.
 * (Drexel's navy disappears on the dark theme; a white alternate disappears on the light one.)
 */
const MIN_L = 0.07;
const MAX_L = 0.55;

function parse(hex: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const n = Number.parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function luminance([r, g, b]: [number, number, number]): number {
  const c = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * c(r) + 0.7152 * c(g) + 0.0722 * c(b);
}

const hex = (rgb: number[]) =>
  `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;

export function teamAccent(primary: string | null | undefined, secondary?: string | null): string {
  const p = primary ? parse(primary) : null;
  const s = secondary ? parse(secondary) : null;
  for (const c of [p, s]) {
    if (c && luminance(c) >= MIN_L && luminance(c) <= MAX_L) return hex(c);
  }
  if (!p) return "var(--muted-foreground)";
  const target = luminance(p) < MIN_L ? 255 : 0;
  for (let t = 0.1; t <= 1; t += 0.05) {
    const mixed = p.map((v) => v + (target - v) * t) as [number, number, number];
    const l = luminance(mixed);
    if (l >= MIN_L && l <= MAX_L) return hex(mixed);
  }
  return "var(--muted-foreground)";
}
