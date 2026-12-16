import type { PlayerDoc, PlayerGame } from "@cbb/shared/api-types";
import { fmt1, fmtGameDate, fmtOrdinal, fmtPct } from "@cbb/shared/format";
import { EMPTY_LINE, type LivePlayer, type Side, type StatLine } from "@cbb/shared/live";
import { Dialog, DialogContent, DialogTitle } from "@cbb/shared/ui/dialog";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@cbb/shared/ui/sheet";
import { cn } from "@cbb/shared/utils";
import { useQuery } from "@tanstack/react-query";
import { ExternalLink } from "lucide-react";
import { useState } from "react";
import { doubleCount, foulTrouble, periodShort } from "@/lib/derive";
import { displayName, type GameModel, useGame } from "@/lib/game-model";
import { playText } from "@/lib/plays";
import { careerQuery, playerQuery, seasonHighs, siteUrl } from "@/lib/season-data";
import { teamAccent } from "@/lib/team-color";

export function PlayerCard({
  card,
  onClose,
}: {
  card: { side: Side; id: string } | null;
  onClose: () => void;
}) {
  const g = useGame();
  const player = card ? g.player(card.side, card.id) : undefined;
  return (
    <Sheet open={!!player} onOpenChange={(open) => !open && onClose()}>
      <SheetContent side="right" className="w-full gap-0 overflow-y-auto p-0 sm:max-w-xl">
        {card && player ? <Card g={g} side={card.side} player={player} /> : null}
      </SheetContent>
    </Sheet>
  );
}

const CLASS_NAMES: Record<string, string> = {
  FR: "Freshman",
  SO: "Sophomore",
  JR: "Junior",
  SR: "Senior",
  GR: "Graduate",
};

function Card({ g, side, player }: { g: GameModel; side: Side; player: LivePlayer }) {
  const team = g.s.teams[side];
  const r2 = g.season$[side].roster.get(player.id);
  const r2Id = r2?.player_id ?? null;
  const doc = useQuery(playerQuery(g.sport, g.season, r2Id));
  const career = useQuery(careerQuery(g.sport, r2Id));
  const line = g.s.live.players[player.id] ?? EMPTY_LINE;
  const onFloor = g.floor?.[side].has(player.id);
  const foul = foulTrouble(g.program, g.s.live.period, line.pf);
  const headshot = player.headshot ?? doc.data?.player.headshot ?? null;
  const cls = player.classYear
    ? `${player.redshirt ? "R-" : ""}${CLASS_NAMES[player.classYear]}`
    : r2?.class;
  const bio = [
    player.position || r2?.position,
    cls,
    r2?.height ?? doc.data?.player.height,
    doc.data?.player.weight ? `${doc.data.player.weight}` : null,
    player.hometown,
  ].filter(Boolean);

  return (
    <>
      <SheetHeader
        className="flex-row items-center gap-4 border-b p-4"
        style={{ borderTop: `4px solid ${teamAccent(team.primaryColor, team.secondaryColor)}` }}
      >
        {headshot ? (
          <Headshot src={headshot} name={displayName(player)} />
        ) : (
          <div className="grid size-28 shrink-0 place-items-center rounded-md bg-surface font-mono text-3xl text-muted-foreground sm:size-32">
            {player.jersey || "–"}
          </div>
        )}
        <div className="min-w-0">
          <SheetTitle className="text-xl">
            {player.jersey ? (
              <span className="mr-2 font-mono text-muted-foreground">#{player.jersey}</span>
            ) : null}
            {displayName(player)}
          </SheetTitle>
          <SheetDescription className="text-sm">
            {team.name}
            {bio.length ? ` · ${bio.join(" · ")}` : ""}
          </SheetDescription>
          <div className="mt-1.5 flex flex-wrap gap-1.5 text-xs">
            {onFloor ? (
              <Pill tone="good">On the floor</Pill>
            ) : g.floor ? (
              <Pill>On the bench</Pill>
            ) : null}
            {foul !== "ok" ? (
              <Pill tone="bad">{foul === "out" ? "Fouled out" : `${line.pf} fouls`}</Pill>
            ) : null}
            {doubleCount(line) >= 2 ? (
              <Pill tone="good">{doubleCount(line) >= 3 ? "Triple-double" : "Double-double"}</Pill>
            ) : null}
          </div>
          {r2Id !== null ? (
            <a
              href={siteUrl(g.sport, g.season, "players", r2Id)}
              target="_blank"
              rel="noreferrer"
              className="mt-2 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground hover:underline"
            >
              Full profile on cbb.gurleen.net
              <ExternalLink className="size-3" aria-hidden />
            </a>
          ) : null}
        </div>
      </SheetHeader>

      <div className="space-y-5 p-4">
        <Tonight line={line} />
        <Callouts line={line} doc={doc.data} />
        {r2Id === null ? (
          <p className="text-sm text-muted-foreground">No season stats for this player.</p>
        ) : doc.isLoading ? (
          <p className="text-sm text-muted-foreground">Loading season data…</p>
        ) : doc.data ? (
          <>
            <VsSeason line={line} doc={doc.data} />
            <RecentGames games={doc.data.games} />
          </>
        ) : null}
        <TonightPlays g={g} side={side} player={player} />
        {career.data && career.data.seasons.length > 1 ? (
          <section>
            <H>Career</H>
            <table className="w-full text-sm">
              <thead>
                <tr className="text-xs text-muted-foreground">
                  <th className="py-1 text-left font-medium">Season</th>
                  <th className="text-left font-medium">Team</th>
                  <th className="text-right font-medium">G</th>
                  <th className="text-right font-medium">PPG</th>
                  <th className="text-right font-medium">RPG</th>
                  <th className="text-right font-medium">APG</th>
                  <th className="text-right font-medium">FG%</th>
                </tr>
              </thead>
              <tbody className="font-mono">
                {career.data.seasons.map((c) => (
                  <tr key={`${c.season}-${c.team_id}`} className="border-t border-border/60">
                    <td className="py-1 font-sans">
                      {r2Id !== null ? (
                        <a
                          href={siteUrl(g.sport, c.season, "players", r2Id)}
                          target="_blank"
                          rel="noreferrer"
                          className="hover:underline"
                        >
                          {c.label}
                        </a>
                      ) : (
                        c.label
                      )}
                    </td>
                    <td className="font-sans">{c.team}</td>
                    <td className="text-right">{c.g}</td>
                    <td className="text-right">{fmt1(c.ppg)}</td>
                    <td className="text-right">{fmt1(c.rpg)}</td>
                    <td className="text-right">{fmt1(c.apg)}</td>
                    <td className="text-right">{fmtPct(c.fg_pct)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ) : null}
      </div>
    </>
  );
}

/** The player's photo; click for a large view. */
function Headshot({ src, name }: { src: string; name: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="shrink-0 cursor-zoom-in overflow-hidden rounded-md bg-surface"
        title="View larger"
      >
        <img src={src} alt={name} className="size-28 object-cover object-top sm:size-32" />
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="w-auto max-w-[min(92vw,760px)] gap-2 p-2 sm:max-w-[min(92vw,760px)]">
          <DialogTitle className="px-1 pt-1 pr-8 text-sm">{name}</DialogTitle>
          <img
            src={src}
            alt={name}
            className="max-h-[80vh] w-full rounded-md bg-surface object-contain"
          />
        </DialogContent>
      </Dialog>
    </>
  );
}

function H({ children }: { children: string }) {
  return (
    <h3 className="mb-1.5 text-xs font-medium tracking-wide text-muted-foreground uppercase">
      {children}
    </h3>
  );
}

function Pill({ children, tone }: { children: string; tone?: "good" | "bad" }) {
  return (
    <span
      className={cn(
        "rounded-sm px-1.5 py-0.5 font-medium",
        tone === "good" && "bg-positive/15 text-positive",
        tone === "bad" && "bg-negative/15 text-negative",
        !tone && "bg-surface-hover text-muted-foreground",
      )}
    >
      {children}
    </span>
  );
}

function Tonight({ line }: { line: StatLine }) {
  const big = [
    { label: "PTS", v: line.pts },
    { label: "REB", v: line.reb },
    { label: "AST", v: line.ast },
  ];
  const small = [
    { label: "MIN", v: line.min },
    { label: "FG", v: `${line.fgm}-${line.fga}` },
    { label: "3PT", v: `${line.tpm}-${line.tpa}` },
    { label: "FT", v: `${line.ftm}-${line.fta}` },
    { label: "STL", v: line.stl },
    { label: "BLK", v: line.blk },
    { label: "TO", v: line.to },
    { label: "PF", v: line.pf },
  ];
  return (
    <section>
      <H>Tonight</H>
      <div className="grid grid-cols-3 gap-2">
        {big.map((s) => (
          <div key={s.label} className="rounded-md border bg-surface px-3 py-2">
            <div className="text-xs text-muted-foreground">{s.label}</div>
            <div className="font-mono text-3xl font-semibold">{s.v}</div>
          </div>
        ))}
      </div>
      <dl className="mt-2 grid grid-cols-4 gap-x-3 gap-y-1 text-sm sm:grid-cols-8">
        {small.map((s) => (
          <div key={s.label}>
            <dt className="text-xs text-muted-foreground">{s.label}</dt>
            <dd className="font-mono">{s.v}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** Things worth saying on air: season highs reached or close, double-double watch. */
function Callouts({ line, doc }: { line: StatLine; doc: PlayerDoc | undefined }) {
  const notes: string[] = [];
  const highs = doc ? seasonHighs(doc.games) : null;
  if (highs) {
    const checks: [keyof typeof highs, number, string][] = [
      ["pts", line.pts, "points"],
      ["reb", line.reb, "rebounds"],
      ["ast", line.ast, "assists"],
      ["fg3m", line.tpm, "3-pointers"],
    ];
    for (const [k, v, label] of checks) {
      const high = highs[k];
      if (v === 0 || high === 0) continue;
      if (v > high) notes.push(`New season high in ${label} (was ${high})`);
      else if (v === high) notes.push(`Ties season high in ${label} (${high})`);
      else if (k === "pts" && high - v <= 4)
        notes.push(`${high - v} points from season high (${high})`);
    }
  }
  const tens = [line.pts, line.reb, line.ast].filter((v) => v >= 10).length;
  if (tens === 1) {
    const near = [
      ["points", line.pts],
      ["rebounds", line.reb],
      ["assists", line.ast],
    ].filter(([, v]) => Number(v) >= 7 && Number(v) < 10) as [string, number][];
    for (const [label, v] of near) notes.push(`${10 - v} ${label} from a double-double`);
  }
  if (!notes.length) return null;
  return (
    <ul className="space-y-1 rounded-md border border-primary/40 bg-primary/10 px-3 py-2 text-sm">
      {notes.map((n) => (
        <li key={n}>{n}</li>
      ))}
    </ul>
  );
}

function VsSeason({ line, doc }: { line: StatLine; doc: PlayerDoc }) {
  const avg = doc.line;
  const highs = seasonHighs(doc.games);
  const rate = (m: number, a: number) => (a > 0 ? m / a : null);
  const rows: { label: string; tonight: string; season: string; high?: number; rank?: number }[] = [
    {
      label: "Points",
      tonight: String(line.pts),
      season: fmt1(avg.ppg),
      high: highs?.pts,
      rank: doc.ranks.ppg,
    },
    {
      label: "Rebounds",
      tonight: String(line.reb),
      season: fmt1(avg.rpg),
      high: highs?.reb,
      rank: doc.ranks.rpg,
    },
    {
      label: "Assists",
      tonight: String(line.ast),
      season: fmt1(avg.apg),
      high: highs?.ast,
      rank: doc.ranks.apg,
    },
    {
      label: "3PM",
      tonight: String(line.tpm),
      season: fmt1(avg.fg3m != null && avg.g ? avg.fg3m / avg.g : null),
      high: highs?.fg3m,
    },
    {
      label: "Steals",
      tonight: String(line.stl),
      season: fmt1(avg.spg),
      high: highs?.stl,
      rank: doc.ranks.spg,
    },
    {
      label: "Blocks",
      tonight: String(line.blk),
      season: fmt1(avg.bpg),
      high: highs?.blk,
      rank: doc.ranks.bpg,
    },
    {
      label: "FG%",
      tonight: fmtPct(rate(line.fgm, line.fga)),
      season: fmtPct(avg.fg_pct),
      rank: doc.ranks.fg_pct,
    },
    {
      label: "3P%",
      tonight: fmtPct(rate(line.tpm, line.tpa)),
      season: fmtPct(avg.fg3_pct),
      rank: doc.ranks.fg3_pct,
    },
    {
      label: "FT%",
      tonight: fmtPct(rate(line.ftm, line.fta)),
      season: fmtPct(avg.ft_pct),
      rank: doc.ranks.ft_pct,
    },
    { label: "Minutes", tonight: String(line.min), season: fmt1(avg.mpg), rank: doc.ranks.mpg },
  ];
  return (
    <section>
      <H>{`Tonight vs ${doc.season_label}`}</H>
      <table className="w-full text-sm">
        <thead>
          <tr className="text-xs text-muted-foreground">
            <th className="py-1 text-left font-medium" />
            <th className="text-right font-medium">Tonight</th>
            <th className="text-right font-medium">Season</th>
            <th className="text-right font-medium">High</th>
            <th
              className="text-right font-medium"
              title={`Among ${doc.field} qualified D-I players`}
            >
              D-I rank
            </th>
          </tr>
        </thead>
        <tbody className="font-mono">
          {rows.map((r) => (
            <tr key={r.label} className="border-t border-border/60">
              <td className="py-1 font-sans text-muted-foreground">{r.label}</td>
              <td className="text-right font-semibold">{r.tonight}</td>
              <td className="text-right">{r.season}</td>
              <td className="text-right text-muted-foreground">{r.high ?? ""}</td>
              <td className="text-right text-muted-foreground">
                {r.rank && doc.qualified ? fmtOrdinal(r.rank) : ""}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-1 text-xs text-muted-foreground">
        {avg.g} games, {avg.gs} starts{doc.qualified ? "" : " · not enough minutes for D-I ranks"}
      </p>
    </section>
  );
}

function RecentGames({ games }: { games: PlayerGame[] }) {
  const last = games.slice(-5).reverse();
  if (!last.length) return null;
  return (
    <section>
      <H>Last 5 games</H>
      <table className="w-full text-sm">
        <thead>
          <tr className="text-xs text-muted-foreground">
            <th className="py-1 text-left font-medium">Date</th>
            <th className="text-left font-medium">Opp</th>
            <th className="text-right font-medium">PTS</th>
            <th className="text-right font-medium">REB</th>
            <th className="text-right font-medium">AST</th>
            <th className="text-right font-medium">FG</th>
            <th className="text-right font-medium">MIN</th>
          </tr>
        </thead>
        <tbody className="font-mono">
          {last.map((x) => (
            <tr key={x.game_id} className="border-t border-border/60">
              <td className="py-1 font-sans text-muted-foreground">{fmtGameDate(x.date)}</td>
              <td className="font-sans">
                <span
                  className={cn(
                    "mr-1 text-xs",
                    x.result === "W" ? "text-positive" : "text-negative",
                  )}
                >
                  {x.result}
                </span>
                {x.site === "away" ? "@" : ""}
                {x.opponent.abbreviation ?? x.opponent.name}
              </td>
              <td className="text-right font-semibold">{x.pts ?? "–"}</td>
              <td className="text-right">{x.trb ?? "–"}</td>
              <td className="text-right">{x.ast ?? "–"}</td>
              <td className="text-right">
                {x.fgm ?? 0}-{x.fga ?? 0}
              </td>
              <td className="text-right text-muted-foreground">{x.min ?? "–"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function TonightPlays({ g, side, player }: { g: GameModel; side: Side; player: LivePlayer }) {
  if (!player.jersey) return null;
  const plays = g.s.plays
    .filter((p) => p.side === side && p.uni === player.jersey && p.action !== "SUB")
    .reverse();
  if (!plays.length) return null;
  return (
    <section>
      <H>Plays tonight</H>
      <ol className="max-h-64 space-y-0.5 overflow-y-auto text-sm">
        {plays.map((p, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: plays have no id; the list only grows
          <li key={i} className="flex gap-2">
            <span className="w-16 shrink-0 font-mono text-xs leading-5 text-muted-foreground">
              {periodShort(g.program, Math.max(1, p.period))} {p.time}
            </span>
            <span className={cn(p.score && "font-medium")}>{playText(g, p)}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
