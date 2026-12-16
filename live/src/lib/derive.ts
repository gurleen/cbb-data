/**
 * What the broadcast needs that the feed doesn't say outright: game time, runs, droughts, lead
 * changes, team fouls, who is on the floor, foul trouble. Pure functions of a snapshot.
 */
import {
  type LivePlayer,
  type LiveSnapshot,
  type Play,
  remainingAt,
  type Side,
  type Sides,
  type StatLine,
} from "@cbb/shared/live";

export type Program = "mbb" | "wbb";

export const FORMAT = {
  mbb: { periods: 2, periodMs: 20 * 60_000, name: "Half", short: "H" },
  wbb: { periods: 4, periodMs: 10 * 60_000, name: "Qtr", short: "Q" },
} as const;
const OT_MS = 5 * 60_000;

export const other = (side: Side): Side => (side === "away" ? "home" : "away");

export function ordinal(n: number): string {
  const t = n % 100;
  const s =
    t >= 11 && t <= 13
      ? "th"
      : n % 10 === 1
        ? "st"
        : n % 10 === 2
          ? "nd"
          : n % 10 === 3
            ? "rd"
            : "th";
  return `${n}${s}`;
}

/** `1st Half`, `3rd Qtr`, `OT`, `2OT`. */
export function periodLabel(program: Program, period: number): string {
  const f = FORMAT[program];
  if (period <= f.periods) return `${ordinal(period)} ${f.name}`;
  const ot = period - f.periods;
  return ot === 1 ? "OT" : `${ot}OT`;
}

/** Column header for a period in a linescore: `1`, `2`, `OT`, `2OT`. */
export function periodShort(program: Program, period: number): string {
  const f = FORMAT[program];
  if (period <= f.periods) return String(period);
  const ot = period - f.periods;
  return ot === 1 ? "OT" : `${ot}OT`;
}

/** `13:59` from a minute up, `4.3` below it. */
export function formatClock(ms: number): string {
  if (ms >= 60_000) {
    const s = Math.floor(ms / 1000);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  }
  const tenths = Math.floor(ms / 100);
  return `${Math.floor(tenths / 10)}.${tenths % 10}`;
}

/** A span of game time, `5:11`. */
export function formatSpan(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** `19:40` or `0:45.3` to ms; null if it isn't a clock time. */
export function parseClock(text: string): number | null {
  const m = /^\s*(\d{1,2}):(\d{2})(?:\.(\d))?\s*$/.exec(text);
  if (!m) return null;
  return (Number(m[1]) * 60 + Number(m[2])) * 1000 + Number(m[3] ?? 0) * 100;
}

const periodLength = (program: Program, period: number) =>
  period <= FORMAT[program].periods ? FORMAT[program].periodMs : OT_MS;

/** Game time elapsed from the tip to `remainingMs` left in `period`. */
export function playedMs(program: Program, period: number, remainingMs: number): number {
  let played = 0;
  for (let p = 1; p < period; p++) played += periodLength(program, p);
  return played + Math.max(0, periodLength(program, period) - remainingMs);
}

/** Total game time for `periods` periods (for chart axes). */
export const gameLengthMs = (program: Program, periods: number) => playedMs(program, periods, 0);

/** The status line: `8:42 2nd Half`, `Halftime`, `End of 1st Qtr`, `Final`, `Pregame`. */
export function statusText(program: Program, s: LiveSnapshot, now: number): string {
  const { phase, period } = s.live;
  if (phase === "final")
    return period > FORMAT[program].periods ? `Final/${periodShort(program, period)}` : "Final";
  if (phase === "halftime") return "Halftime";
  if (phase === "pregame") return "Pregame";
  if (phase === "start") return `Start of ${periodLabel(program, period)}`;
  if (phase === "end" || remainingAt(s.live.clock, now) === 0)
    return `End of ${periodLabel(program, period)}`;
  return periodLabel(program, period);
}

// -- scoring timeline ------------------------------------------------------------------------

export interface ScoreEvent {
  /** Game time elapsed. */
  at: number;
  period: number;
  remainingMs: number;
  side: Side;
  points: number;
  score: Sides<number>;
  /** Index into snapshot.plays, when it came from a play. */
  playIndex: number | null;
}

/**
 * Every scoring change in order. From the play-by-play's running score when there is one, else
 * from made shots.
 */
export function scoringTimeline(program: Program, s: LiveSnapshot): ScoreEvent[] {
  const out: ScoreEvent[] = [];
  let prev = { away: 0, home: 0 };
  s.plays.forEach((play, i) => {
    if (!play.score) return;
    const remaining = parseClock(play.time);
    const da = play.score.away - prev.away;
    const dh = play.score.home - prev.home;
    if (da <= 0 && dh <= 0) return;
    const side: Side = da > 0 ? "away" : "home";
    const period = Math.max(1, play.period);
    out.push({
      at: playedMs(program, period, remaining ?? 0),
      period,
      remainingMs: remaining ?? 0,
      side,
      points: side === "away" ? da : dh,
      score: play.score,
      playIndex: i,
    });
    prev = play.score;
  });
  if (out.length || !s.live.shots.length) return out;
  for (const shot of s.live.shots) {
    if (!shot.made) continue;
    prev = { ...prev, [shot.side]: prev[shot.side] + shot.value };
    out.push({
      at: playedMs(program, shot.period, shot.remainingMs),
      period: shot.period,
      remainingMs: shot.remainingMs,
      side: shot.side,
      points: shot.value,
      score: prev,
      playIndex: null,
    });
  }
  return out;
}

/** Points by period for each side: the feed's linescore, else summed from the timeline. */
export function linescores(program: Program, s: LiveSnapshot): Sides<number[]> {
  const periods = Math.max(s.live.period, FORMAT[program].periods);
  if (s.linescores && (s.linescores.away.length || s.linescores.home.length)) {
    const pad = (a: number[]) =>
      Array.from({ length: Math.max(periods, a.length) }, (_, i) => a[i] ?? 0);
    return { away: pad(s.linescores.away), home: pad(s.linescores.home) };
  }
  const line = { away: Array(periods).fill(0), home: Array(periods).fill(0) } as Sides<number[]>;
  for (const e of scoringTimeline(program, s)) line[e.side][e.period - 1] += e.points;
  return line;
}

export interface Flow {
  leadChanges: number;
  ties: number;
  /** Largest lead each side held, and the score when it did. */
  largestLead: Sides<{ margin: number; score: Sides<number> } | null>;
  /** Indices into the timeline where the lead changed hands or the game was tied. */
  leadChangeAt: Set<number>;
  tieAt: Set<number>;
}

export function gameFlow(timeline: ScoreEvent[]): Flow {
  let leadChanges = 0;
  let ties = 0;
  let leader: Side | null = null;
  const largestLead: Flow["largestLead"] = { away: null, home: null };
  const leadChangeAt = new Set<number>();
  const tieAt = new Set<number>();
  timeline.forEach((e, i) => {
    const margin = e.score.home - e.score.away;
    const now: Side | null = margin > 0 ? "home" : margin < 0 ? "away" : null;
    if (now === null) {
      ties++;
      tieAt.add(i);
    } else if (leader !== null && now !== leader) {
      leadChanges++;
      leadChangeAt.add(i);
    }
    if (now) {
      const lead = Math.abs(margin);
      if (!largestLead[now] || lead > largestLead[now].margin)
        largestLead[now] = { margin: lead, score: e.score };
    }
    if (now !== null) leader = now;
  });
  return { leadChanges, ties, largestLead, leadChangeAt, tieAt };
}

export interface Run {
  side: Side;
  for: number;
  against: number;
  /** Timeline indices, inclusive. */
  start: number;
  end: number;
  spanMs: number;
}

/** Unanswered runs of at least `min` points, in order. */
export function unansweredRuns(timeline: ScoreEvent[], min = 8): Run[] {
  const runs: Run[] = [];
  let i = 0;
  while (i < timeline.length) {
    const side = timeline[i].side;
    let j = i;
    let pts = 0;
    while (j < timeline.length && timeline[j].side === side) pts += timeline[j++].points;
    if (pts >= min) {
      runs.push({
        side,
        for: pts,
        against: 0,
        start: i,
        end: j - 1,
        spanMs: timeline[j - 1].at - timeline[i].at,
      });
    }
    i = j;
  }
  return runs;
}

/** Game time now, from the live clock. */
export function nowPlayed(program: Program, s: LiveSnapshot, now: number): number {
  if (s.live.phase === "pregame") return 0;
  const remaining = Math.floor(remainingAt(s.live.clock, now) / 1000) * 1000;
  return playedMs(program, s.live.period, remaining);
}

const RUN_MIN = 7;
const RUN_MAX_MS = 8 * 60_000;

/**
 * The run `side` is on right now, `11-2 run over 2:31`: from one of its baskets to now, the widest
 * margin with the opponent held to a third of the points, within 8 minutes. Null if none.
 */
export function currentRun(timeline: ScoreEvent[], side: Side, at: number): Run | null {
  let best: Run | null = null;
  let forPts = 0;
  let against = 0;
  for (let i = timeline.length - 1; i >= 0; i--) {
    const e = timeline[i];
    if (at - e.at > RUN_MAX_MS) break;
    if (e.side === side) forPts += e.points;
    else against += e.points;
    if (e.side !== side || forPts < RUN_MIN || against > forPts / 3) continue;
    if (!best || forPts - against >= best.for - best.against) {
      best = { side, for: forPts, against, start: i, end: timeline.length - 1, spanMs: at - e.at };
    }
  }
  return best;
}

export interface Insight {
  kind: "run" | "drought" | "fgDrought" | "streak" | "hot";
  text: string;
  tone: "hot" | "cold";
  /** Higher is more worth saying. */
  weight: number;
}

/** What stands out about `side` right now, most telling first. */
export function insights(program: Program, s: LiveSnapshot, side: Side, now: number): Insight[] {
  if (s.live.phase === "pregame") return [];
  const timeline = scoringTimeline(program, s);
  const at = Math.max(nowPlayed(program, s, now), timeline.at(-1)?.at ?? 0);
  const out: Insight[] = [];
  const run = currentRun(timeline, side, at);
  if (run)
    out.push({
      kind: "run",
      text: `${run.for}-${run.against} run over ${formatSpan(run.spanMs)}`,
      tone: "hot",
      weight: 3 + run.for / 10,
    });

  const own = timeline.filter((e) => e.side === side);
  const lastScore = own.at(-1)?.at ?? 0;
  const drought = at - lastScore;
  if (s.live.phase !== "final" && drought >= 2 * 60_000) {
    out.push({
      kind: "drought",
      text: `No points in ${formatSpan(drought)}`,
      tone: "cold",
      weight: 2 + drought / 60_000 / 2,
    });
  }

  const fgs = fieldGoalAttempts(program, s, side);
  const lastFg = fgs.filter((f) => f.made).at(-1)?.at ?? 0;
  const fgDrought = at - lastFg;
  if (s.live.phase !== "final" && fgDrought >= 3 * 60_000 && fgDrought - drought >= 30_000) {
    out.push({
      kind: "fgDrought",
      text: `No FGs in ${formatSpan(fgDrought)}`,
      tone: "cold",
      weight: 2,
    });
  }
  const streak = shootingStreak(fgs.map((f) => f.made));
  if (streak) {
    const tone = streak.made * 2 >= streak.of ? "hot" : "cold";
    out.push({
      kind: "streak",
      text: `FGs: ${streak.made} of last ${streak.of}`,
      tone,
      weight: 1.5,
    });
  }
  return out.sort((a, b) => b.weight - a.weight);
}

/** Field goal attempts for `side` in order, from shots, else from plays. */
export function fieldGoalAttempts(program: Program, s: LiveSnapshot, side: Side) {
  if (s.live.shots.length) {
    return s.live.shots
      .filter((x) => x.side === side && x.value > 1)
      .map((x) => ({ made: x.made, at: playedMs(program, x.period, x.remainingMs) }));
  }
  return s.plays
    .filter(
      (p) => p.side === side && (p.action === "GOOD" || p.action === "MISS") && p.type !== "FT",
    )
    .map((p) => ({
      made: p.action === "GOOD",
      at: playedMs(program, Math.max(1, p.period), parseClock(p.time) ?? 0),
    }));
}

/** `0 of last 8`, `7 of last 8`: a notable recent shooting window, newest first. */
export function shootingStreak(made: boolean[]): { made: number; of: number } | null {
  const newest = [...made].reverse();
  let best: { made: number; of: number } | null = null;
  for (const want of [false, true]) {
    const end = newest.findIndex((m) => m !== want);
    const streak = end === -1 ? newest.length : end;
    if (streak >= 5) best = { made: want ? streak : 0, of: streak };
  }
  // A longer near-perfect (or near-empty) window says more than a short streak in a row.
  for (const size of [12, 11, 10, 9, 8, 7, 6]) {
    if (newest.length < size) continue;
    const m = newest.slice(0, size).filter(Boolean).length;
    if ((m <= 1 || m >= size - 1) && (!best || size >= best.of + 2)) return { made: m, of: size };
  }
  return best;
}

// -- fouls, bonus, floor ---------------------------------------------------------------------

/** The periods whose fouls count toward the bonus now (overtime carries the last regulation period). */
function foulWindow(program: Program, period: number): (p: number) => boolean {
  const regulation = FORMAT[program].periods;
  if (program === "mbb") return period <= 1 ? (p) => p === 1 : (p) => p >= 2;
  return period >= regulation ? (p) => p >= regulation : (p) => p === period;
}

/** Team fouls in the current bonus window, from the play-by-play; null without plays. */
export function teamFouls(program: Program, s: LiveSnapshot): Sides<number> | null {
  if (!s.plays.length) return null;
  const inWindow = foulWindow(program, s.live.period);
  const fouls = { away: 0, home: 0 };
  for (const p of s.plays) {
    if (p.action === "FOUL" && p.side && inWindow(p.period)) fouls[p.side]++;
  }
  return fouls;
}

export type BonusLevel = "none" | "bonus" | "double";

/**
 * The bonus `side` shoots in: from the opponent's team fouls when we have them (men: 7 one-and-one,
 * 10 double; women: 5 two shots), else the feed's flag.
 */
export function bonusFor(
  program: Program,
  s: LiveSnapshot,
  fouls: Sides<number> | null,
  side: Side,
): BonusLevel {
  if (fouls) {
    const opp = fouls[other(side)];
    if (program === "mbb") return opp >= 10 ? "double" : opp >= 7 ? "bonus" : "none";
    return opp >= 5 ? "double" : "none";
  }
  return s.live.bonus?.[side] ? "bonus" : "none";
}

export type FoulLevel = "ok" | "warn" | "danger" | "out";

/** How worried to be about `pf` fouls at this point in the game. */
export function foulTrouble(program: Program, period: number, pf: number): FoulLevel {
  if (pf >= 5) return "out";
  if (pf >= 4) return "danger";
  const firstHalf = program === "mbb" ? period === 1 : period <= 2;
  if (firstHalf && pf >= 2) return "warn";
  if (pf >= 3) return "warn";
  return "ok";
}

/** Players on the floor per side: the starters, then each SUB IN/OUT play in order. */
export function onFloor(s: LiveSnapshot): Sides<Set<string>> | null {
  const subs = s.plays.filter((p) => p.action === "SUB" && p.side);
  const hasStarters = s.live.starters.away.length || s.live.starters.home.length;
  if (!subs.length && !hasStarters) return null;
  const floor = { away: new Set(s.live.starters.away), home: new Set(s.live.starters.home) };
  const byJersey = {
    away: jerseyIndex(s.teams.away.players),
    home: jerseyIndex(s.teams.home.players),
  };
  for (const p of subs) {
    const side = p.side as Side;
    const id = byJersey[side].get(p.uni)?.id;
    if (!id) continue;
    if (p.type === "IN") floor[side].add(id);
    else if (p.type === "OUT") floor[side].delete(id);
  }
  return floor;
}

export function jerseyIndex(players: LivePlayer[]): Map<string, LivePlayer> {
  return new Map(players.filter((p) => p.jersey).map((p) => [p.jersey, p]));
}

// -- text ------------------------------------------------------------------------------------

const SHOT_NAMES: Record<string, string> = {
  "3PTR": "3-pointer",
  JUMPER: "jumper",
  LAYUP: "layup",
  DUNK: "dunk",
  TIPIN: "tip-in",
  HOOK: "hook shot",
  FT: "free throw",
};

/** `JOSH REED` from `REED, JOSH`. */
export function checkName(name: string): string {
  const [last, first] = name.split(",").map((x) => x.trim());
  const cap = (w: string) => w.toLowerCase().replace(/(^|[\s'-])\p{L}/gu, (m) => m.toUpperCase());
  return first ? `${cap(first)} ${cap(last)}` : cap(last ?? name);
}

/** A one-line description of a play, `Josh Reed made 3-pointer`. */
export function describePlay(play: Play, who: string): string {
  const shot = SHOT_NAMES[play.type] ?? play.type.toLowerCase();
  switch (play.action) {
    case "GOOD":
      return `${who} made ${shot}`;
    case "MISS":
      return `${who} missed ${shot}`;
    case "REBOUND":
      if (play.uni === "TM")
        return `Team ${play.type === "OFF" ? "offensive" : play.type === "DEF" ? "defensive" : ""} rebound`.replace(
          "  ",
          " ",
        );
      return `${who} ${play.type === "OFF" ? "offensive" : play.type === "DEF" ? "defensive" : ""} rebound`.replace(
        "  ",
        " ",
      );
    case "ASSIST":
      return `Assist: ${who}`;
    case "TURNOVER":
      return play.uni === "TM"
        ? "Team turnover"
        : `Turnover: ${who}${play.type ? ` (${play.type.toLowerCase()})` : ""}`;
    case "STEAL":
      return `Steal: ${who}`;
    case "BLOCK":
      return `Block: ${who}`;
    case "FOUL":
      return `Foul on ${who}${play.type && play.type !== "PERSONAL" ? ` (${play.type.toLowerCase()})` : ""}`;
    case "SUB":
      return `${who} ${play.type === "IN" ? "in" : "out"}`;
    case "TIMEOUT":
      if (play.type === "MEDIA") return "Media timeout";
      return `Timeout${play.type ? ` (${play.type.toLowerCase().replace("sec", "s")})` : ""}`;
    default:
      return `${who} ${play.action.toLowerCase()} ${play.type.toLowerCase()}`.trim();
  }
}

/** Sum of stat lines (for checks and fallbacks). */
export function sumLines(lines: StatLine[]): Pick<StatLine, "pts" | "reb" | "ast"> {
  return lines.reduce((a, l) => ({ pts: a.pts + l.pts, reb: a.reb + l.reb, ast: a.ast + l.ast }), {
    pts: 0,
    reb: 0,
    ast: 0,
  });
}

/** Two or more of PTS/REB/AST/STL/BLK in double figures. */
export function doubleCount(l: StatLine): number {
  return [l.pts, l.reb, l.ast, l.stl, l.blk].filter((v) => v >= 10).length;
}

/** Ending-year season (2027) from `2026-27`. */
export function seasonYear(season: string): number {
  return Number(season.slice(0, 4)) + 1;
}

export function pct(made: number, att: number): string {
  return att > 0 ? `${((made / att) * 100).toFixed(1)}` : "—";
}
