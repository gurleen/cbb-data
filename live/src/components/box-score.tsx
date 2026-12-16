import { EMPTY_LINE, type LivePlayer, type Side, type StatLine } from "@cbb/shared/live";
import { TeamLogo } from "@cbb/shared/team-logo";
import { cn } from "@cbb/shared/utils";
import { ArrowDown, ArrowUp, ExternalLink } from "lucide-react";
import { doubleCount, type FoulLevel, foulTrouble, pct } from "@/lib/derive";
import { displayName, type GameModel, useGame } from "@/lib/game-model";
import { seasonHighs, siteUrl } from "@/lib/season-data";
import { teamAccent } from "@/lib/team-color";
import { useFlash } from "./scoreboard";

interface Row {
  player: LivePlayer;
  line: StatLine;
  starter: boolean;
  played: boolean;
}

/** Starters in their order, then the bench by minutes; players with no line yet sit at the bottom. */
export function boxRows(g: GameModel, side: Side): Row[] {
  const team = g.s.teams[side];
  const starters = g.s.live.starters[side];
  const rows = team.players.map((player) => {
    const line = g.s.live.players[player.id];
    return {
      player,
      line: line ?? EMPTY_LINE,
      starter: starters.includes(player.id),
      played:
        !!line &&
        (line.min > 0 || line.pts + line.reb + line.ast + line.pf + line.fga + line.to > 0),
    };
  });
  const rank = (r: Row) => (r.starter ? 0 : r.played ? 1 : 2);
  return rows.sort(
    (a, b) =>
      rank(a) - rank(b) ||
      (a.starter && b.starter
        ? starters.indexOf(a.player.id) - starters.indexOf(b.player.id)
        : 0) ||
      b.line.min - a.line.min ||
      b.line.pts - a.line.pts ||
      Number(a.player.jersey || 99) - Number(b.player.jersey || 99),
  );
}

export type SortKey =
  "name" | "min" | "pts" | "avg" | "reb" | "ast" | "fg" | "tp" | "ft" | "stl" | "blk" | "to" | "pf";

/** `base` is the order with no column picked: starters first, or whoever's on the floor first. */
export interface BoxSort {
  base: "starters" | "floor";
  key: SortKey | null;
  dir: "asc" | "desc";
}
export const DEFAULT_SORT: BoxSort = { base: "starters", key: null, dir: "desc" };

/** Click a column: high to low, then low to high, then back to the base order. Names go A-Z first. */
export function nextSort(sort: BoxSort, key: SortKey): BoxSort {
  const first = key === "name" ? "asc" : "desc";
  if (sort.key !== key) return { ...sort, key, dir: first };
  if (sort.dir === first) return { ...sort, dir: first === "asc" ? "desc" : "asc" };
  return { ...sort, key: null };
}

function sortValue(r: Row, key: SortKey, ppg: number | null): number | string {
  const l = r.line;
  switch (key) {
    case "name":
      return r.player.lastName.toLowerCase();
    case "avg":
      return ppg ?? -1;
    case "fg":
      return l.fgm * 1000 + l.fga;
    case "tp":
      return l.tpm * 1000 + l.tpa;
    case "ft":
      return l.ftm * 1000 + l.fta;
    default:
      return l[key];
  }
}

/** `rows` (already in starters order) in `sort` order; ties keep the starters order. */
export function sortRows(
  rows: Row[],
  sort: BoxSort,
  onFloor: (id: string) => boolean,
  ppg: (id: string) => number | null,
): Row[] {
  const out = rows.map((r, i) => ({ r, i }));
  out.sort((a, b) => {
    if (sort.key) {
      const va = sortValue(a.r, sort.key, ppg(a.r.player.id));
      const vb = sortValue(b.r, sort.key, ppg(b.r.player.id));
      if (va !== vb) return (va < vb ? -1 : 1) * (sort.dir === "asc" ? 1 : -1);
    } else if (sort.base === "floor") {
      const fa = onFloor(a.r.player.id) ? 0 : 1;
      const fb = onFloor(b.r.player.id) ? 0 : 1;
      if (fa !== fb) return fa - fb;
    }
    return a.i - b.i;
  });
  return out.map((x) => x.r);
}

/** What changes when a player's line does: the row flashes on it. */
const lineKey = (l: StatLine) =>
  [l.pts, l.reb, l.ast, l.fga, l.fta, l.stl, l.blk, l.to, l.pf].join(",");

const COLUMNS: { key: SortKey; label: string; title?: string; className?: string }[] = [
  { key: "min", label: "MIN" },
  { key: "pts", label: "PTS", className: "text-foreground" },
  { key: "avg", label: "avg", title: "Season points per game" },
  { key: "reb", label: "REB" },
  { key: "ast", label: "AST" },
  { key: "fg", label: "FG" },
  { key: "tp", label: "3PT" },
  { key: "ft", label: "FT" },
  { key: "stl", label: "STL" },
  { key: "blk", label: "BLK" },
  { key: "to", label: "TO" },
  { key: "pf", label: "PF", className: "pr-3" },
];

const FOUL_CLASS: Record<FoulLevel, string> = {
  ok: "",
  warn: "text-warn font-semibold",
  danger: "bg-negative/15 text-negative font-semibold",
  out: "bg-negative text-white font-semibold",
};

const NUM = "px-1 text-right font-mono tabular-nums 2xl:px-1.5";

export function BoxScore({
  side,
  sort = DEFAULT_SORT,
  onSort,
}: {
  side: Side;
  sort?: BoxSort;
  onSort?: (s: BoxSort) => void;
}) {
  const g = useGame();
  const team = g.s.teams[side];
  const rows = boxRows(g, side);
  const floor = g.floor?.[side];
  const roster = g.season$[side].roster;
  const shown = sortRows(
    rows.filter((r) => r.starter || r.played),
    sort,
    (id) => !!floor?.has(id),
    (id) => roster.get(id)?.ppg ?? null,
  );
  const dnp = rows.filter((r) => !r.starter && !r.played);
  const t = g.s.live.team[side];
  const logo = team.logo ?? g.season$[side].team?.team.logo;
  const teamPage = team.espnId ? siteUrl(g.sport, g.season, "teams", team.espnId) : null;
  /** A heavier line between groups, only while rows are in a group order. */
  const groupOf = (r: Row) =>
    sort.key ? null : sort.base === "floor" ? !!floor?.has(r.player.id) : r.starter;

  return (
    <section aria-label={`${team.name} box score`} className="min-w-0 rounded-lg border">
      <header className="flex items-center gap-2.5 border-b px-3 py-2">
        <span
          className="h-5 w-1 rounded-full"
          style={{ background: teamAccent(team.primaryColor, team.secondaryColor) }}
          aria-hidden
        />
        <TeamLogo src={logo} size={30} />
        <h2 className="truncate font-semibold">
          {teamPage ? (
            <a
              href={teamPage}
              target="_blank"
              rel="noreferrer"
              className="group/link inline-flex items-center gap-1 text-foreground hover:underline"
              title={`${team.name} on cbb.gurleen.net`}
            >
              {team.name}
              <ExternalLink className="size-3.5 text-muted-foreground opacity-0 group-hover/link:opacity-100" />
            </a>
          ) : (
            team.name
          )}
        </h2>
        <span className="ml-auto font-mono text-lg font-semibold">{g.s.live.score[side]}</span>
      </header>
      <div className="scroll-thin overflow-x-auto">
        <table className="w-full min-w-[590px] border-collapse text-sm">
          <thead>
            <tr className="border-b text-xs text-muted-foreground">
              <SortHeader
                k="name"
                sort={sort}
                onSort={onSort}
                className="sticky left-0 z-10 bg-background py-1.5 pr-2 pl-3 text-left"
              >
                Player
              </SortHeader>
              {COLUMNS.map((c) => (
                <SortHeader
                  key={c.key}
                  k={c.key}
                  sort={sort}
                  onSort={onSort}
                  title={c.title}
                  className={cn(NUM, c.className)}
                >
                  {c.label}
                </SortHeader>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((r, i) => (
              <PlayerRow
                key={r.player.id}
                g={g}
                side={side}
                r={r}
                onFloor={!!floor?.has(r.player.id)}
                divider={i > 0 && groupOf(r) !== null && groupOf(r) !== groupOf(shown[i - 1])}
              />
            ))}
            <tr className="h-[var(--row-h)] bg-surface font-medium">
              <td className="sticky left-0 z-10 bg-surface py-1 pr-2 pl-3">Team</td>
              <td className={NUM} />
              <td className={cn(NUM, "text-base font-semibold")}>{t.pts}</td>
              <td className={NUM} />
              <td className={NUM}>{t.reb}</td>
              <td className={NUM}>{t.ast}</td>
              <td className={NUM}>
                {t.fgm}-{t.fga}
              </td>
              <td className={NUM}>
                {t.tpm}-{t.tpa}
              </td>
              <td className={NUM}>
                {t.ftm}-{t.fta}
              </td>
              <td className={NUM}>{t.stl}</td>
              <td className={NUM}>{t.blk}</td>
              <td className={NUM}>{t.to}</td>
              <td className={cn(NUM, "pr-3")}>{t.pf}</td>
            </tr>
            <tr className="text-xs text-muted-foreground">
              <td className="sticky left-0 z-10 bg-background py-1 pr-2 pl-3">Pct</td>
              <td colSpan={5} />
              <td className={NUM}>{pct(t.fgm, t.fga)}</td>
              <td className={NUM}>{pct(t.tpm, t.tpa)}</td>
              <td className={NUM}>{pct(t.ftm, t.fta)}</td>
              <td colSpan={4} />
            </tr>
          </tbody>
        </table>
      </div>
      {dnp.length ? (
        <p className="border-t px-3 py-2 text-xs text-muted-foreground">
          <span className="font-medium">No stats yet: </span>
          {dnp.map((r, i) => (
            <span key={r.player.id}>
              {i > 0 ? ", " : ""}
              <button
                type="button"
                className="hover:text-foreground"
                onClick={() => g.openPlayer(side, r.player.id)}
              >
                {r.player.jersey ? `#${r.player.jersey} ` : ""}
                {r.player.lastName}
              </button>
            </span>
          ))}
        </p>
      ) : null}
    </section>
  );
}

function SortHeader({
  k,
  sort,
  onSort,
  title,
  className,
  children,
}: {
  k: SortKey;
  sort: BoxSort;
  onSort?: (s: BoxSort) => void;
  title?: string;
  className?: string;
  children: string;
}) {
  const active = sort.key === k;
  const Arrow = sort.dir === "asc" ? ArrowUp : ArrowDown;
  return (
    <th
      className={cn("font-medium", active && "text-foreground", className)}
      aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : undefined}
      title={title}
    >
      {onSort ? (
        <button
          type="button"
          onClick={() => onSort(nextSort(sort, k))}
          className={cn(
            "inline-flex items-center gap-0.5 hover:text-foreground",
            k !== "name" && "flex-row-reverse",
          )}
        >
          {children}
          {active ? <Arrow className="size-3" aria-hidden /> : null}
        </button>
      ) : (
        children
      )}
    </th>
  );
}

function PlayerRow({
  g,
  side,
  r,
  onFloor,
  divider,
}: {
  g: GameModel;
  side: Side;
  r: Row;
  onFloor: boolean;
  divider: boolean;
}) {
  const r2 = g.season$[side].roster.get(r.player.id);
  const doc = r2 ? g.playerDocs.get(r2.player_id) : undefined;
  const highs = doc ? seasonHighs(doc.games) : null;
  const foul = foulTrouble(g.program, g.s.live.period, r.line.pf);
  const dd = doubleCount(r.line);
  const atHigh = highs && r.line.pts > 0 && r.line.pts >= highs.pts;
  const flash = useFlash(lineKey(r.line));
  return (
    <tr
      className={cn(
        "group h-[var(--row-h)] cursor-pointer border-b border-border/60 hover:bg-surface-hover",
        divider && "border-t-2 border-t-border",
        flash && "row-flash",
      )}
      onClick={() => g.openPlayer(side, r.player.id)}
    >
      <td className="sticky left-0 z-10 bg-background py-1 pr-2 pl-3 group-hover:bg-surface-hover">
        <button
          type="button"
          className="flex max-w-[190px] items-center gap-2 text-left"
          onClick={(e) => {
            e.stopPropagation();
            g.openPlayer(side, r.player.id);
          }}
        >
          <span
            className={cn(
              "size-1.5 shrink-0 rounded-full",
              onFloor ? "bg-positive" : "bg-transparent",
            )}
            title={onFloor ? "On the floor" : undefined}
            aria-hidden
          />
          {onFloor ? <span className="sr-only">On the floor,</span> : null}
          <span className="w-6 shrink-0 text-right font-mono text-xs text-muted-foreground">
            {r.player.jersey}
          </span>
          <span className="truncate font-medium">{displayName(r.player)}</span>
          <span className="shrink-0 text-xs text-muted-foreground">{r.player.position}</span>
          {dd >= 2 ? (
            <Badge title={dd >= 3 ? "Triple-double" : "Double-double"}>
              {dd >= 3 ? "TD" : "DD"}
            </Badge>
          ) : null}
          {atHigh ? <Badge title={`Season high is ${highs.pts}`}>SH</Badge> : null}
        </button>
      </td>
      <td className={cn(NUM, "text-muted-foreground")}>{r.line.min || "–"}</td>
      <td className={cn(NUM, "text-base font-semibold")}>{r.line.pts}</td>
      <td className={cn(NUM, "text-xs text-muted-foreground")}>{r2?.ppg?.toFixed(1) ?? ""}</td>
      <td className={NUM}>{r.line.reb}</td>
      <td className={NUM}>{r.line.ast}</td>
      <td className={NUM}>
        {r.line.fgm}-{r.line.fga}
      </td>
      <td className={NUM}>
        {r.line.tpm}-{r.line.tpa}
      </td>
      <td className={NUM}>
        {r.line.ftm}-{r.line.fta}
      </td>
      <td className={NUM}>{r.line.stl}</td>
      <td className={NUM}>{r.line.blk}</td>
      <td className={NUM}>{r.line.to}</td>
      <td className={cn(NUM, "pr-3")}>
        <span
          className={cn("inline-block min-w-5 rounded-sm px-1 text-center", FOUL_CLASS[foul])}
          title={
            foul === "out"
              ? "Fouled out"
              : foul === "danger"
                ? "4 fouls"
                : foul === "warn"
                  ? "Foul trouble"
                  : undefined
          }
        >
          {r.line.pf}
        </span>
      </td>
    </tr>
  );
}

function Badge({ children, title }: { children: string; title: string }) {
  return (
    <span
      title={title}
      className="shrink-0 rounded-sm bg-primary/15 px-1 text-[10px] leading-4 font-semibold text-primary"
    >
      {children}
    </span>
  );
}
