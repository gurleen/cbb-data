/**
 * The live game push contract: what the DTV graphics server (gurleen/dtv-graphics-2027) sends to the
 * live app, and what the live app sends on to browsers. docs/live-push.md explains each field and
 * where it comes from on the graphics side.
 *
 * The pusher sends a whole snapshot each time (idempotent: a resent or reordered push converges).
 * Names mirror the graphics repo's domain model (`BasketballLive`, `StatLine`, `StatcrewPlay`) so the
 * pusher is mostly a copy. ESPN ids are the join to this repo's R2 data.
 */
import { z } from "zod";

export const LIVE_CONTRACT_VERSION = 1;

export const Side = z.enum(["away", "home"]);
export type Side = z.infer<typeof Side>;
export const SIDES: readonly Side[] = ["away", "home"];

const sides = <T extends z.ZodType>(schema: T) => z.object({ away: schema, home: schema });
export type Sides<T> = { away: T; home: T };

const count = z.number().int().nonnegative();

/**
 * A countdown. `since` is the epoch ms (on the sender's clock) at which `remainingMs` was true; a
 * running clock is never ticked, only read: remaining = remainingMs - (now - since).
 */
export const Clock = z.discriminatedUnion("running", [
  z.object({ running: z.literal(false), remainingMs: count }),
  z.object({ running: z.literal(true), remainingMs: count, since: z.number() }),
]);
export type Clock = z.infer<typeof Clock>;

export const StatLine = z.object({
  min: count.default(0),
  pts: count.default(0),
  fgm: count.default(0),
  fga: count.default(0),
  tpm: count.default(0),
  tpa: count.default(0),
  ftm: count.default(0),
  fta: count.default(0),
  /** Offensive and defensive boards, when the feed has them (StatCrew's `oreb`/`dreb`). */
  oreb: count.optional(),
  dreb: count.optional(),
  reb: count.default(0),
  ast: count.default(0),
  stl: count.default(0),
  blk: count.default(0),
  to: count.default(0),
  pf: count.default(0),
});
export type StatLine = z.infer<typeof StatLine>;
export const EMPTY_LINE: StatLine = StatLine.parse({});

/** `start` is a period before its tip, `end` one whose clock ran out; `halftime` is the midpoint break. */
export const Phase = z.enum(["pregame", "start", "live", "end", "halftime", "final"]);
export type Phase = z.infer<typeof Phase>;

/** A field goal or free throw attempt, in game order (the graphics repo's `Shot`). */
export const Shot = z.object({
  period: z.number().int().min(1),
  remainingMs: count,
  side: Side,
  value: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  made: z.boolean(),
});
export type Shot = z.infer<typeof Shot>;

/** One StatCrew play-by-play row (the graphics repo's `StatcrewPlay`). */
export const Play = z.object({
  period: z.number().int().nonnegative(),
  /** Game clock at the play, `19:40`. */
  time: z.string(),
  side: Side.nullable(),
  /** StatCrew team id, `DREX`. */
  team: z.string().default(""),
  /** Jersey, or `TM` for a team play. */
  uni: z.string().default(""),
  /** `REED, JOSH`. */
  name: z.string().default(""),
  /** `GOOD`, `MISS`, `REBOUND`, `ASSIST`, `TURNOVER`, `STEAL`, `BLOCK`, `FOUL`, `SUB`, `TIMEOUT`. */
  action: z.string(),
  /** `3PTR`, `LAYUP`, `FT`, `DEF`, `IN`, `OUT`, `30SEC`, `MEDIA`, ... */
  type: z.string().default(""),
  /** The score after the play, when it changed it. */
  score: sides(count).nullable().default(null),
});
export type Play = z.infer<typeof Play>;

export const ClassYear = z.enum(["FR", "SO", "JR", "SR", "GR"]);

export const LivePlayer = z.object({
  /** The graphics server's PlayerId; keys `live.players` and `live.starters`. */
  id: z.string().min(1),
  /** ESPN athlete id (from `sourceKey: 'espn:<id>'`): the join to R2 player pages. */
  espnId: z.string().nullable().default(null),
  firstName: z.string().default(""),
  lastName: z.string().min(1),
  jersey: z.string().default(""),
  position: z.string().default(""),
  classYear: ClassYear.nullable().default(null),
  redshirt: z.boolean().default(false),
  hometown: z.string().nullable().default(null),
  headshot: z.string().nullable().default(null),
});
export type LivePlayer = z.infer<typeof LivePlayer>;

const WinLoss = z.object({ wins: count, losses: count });

export const LiveTeam = z.object({
  id: z.string().min(1),
  /** ESPN team id (`School.espnId`): the join to R2 team pages. */
  espnId: z.string().nullable().default(null),
  name: z.string().min(1),
  shortName: z.string().default(""),
  mascot: z.string().default(""),
  /** Scorebug acronym, `DREX`. */
  abbreviation: z.string().min(1),
  primaryColor: z.string().nullable().default(null),
  secondaryColor: z.string().nullable().default(null),
  logo: z.string().nullable().default(null),
  overall: WinLoss.nullable().default(null),
  conference: WinLoss.nullable().default(null),
  conferenceName: z.string().nullable().default(null),
  /** `W3`, `L1`. */
  streak: z.string().nullable().default(null),
  /** Place in the conference standings. */
  conferenceRank: z.number().int().min(1).nullable().default(null),
  /** AP-style national rank typed by an operator. */
  nationalRank: z.number().int().min(1).nullable().default(null),
  players: z.array(LivePlayer).default([]),
});
export type LiveTeam = z.infer<typeof LiveTeam>;

export const LiveGameInfo = z.object({
  /** The graphics server's GameId, `2026-27/2026-11-08/saint-josephs-mbb.at.drexel-mbb`. */
  id: z.string().min(1),
  program: z.enum(["mbb", "wbb"]),
  /** `2026-27`. */
  season: z.string().regex(/^\d{4}-\d{2}$/),
  startsAt: z.string().nullable().default(null),
  title: z.string().nullable().default(null),
  conferenceGame: z.boolean().default(false),
  venue: z
    .object({ name: z.string(), city: z.string().default(""), state: z.string().default("") })
    .nullable()
    .default(null),
  /** ESPN event id, when known: lets the app link the game to its R2 box score later. */
  espnId: z.string().nullable().default(null),
});
export type LiveGameInfo = z.infer<typeof LiveGameInfo>;

/** The graphics repo's `BasketballLive`, minus its bookkeeping (`authority`, `overridden`). */
export const LiveState = z.object({
  phase: Phase,
  period: z.number().int().min(1),
  clock: Clock,
  shotClock: Clock.nullable().default(null),
  score: sides(count),
  timeouts: sides(count).nullable().default(null),
  bonus: sides(z.boolean()).nullable().default(null),
  possession: Side.nullable().default(null),
  starters: sides(z.array(z.string())).default({ away: [], home: [] }),
  team: sides(StatLine),
  /** Keyed by LivePlayer.id. */
  players: z.record(z.string(), StatLine).default({}),
  shots: z.array(Shot).default([]),
});
export type LiveState = z.infer<typeof LiveState>;

/** `POST /api/push` body. */
export const LiveSnapshot = z.object({
  version: z.literal(LIVE_CONTRACT_VERSION),
  /** Epoch ms on the sender's clock when it built this snapshot; clocks' `since` are on the same clock. */
  sentAt: z.number(),
  game: LiveGameInfo,
  teams: sides(LiveTeam),
  live: LiveState,
  /** Every play so far, in game order. */
  plays: z.array(Play).default([]),
  /** Points by period (StatCrew `<linescore line>`); derived from plays when absent. */
  linescores: sides(z.array(count)).nullable().default(null),
});
export type LiveSnapshot = z.infer<typeof LiveSnapshot>;
export type LiveSnapshotInput = z.input<typeof LiveSnapshot>;

/** A snapshot as the live app stores and serves it: clocks re-anchored on the app's own clock. */
export type StoredSnapshot = LiveSnapshot & {
  /** Epoch ms (app clock) the push arrived. */
  receivedAt: number;
};

export interface GameSummary {
  id: string;
  program: "mbb" | "wbb";
  season: string;
  away: string;
  home: string;
  score: Sides<number>;
  phase: Phase;
  receivedAt: number;
}

/** Messages the app's WebSocket sends to browsers. `now` lets the client correct for clock skew. */
export type ServerMessage =
  | { type: "snapshot"; now: number; snapshot: StoredSnapshot }
  | { type: "games"; now: number; activeId: string | null; games: GameSummary[] }
  | { type: "pong"; now: number };

/** Remaining ms on `clock` at `now` (same clock as `since`). */
export const remainingAt = (clock: Clock, now: number): number =>
  clock.running ? Math.max(0, clock.remainingMs - (now - clock.since)) : clock.remainingMs;

/** Moves a clock's anchor by `offsetMs` (from the sender's clock to the receiver's). */
export const shiftClock = (clock: Clock, offsetMs: number): Clock =>
  clock.running ? { ...clock, since: clock.since + offsetMs } : clock;
