import {
  EMPTY_LINE,
  LIVE_CONTRACT_VERSION,
  type LiveGameInfo,
  type LiveTeam,
  type Play,
  type Shot,
  type Side,
  type Sides,
  type StatLine,
  type StoredSnapshot,
} from "@cbb/shared/live";
import { FORMAT } from "@/lib/derive";

/** One play of the replay file (scripts/build_demo.py): a StatCrew play plus replay bookkeeping. */
export interface DemoEvent extends Omit<Play, "score"> {
  /** Game seconds elapsed at the play. */
  t: number;
  /** Seconds left in the period. */
  clock: number;
  /** LivePlayer id, or null for team plays. */
  pid: string | null;
  /** The team with the ball. */
  off: Side | null;
  value?: 1 | 2 | 3;
  score?: Sides<number>;
}

export interface DemoGame {
  source: string;
  game: LiveGameInfo;
  teams: Sides<LiveTeam>;
  starters: Sides<string[]>;
  periods: number;
  events: DemoEvent[];
}

const OT_S = 300;
const TIMEOUTS = 4;
/** NCAA men: at most this many timeouts carry into the second half. */
const SECOND_HALF_MAX = 3;

/** Start and end (game seconds) of each period the game had. */
export function periodSpans(d: DemoGame): { period: number; start: number; end: number }[] {
  const f = FORMAT[d.game.program];
  const regulation = f.periodMs / 1000;
  const out = [];
  let start = 0;
  for (let p = 1; p <= d.periods; p++) {
    const len = p <= f.periods ? regulation : OT_S;
    out.push({ period: p, start, end: start + len });
    start += len;
  }
  return out;
}

export const gameLength = (d: DemoGame) => periodSpans(d).at(-1)?.end ?? 0;

const fmt = (secs: number) => {
  const s = Math.ceil(secs);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/**
 * The snapshot the graphics server would have sent `t` game seconds in. `running` says whether the
 * clock is moving (the replay is playing and not paused at a break); `now` anchors it.
 */
export function snapshotAt(d: DemoGame, t: number, now: number, running: boolean): StoredSnapshot {
  const spans = periodSpans(d);
  const total = spans.at(-1)?.end ?? 0;
  const at = Math.max(0, Math.min(t, total));
  const span =
    spans.find((s) => at <= s.end) ?? spans.at(-1) ?? ({ period: 1, start: 0, end: 0 } as const);
  const atEnd = at >= span.end;

  const lines = new Map<string, StatLine>();
  const line = (id: string) => {
    let l = lines.get(id);
    if (!l) {
      l = { ...EMPTY_LINE, oreb: 0, dreb: 0 };
      lines.set(id, l);
    }
    return l;
  };
  const team: Sides<StatLine> = {
    away: { ...EMPTY_LINE, oreb: 0, dreb: 0 },
    home: { ...EMPTY_LINE, oreb: 0, dreb: 0 },
  };
  const add = (side: Side, pid: string | null, k: keyof StatLine, n = 1) => {
    (team[side][k] as number) += n;
    if (pid) (line(pid)[k] as number) += n;
  };

  const floor: Sides<Set<string>> = {
    away: new Set(d.starters.away),
    home: new Set(d.starters.home),
  };
  const secs = new Map<string, number>();
  let last = 0;
  const run = (until: number) => {
    const dt = until - last;
    if (dt <= 0) return;
    for (const side of ["away", "home"] as const)
      for (const id of floor[side]) secs.set(id, (secs.get(id) ?? 0) + dt);
    last = until;
  };

  const plays: Play[] = [];
  const shots: Shot[] = [];
  const score = { away: 0, home: 0 };
  const timeouts = { away: TIMEOUTS, home: TIMEOUTS };
  let halfCapped = false;
  let shotReset = 0;
  let shotLen = 30;
  const reset = (at: number, len: number) => {
    shotReset = at;
    shotLen = len;
  };
  let i = 0;
  for (; i < d.events.length; i++) {
    const e = d.events[i];
    if (e.t > at) break;
    run(e.t);
    if (!halfCapped && e.period >= 2 && d.game.program === "mbb") {
      timeouts.away = Math.min(timeouts.away, SECOND_HALF_MAX);
      timeouts.home = Math.min(timeouts.home, SECOND_HALF_MAX);
      halfCapped = true;
    }
    const { t: _t, clock: _c, pid, off: _o, value, score: s, ...play } = e;
    if (s) Object.assign(score, s);
    plays.push({ ...play, score: s ?? null });
    const side = e.side;
    if (!side) continue;
    switch (e.action) {
      case "GOOD":
      case "MISS": {
        const made = e.action === "GOOD";
        const v = value ?? 2;
        shots.push({ period: e.period, remainingMs: e.clock * 1000, side, value: v, made });
        if (v === 1) {
          add(side, pid, "fta");
          if (made) {
            add(side, pid, "ftm");
            add(side, pid, "pts");
          }
          break;
        }
        add(side, pid, "fga");
        if (v === 3) add(side, pid, "tpa");
        if (made) {
          add(side, pid, "fgm");
          if (v === 3) add(side, pid, "tpm");
          add(side, pid, "pts", v);
          reset(e.t, 30);
        }
        break;
      }
      case "REBOUND":
        if (e.type === "DEADB") break;
        add(side, pid, "reb");
        add(side, pid, e.type === "OFF" ? "oreb" : "dreb");
        reset(e.t, e.type === "OFF" ? 20 : 30);
        break;
      case "ASSIST":
        add(side, pid, "ast");
        break;
      case "STEAL":
        add(side, pid, "stl");
        reset(e.t, 30);
        break;
      case "BLOCK":
        add(side, pid, "blk");
        break;
      case "TURNOVER":
        add(side, pid, "to");
        reset(e.t, 30);
        break;
      case "FOUL":
        add(side, pid, "pf");
        break;
      case "SUB":
        if (pid) floor[side][e.type === "IN" ? "add" : "delete"](pid);
        break;
      case "TIMEOUT":
        if (e.uni === "TM") timeouts[side] = Math.max(0, timeouts[side] - 1);
        break;
    }
  }
  run(at);

  const players: Record<string, StatLine> = {};
  for (const [id, s] of secs) line(id).min = Math.floor(s / 60);
  for (const [id, l] of lines) players[id] = l;
  for (const side of ["away", "home"] as const) {
    const ids = d.teams[side].players.map((p) => p.id);
    team[side].min = Math.floor(ids.reduce((n, id) => n + (secs.get(id) ?? 0), 0) / 60);
  }

  // The replay knows what comes next: the ball belongs to whoever has the next play.
  const possession = d.events.slice(i).find((e) => e.off)?.off ?? null;

  const final = at >= total;
  const phase = final
    ? "final"
    : atEnd
      ? span.period === 1 && d.game.program === "mbb"
        ? "halftime"
        : "end"
      : "live";
  const remaining = Math.max(0, span.end - at);
  const live = phase === "live";
  const shotLeft = Math.max(0, shotLen - (at - shotReset));

  return {
    version: LIVE_CONTRACT_VERSION,
    sentAt: now,
    receivedAt: now,
    game: d.game,
    teams: d.teams,
    live: {
      phase,
      period: span.period,
      clock:
        live && running
          ? { running: true, remainingMs: Math.round(remaining * 1000), since: now }
          : { running: false, remainingMs: Math.round(remaining * 1000) },
      shotClock:
        live && shotLeft < remaining
          ? running
            ? { running: true, remainingMs: Math.round(shotLeft * 1000), since: now }
            : { running: false, remainingMs: Math.round(shotLeft * 1000) }
          : null,
      score,
      timeouts,
      bonus: null,
      possession: live ? possession : null,
      starters: d.starters,
      team,
      players,
      shots,
    },
    plays,
    linescores: null,
  };
}

/** Clock text for a game second, `1st Half 12:34`-style pieces for the scrubber. */
export function describeTime(d: DemoGame, t: number): { period: number; clock: string } {
  const spans = periodSpans(d);
  const span = spans.find((s) => t <= s.end) ?? spans.at(-1) ?? { period: 1, start: 0, end: 0 };
  return { period: span.period, clock: fmt(Math.max(0, span.end - t)) };
}
