import type { Side } from "@cbb/shared/live";
import { cn } from "@cbb/shared/utils";
import { useMemo, useState } from "react";
import { FORMAT, formatSpan, gameLengthMs, periodLabel, periodShort } from "@/lib/derive";
import { useGame } from "@/lib/game-model";
import { playText } from "@/lib/plays";
import { teamAccent } from "@/lib/team-color";

type Tag = { kind: "lead" | "tie" | "run"; text: string; side?: Side };

/** The whole game: a margin chart, then every play by period with runs and lead changes marked. */
export function PlayByPlay() {
  const g = useGame();
  const { s } = g;
  const [period, setPeriod] = useState<number | null>(null);
  const [scoringOnly, setScoringOnly] = useState(false);
  const [team, setTeam] = useState<Side | null>(null);
  const [subs, setSubs] = useState(false);

  const tags = useMemo(() => {
    const out = new Map<number, Tag[]>();
    const add = (i: number | null, t: Tag) => {
      if (i === null) return;
      out.set(i, [...(out.get(i) ?? []), t]);
    };
    g.timeline.forEach((e, i) => {
      if (g.flow.leadChangeAt.has(i))
        add(e.playIndex, {
          kind: "lead",
          text: `${s.teams[e.side].abbreviation} take the lead`,
          side: e.side,
        });
      if (g.flow.tieAt.has(i)) add(e.playIndex, { kind: "tie", text: "Tied" });
    });
    for (const r of g.runs) {
      add(g.timeline[r.end].playIndex, {
        kind: "run",
        text: `${r.for}-0 ${s.teams[r.side].abbreviation} run${r.spanMs > 0 ? ` over ${formatSpan(r.spanMs)}` : ""}`,
        side: r.side,
      });
    }
    return out;
  }, [g.timeline, g.flow, g.runs, s.teams]);

  const periods = Math.max(s.live.period, ...s.plays.map((p) => p.period), 1);
  const rows = s.plays
    .map((p, i) => ({ p, i }))
    .filter(
      ({ p }) =>
        (period === null || p.period === period) &&
        (!scoringOnly || p.score) &&
        (!team || p.side === team) &&
        (subs || p.action !== "SUB"),
    )
    .reverse();
  const groups = new Map<number, typeof rows>();
  for (const r of rows) groups.set(r.p.period, [...(groups.get(r.p.period) ?? []), r]);

  return (
    <div className="grid gap-4">
      <MarginChart />
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Seg
          value={period === null ? "all" : String(period)}
          onChange={(v) => setPeriod(v === "all" ? null : Number(v))}
          options={[
            { value: "all", label: "All" },
            ...Array.from({ length: periods }, (_, i) => ({
              value: String(i + 1),
              label: periodShort(g.program, i + 1),
            })),
          ]}
          label="Period"
        />
        <Seg
          value={team ?? "both"}
          onChange={(v) => setTeam(v === "both" ? null : (v as Side))}
          options={[
            { value: "both", label: "Both" },
            { value: "away", label: s.teams.away.abbreviation },
            { value: "home", label: s.teams.home.abbreviation },
          ]}
          label="Team"
        />
        <label className="inline-flex items-center gap-1.5">
          <input
            type="checkbox"
            checked={scoringOnly}
            onChange={(e) => setScoringOnly(e.target.checked)}
          />
          Scoring only
        </label>
        <label className="inline-flex items-center gap-1.5">
          <input type="checkbox" checked={subs} onChange={(e) => setSubs(e.target.checked)} />
          Substitutions
        </label>
      </div>
      {s.plays.length === 0 ? (
        <p className="text-muted-foreground">
          No play-by-play yet. It appears when StatCrew is connected.
        </p>
      ) : (
        <div className="grid gap-4">
          {[...groups.entries()].map(([p, list]) => (
            <section
              key={p}
              aria-label={periodLabel(g.program, Math.max(1, p))}
              className="rounded-lg border"
            >
              <h2 className="flex items-baseline gap-3 border-b px-3 py-2 font-semibold">
                {periodLabel(g.program, Math.max(1, p))}
                <span className="font-mono text-sm font-normal text-muted-foreground">
                  {s.teams.away.abbreviation} {g.lines.away[p - 1] ?? 0} ·{" "}
                  {s.teams.home.abbreviation} {g.lines.home[p - 1] ?? 0}
                </span>
              </h2>
              <ol className="divide-y divide-border/60 text-sm">
                {list.map(({ p: play, i }) => {
                  const t = play.side ? s.teams[play.side] : null;
                  const playTags = tags.get(i) ?? [];
                  return (
                    <li
                      key={i}
                      className={cn(
                        "grid grid-cols-[3.25rem_3rem_minmax(0,1fr)_auto] items-start gap-2 px-3 py-1.5",
                        play.action === "SUB" && "text-muted-foreground",
                        playTags.some((x) => x.kind === "run") && "bg-primary/5",
                      )}
                    >
                      <span className="font-mono text-xs leading-5 text-muted-foreground">
                        {play.time}
                      </span>
                      <span className="inline-flex items-center gap-1.5 text-xs leading-5 font-semibold">
                        <span
                          className="size-2 rounded-full"
                          style={{
                            background: t
                              ? teamAccent(t.primaryColor, t.secondaryColor)
                              : "var(--border)",
                          }}
                          aria-hidden
                        />
                        {t?.abbreviation ?? ""}
                      </span>
                      <span className={cn(play.score && "font-medium")}>
                        {playText(g, play)}
                        {playTags.map((tag) => (
                          <span
                            key={tag.kind + tag.text}
                            className={cn(
                              "ml-2 inline-block rounded-sm px-1.5 text-xs font-medium",
                              tag.kind === "run" && "bg-primary/15 text-primary",
                              tag.kind === "lead" && "bg-warn/15 text-warn",
                              tag.kind === "tie" && "bg-surface-hover text-muted-foreground",
                            )}
                          >
                            {tag.text}
                          </span>
                        ))}
                      </span>
                      <span className="font-mono text-xs leading-5">
                        {play.score ? `${play.score.away}-${play.score.home}` : ""}
                      </span>
                    </li>
                  );
                })}
              </ol>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

function Seg({
  value,
  onChange,
  options,
  label,
}: {
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
  label: string;
}) {
  return (
    <fieldset aria-label={label} className="inline-flex rounded-md border bg-surface p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            "rounded-sm px-2 py-0.5",
            value === o.value
              ? "bg-background font-medium shadow-sm"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          {o.label}
        </button>
      ))}
    </fieldset>
  );
}

/** Home lead above the line, away lead below, over game time. */
function MarginChart() {
  const g = useGame();
  const { s, timeline } = g;
  if (!timeline.length) return null;
  const periods = Math.max(FORMAT[g.program].periods, s.live.period);
  const total = gameLengthMs(g.program, periods);
  const W = 1000;
  const H = 160;
  const maxM = Math.max(5, ...timeline.map((e) => Math.abs(e.score.home - e.score.away)));
  const x = (at: number) => (at / total) * W;
  const y = (m: number) => H / 2 - (m / maxM) * (H / 2 - 8);
  // Step line: the margin holds until the next basket.
  let d = `M0,${y(0)}`;
  let last = 0;
  for (const e of timeline) {
    d += ` H${x(e.at).toFixed(1)} V${y(e.score.home - e.score.away).toFixed(1)}`;
    last = e.at;
  }
  const end = Math.max(last, g.timeline.at(-1)?.at ?? 0);
  d += ` H${x(end).toFixed(1)}`;
  const area = `${d} V${y(0)} Z`;
  const boundaries = Array.from({ length: periods - 1 }, (_, i) => gameLengthMs(g.program, i + 1));
  const away = s.teams.away;
  const home = s.teams.home;

  return (
    <figure className="rounded-lg border p-3">
      <figcaption className="mb-2 flex items-center justify-between text-xs text-muted-foreground">
        <span>Margin</span>
        <span>
          {home.abbreviation} ahead above the line · {away.abbreviation} ahead below · largest{" "}
          {Math.max(g.flow.largestLead.home?.margin ?? 0, g.flow.largestLead.away?.margin ?? 0)}
        </span>
      </figcaption>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        className="h-32 w-full md:h-40"
        role="img"
        aria-label="Score margin over the game"
      >
        <defs>
          <clipPath id="above">
            <rect x="0" y="0" width={W} height={H / 2} />
          </clipPath>
          <clipPath id="below">
            <rect x="0" y={H / 2} width={W} height={H / 2} />
          </clipPath>
        </defs>
        {boundaries.map((b) => (
          <line
            key={b}
            x1={x(b)}
            x2={x(b)}
            y1={0}
            y2={H}
            stroke="var(--border)"
            strokeDasharray="3 3"
            vectorEffect="non-scaling-stroke"
          />
        ))}
        <line
          x1={0}
          x2={W}
          y1={H / 2}
          y2={H / 2}
          stroke="var(--border)"
          vectorEffect="non-scaling-stroke"
        />
        <path
          d={area}
          clipPath="url(#above)"
          fill={teamAccent(home.primaryColor, home.secondaryColor)}
          opacity={0.35}
        />
        <path
          d={area}
          clipPath="url(#below)"
          fill={teamAccent(away.primaryColor, away.secondaryColor)}
          opacity={0.35}
        />
        <path
          d={d}
          fill="none"
          stroke="var(--foreground)"
          strokeWidth={1.5}
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      <div className="mt-1 flex justify-between font-mono text-xs text-muted-foreground">
        {Array.from({ length: periods }, (_, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: periods are positional
          <span key={i} className="flex-1 text-center">
            {periodShort(g.program, i + 1)}
          </span>
        ))}
      </div>
    </figure>
  );
}
