import type { TeamDocFull, TeamRankStat } from "@cbb/shared/api-types";
import { fmt1, fmtGameDate, fmtOrdinal, fmtPct } from "@cbb/shared/format";
import type { Side, StatLine } from "@cbb/shared/live";
import { TeamLogo } from "@cbb/shared/team-logo";
import { cn } from "@cbb/shared/utils";
import { ExternalLink } from "lucide-react";
import type { ReactNode } from "react";
import { useGame } from "@/lib/game-model";
import { siteUrl } from "@/lib/season-data";
import { teamAccent } from "@/lib/team-color";

type Better = "high" | "low";

interface Row {
  label: string;
  tonight?: (l: StatLine) => string;
  /** Tonight's rate (0-1) for comparing with the season rate. */
  tonightRate?: (l: StatLine) => number | null;
  season?: (t: TeamDocFull) => number | null | undefined;
  fmtSeason?: (v: number | null | undefined) => string;
  rank?: TeamRankStat;
  better?: Better;
}

const rate = (m: number, a: number) => (a > 0 ? m / a : null);

const ROWS: Row[] = [
  {
    label: "Points",
    tonight: (l) => String(l.pts),
    season: (t) => t.per_game?.ppg,
    fmtSeason: fmt1,
    rank: "ppg",
    better: "high",
  },
  {
    label: "FG%",
    tonight: (l) => `${fmtPct(rate(l.fgm, l.fga))} (${l.fgm}-${l.fga})`,
    tonightRate: (l) => rate(l.fgm, l.fga),
    season: (t) => t.shooting?.fg_pct,
    fmtSeason: fmtPct,
    rank: "fg_pct",
    better: "high",
  },
  {
    label: "3P%",
    tonight: (l) => `${fmtPct(rate(l.tpm, l.tpa))} (${l.tpm}-${l.tpa})`,
    tonightRate: (l) => rate(l.tpm, l.tpa),
    season: (t) => t.shooting?.fg3_pct,
    fmtSeason: fmtPct,
    rank: "fg3_pct",
    better: "high",
  },
  {
    label: "FT%",
    tonight: (l) => `${fmtPct(rate(l.ftm, l.fta))} (${l.ftm}-${l.fta})`,
    tonightRate: (l) => rate(l.ftm, l.fta),
    season: (t) => t.shooting?.ft_pct,
    fmtSeason: fmtPct,
    rank: "ft_pct",
    better: "high",
  },
  {
    label: "Rebounds",
    tonight: (l) => String(l.reb),
    season: (t) => t.per_game?.rpg,
    fmtSeason: fmt1,
    rank: "rpg",
    better: "high",
  },
  {
    label: "Assists",
    tonight: (l) => String(l.ast),
    season: (t) => t.per_game?.apg,
    fmtSeason: fmt1,
    rank: "apg",
    better: "high",
  },
  {
    label: "Turnovers",
    tonight: (l) => String(l.to),
    season: (t) => t.per_game?.topg,
    fmtSeason: fmt1,
    rank: "topg",
    better: "low",
  },
  {
    label: "Steals",
    tonight: (l) => String(l.stl),
    season: (t) => t.per_game?.spg,
    fmtSeason: fmt1,
    rank: "spg",
    better: "high",
  },
  {
    label: "Blocks",
    tonight: (l) => String(l.blk),
    season: (t) => t.per_game?.bpg,
    fmtSeason: fmt1,
    rank: "bpg",
    better: "high",
  },
  { label: "Fouls", tonight: (l) => String(l.pf) },
  {
    label: "Opp. points",
    season: (t) => t.per_game?.opp_ppg,
    fmtSeason: fmt1,
    rank: "opp_ppg",
    better: "low",
  },
  {
    label: "Off. rating",
    season: (t) => t.ratings?.ortg,
    fmtSeason: fmt1,
    rank: "ortg",
    better: "high",
  },
  {
    label: "Def. rating",
    season: (t) => t.ratings?.drtg,
    fmtSeason: fmt1,
    rank: "drtg",
    better: "low",
  },
  {
    label: "Net rating",
    season: (t) => t.ratings?.net_rtg,
    fmtSeason: (v) => (v == null ? "—" : `${v > 0 ? "+" : ""}${v.toFixed(1)}`),
    rank: "net_rtg",
    better: "high",
  },
  { label: "Pace", season: (t) => t.ratings?.pace, fmtSeason: fmt1, rank: "pace" },
];

/** Tonight's numbers next to each team's season averages and D-I ranks. */
export function TeamCompare() {
  const g = useGame();
  const { s } = g;
  const sides = ["away", "home"] as const;
  const season = { away: g.season$.away.team, home: g.season$.home.team };

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <section aria-label="Team comparison" className="min-w-0 rounded-lg border">
        <div className="scroll-thin overflow-x-auto">
          <table className="w-full min-w-[560px] text-sm">
            <thead>
              <tr className="border-b text-xs text-muted-foreground">
                <th className="px-3 py-2 text-left font-medium" />
                {sides.map((side) => (
                  <th key={side} colSpan={2} className="px-3 py-2 text-center font-medium">
                    <span className="inline-flex items-center gap-1.5 text-sm text-foreground">
                      <TeamLogo src={s.teams[side].logo ?? season[side]?.team.logo} size={26} />
                      {s.teams[side].abbreviation}
                    </span>
                  </th>
                ))}
              </tr>
              <tr className="border-b text-xs text-muted-foreground">
                <th className="px-3 pb-1.5 text-left font-medium">Stat</th>
                {sides.map((side) => (
                  <SubHeads key={side} />
                ))}
              </tr>
            </thead>
            <tbody>
              {ROWS.map((row) => (
                <tr
                  key={row.label}
                  className="h-[var(--row-h)] border-b border-border/60 last:border-0"
                >
                  <th className="px-3 text-left font-normal text-muted-foreground">{row.label}</th>
                  {sides.map((side) => (
                    <Cells key={side} row={row} line={s.live.team[side]} team={season[side]} />
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="border-t px-3 py-2 text-xs text-muted-foreground">
          Season figures are per game through last night, with the team's rank among{" "}
          {season.away?.rank_field || season.home?.rank_field || "D-I"} D-I teams. Shooting arrows
          compare tonight with the season.
        </p>
      </section>
      <div className="grid content-start gap-4">
        {sides.map((side) => (
          <TeamSeason key={side} side={side} />
        ))}
      </div>
    </div>
  );
}

function SubHeads() {
  return (
    <>
      <th className="px-2 pb-1.5 text-right font-medium">Tonight</th>
      <th className="px-3 pb-1.5 text-right font-medium">Season</th>
    </>
  );
}

function Cells({ row, line, team }: { row: Row; line: StatLine; team: TeamDocFull | undefined }) {
  const seasonVal = team && row.season ? row.season(team) : null;
  const rank = team && row.rank ? team.ranks[row.rank] : undefined;
  const tr = row.tonightRate?.(line) ?? null;
  let arrow: ReactNode = null;
  if (tr !== null && seasonVal != null && Math.abs(tr - seasonVal) >= 0.03) {
    const up = tr > seasonVal;
    const good = row.better === "low" ? !up : up;
    arrow = (
      <span className={cn("ml-1 text-xs", good ? "text-positive" : "text-negative")}>
        <span aria-hidden>{up ? "▲" : "▼"}</span>
        <span className="sr-only">{up ? "above season" : "below season"}</span>
      </span>
    );
  }
  return (
    <>
      <td className="px-2 text-right font-mono whitespace-nowrap">
        {row.tonight ? row.tonight(line) : <span className="text-muted-foreground/50">·</span>}
        {arrow}
      </td>
      <td className="px-3 text-right font-mono whitespace-nowrap text-muted-foreground">
        {row.season ? (row.fmtSeason ?? fmt1)(seasonVal) : ""}
        {rank ? <span className="ml-1.5 text-xs">{fmtOrdinal(rank)}</span> : null}
      </td>
    </>
  );
}

/** Record splits, form, and who carries the scoring. */
function TeamSeason({ side }: { side: Side }) {
  const g = useGame();
  const ctx = g.season$[side];
  const t = g.s.teams[side];
  const doc = ctx.team;
  const recent = (ctx.games?.games ?? [])
    .filter((x) => x.completed)
    .slice(-5)
    .reverse();
  const scorers = [...(doc?.roster ?? [])].sort((a, b) => (b.ppg ?? 0) - (a.ppg ?? 0)).slice(0, 4);

  return (
    <section aria-label={`${t.name} season`} className="rounded-lg border">
      <header className="flex items-center gap-2 border-b px-3 py-2">
        <span
          className="h-5 w-1 rounded-full"
          style={{ background: teamAccent(t.primaryColor, t.secondaryColor) }}
          aria-hidden
        />
        <TeamLogo src={t.logo ?? doc?.team.logo} size={30} />
        <h2 className="font-semibold">{t.name}</h2>
        {t.espnId ? (
          <a
            href={siteUrl(g.sport, g.season, "teams", t.espnId)}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground hover:underline"
          >
            Team page
            <ExternalLink className="size-3" aria-hidden />
          </a>
        ) : null}
        {doc?.record ? (
          <span className="ml-auto text-sm text-muted-foreground">
            {doc.record.wins}-{doc.record.losses} · Home {doc.record.home.wins}-
            {doc.record.home.losses} · Away {doc.record.away.wins}-{doc.record.away.losses}
          </span>
        ) : null}
      </header>
      {ctx.loading ? (
        <p className="px-3 py-3 text-sm text-muted-foreground">Loading season data…</p>
      ) : !doc ? (
        <p className="px-3 py-3 text-sm text-muted-foreground">No season stats for this team.</p>
      ) : (
        <div className="grid gap-3 p-3 sm:grid-cols-2">
          <div>
            <h3 className="mb-1 text-xs font-medium text-muted-foreground uppercase">Last 5</h3>
            <ul className="space-y-0.5 text-sm">
              {recent.map((x) => (
                <li key={x.game_id} className="flex items-center gap-2">
                  <span
                    className={cn(
                      "w-4 rounded-sm text-center text-xs font-semibold",
                      x.result === "W"
                        ? "bg-positive/20 text-positive"
                        : "bg-negative/15 text-negative",
                    )}
                  >
                    {x.result}
                  </span>
                  <span className="w-12 text-xs text-muted-foreground">{fmtGameDate(x.date)}</span>
                  <span className="truncate">
                    {x.site === "away" ? "at " : x.site === "neutral" ? "vs " : ""}
                    {x.opponent.abbreviation ?? x.opponent.name}
                  </span>
                  <span className="ml-auto font-mono text-xs">
                    {x.pts}-{x.opp_pts}
                  </span>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h3 className="mb-1 text-xs font-medium text-muted-foreground uppercase">
              Top scorers
            </h3>
            <ul className="space-y-0.5 text-sm">
              {scorers.map((p) => {
                const live = t.players.find(
                  (x) => g.season$[side].roster.get(x.id)?.player_id === p.player_id,
                );
                return (
                  <li key={p.player_id}>
                    <button
                      type="button"
                      disabled={!live}
                      onClick={() => live && g.openPlayer(side, live.id)}
                      className="flex w-full items-baseline gap-2 text-left enabled:hover:text-primary"
                    >
                      <span className="truncate">{p.name}</span>
                      <span className="ml-auto font-mono text-xs">{fmt1(p.ppg)}</span>
                      <span className="text-xs text-muted-foreground">ppg</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      )}
    </section>
  );
}
