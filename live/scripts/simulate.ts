/**
 * Plays a fake game and pushes it to the live app the way the graphics server will: a whole
 * snapshot (packages/shared/src/live/contract.ts) every second. Real teams and rosters come from
 * cbb-api so the season-data joins work.
 *
 *   npm run simulate -- [--url http://localhost:3100] [--token <LIVE_PUSH_TOKEN>]
 *                       [--sport mbb] [--season 2027] [--away 2603] [--home 2182]
 *                       [--speed 10] [--jump 1500] [--seed 7] [--api <cbb-api origin>] [--once]
 *
 * --speed is game seconds per real second; --jump plays that many game seconds instantly before
 * going live; --once pushes the jumped-to state and exits.
 *
 * Self-contained (type imports only) so Node can run it with --experimental-strip-types.
 */
import type {
  LivePlayer,
  LiveSnapshotInput,
  Play,
  Shot,
  Side,
  StatLine,
} from "../../packages/shared/src/live/contract.ts";

const args = new Map<string, string>();
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (!a.startsWith("--")) continue;
  const next = process.argv[i + 1];
  if (next && !next.startsWith("--")) {
    args.set(a.slice(2), next);
    i++;
  } else args.set(a.slice(2), "true");
}
const URL_ = args.get("url") ?? "http://localhost:3100";
const TOKEN = args.get("token") ?? process.env.LIVE_PUSH_TOKEN ?? "change-me-too";
const SPORT = (args.get("sport") ?? "mbb") as "mbb" | "wbb";
const SEASON = Number(args.get("season") ?? 2027);
const AWAY = args.get("away") ?? "2603"; // Saint Joseph's
const HOME = args.get("home") ?? "2182"; // Drexel
const SPEED = Number(args.get("speed") ?? 10);
const JUMP = Number(args.get("jump") ?? 0);
const API = args.get("api") ?? "https://cbb-api.gurleens1628.workers.dev";
const ONCE = args.has("once");
let seed = Number(args.get("seed") ?? 7);

/** Deterministic PRNG so a seed replays the same game. */
function rand(): number {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
}
const chance = (p: number) => rand() < p;
function pick<T>(items: T[], weight: (t: T) => number): T {
  const total = items.reduce((s, t) => s + weight(t), 0);
  let r = rand() * total;
  for (const t of items) {
    r -= weight(t);
    if (r <= 0) return t;
  }
  return items[items.length - 1];
}

interface RosterRow {
  player_id: number;
  name: string;
  jersey: string | null;
  position: string | null;
  class: string | null;
  ppg: number | null;
  mpg: number | null;
  rpg: number | null;
  apg: number | null;
  gs: number;
}
interface TeamDoc {
  team: {
    id: number;
    name: string;
    short_name: string | null;
    location: string | null;
    mascot: string | null;
    abbreviation: string | null;
    color: string | null;
    alternate_color: string | null;
    logo: string | null;
    conference: { short_name: string | null } | null;
  };
  record: { wins: number; losses: number; conference: { wins: number; losses: number } } | null;
  roster: RosterRow[];
}

async function team(id: string): Promise<TeamDoc> {
  const res = await fetch(`${API}/v1/${SPORT}/${SEASON}/teams/${id}`);
  if (!res.ok) throw new Error(`cbb-api ${res.status} for team ${id}`);
  return (await res.json()) as TeamDoc;
}

const CLASS: Record<string, LivePlayer["classYear"]> = {
  Freshman: "FR",
  Sophomore: "SO",
  Junior: "JR",
  Senior: "SR",
  Graduate: "GR",
};

interface SimPlayer {
  live: LivePlayer;
  row: RosterRow;
  line: StatLine;
  secs: number;
}

function blank(): StatLine {
  return {
    min: 0,
    pts: 0,
    fgm: 0,
    fga: 0,
    tpm: 0,
    tpa: 0,
    ftm: 0,
    fta: 0,
    reb: 0,
    ast: 0,
    stl: 0,
    blk: 0,
    to: 0,
    pf: 0,
  };
}

const PERIODS = SPORT === "mbb" ? 2 : 4;
const PERIOD_MS = SPORT === "mbb" ? 20 * 60_000 : 10 * 60_000;

async function main() {
  const docs = { away: await team(AWAY), home: await team(HOME) };
  const sides: Side[] = ["away", "home"];
  const roster = {} as Record<Side, SimPlayer[]>;
  for (const side of sides) {
    const used = new Set<string>();
    roster[side] = docs[side].roster
      .filter((r) => r.jersey && !used.has(r.jersey) && used.add(r.jersey))
      .slice(0, 13)
      .map((row) => {
        const [first, ...rest] = row.name.split(" ");
        return {
          row,
          line: blank(),
          secs: 0,
          live: {
            id: `${side}-${row.player_id}`,
            // Leave one player unmatched by id to exercise the jersey fallback.
            espnId: row === docs[side].roster[2] ? null : String(row.player_id),
            firstName: first,
            lastName: rest.join(" ") || first,
            jersey: row.jersey ?? "",
            position: row.position ?? "",
            classYear: CLASS[row.class ?? ""] ?? null,
            redshirt: false,
            hometown: null,
            headshot: null,
          },
        };
      });
  }
  const byMinutes = (a: SimPlayer, b: SimPlayer) => (b.row.mpg ?? 0) - (a.row.mpg ?? 0);
  const floor = {
    away: [...roster.away].sort(byMinutes).slice(0, 5),
    home: [...roster.home].sort(byMinutes).slice(0, 5),
  };
  const starters = {
    away: floor.away.map((p) => p.live.id),
    home: floor.home.map((p) => p.live.id),
  };
  const abbr = (side: Side) => docs[side].team.abbreviation ?? side.toUpperCase();

  const plays: Play[] = [];
  const shots: Shot[] = [];
  const score = { away: 0, home: 0 };
  const teamLine = { away: blank(), home: blank() };
  const timeouts = { away: 4, home: 4 };
  let period = 1;
  let remaining = PERIOD_MS;
  type SimPhase = "pregame" | "live" | "end" | "halftime" | "final";
  let phase = (JUMP > 0 ? "live" : "pregame") as SimPhase;
  let offense: Side = "home";
  let nextSubAt = PERIOD_MS - 4 * 60_000;
  let pregameTicks = JUMP > 0 ? 0 : 3;

  const time = () => {
    const s = Math.ceil(remaining / 1000);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  };
  const checkname = (p: SimPlayer) =>
    `${p.live.lastName.toUpperCase()}, ${p.live.firstName.toUpperCase()}`;
  const play = (
    side: Side | null,
    p: SimPlayer | null,
    action: string,
    type: string,
    scored = false,
  ) =>
    plays.push({
      period,
      time: time(),
      side,
      team: side ? abbr(side) : "",
      uni: p ? p.live.jersey : "TM",
      name: p ? checkname(p) : "TEAM",
      action,
      type,
      score: scored ? { ...score } : null,
    });
  const add = (side: Side, p: SimPlayer, k: keyof StatLine, n = 1) => {
    (p.line[k] as number) += n;
    (teamLine[side][k] as number) += n;
  };
  const other = (s: Side): Side => (s === "away" ? "home" : "away");
  const teamFouls = (side: Side) =>
    plays.filter(
      (x) =>
        x.action === "FOUL" &&
        x.side === side &&
        (SPORT === "mbb" ? (period === 1 ? x.period === 1 : x.period >= 2) : x.period === period),
    ).length;

  function freeThrows(side: Side, shooter: SimPlayer, n: number) {
    for (let i = 0; i < n; i++) {
      const made = chance(0.72);
      add(side, shooter, "fta");
      if (made) {
        add(side, shooter, "ftm");
        add(side, shooter, "pts");
        score[side]++;
      }
      shots.push({ period, remainingMs: remaining, side, value: 1, made });
      play(side, shooter, made ? "GOOD" : "MISS", "FT", made);
    }
  }

  function possession() {
    const off = offense;
    const def = other(off);
    const shooter = pick(floor[off], (p) => (p.row.ppg ?? 2) + 1);
    const r = rand();
    if (r < 0.14) {
      add(off, shooter, "to");
      play(off, shooter, "TURNOVER", chance(0.5) ? "BADPASS" : "LOSTBALL");
      if (chance(0.55)) {
        const thief = pick(floor[def], () => 1);
        add(def, thief, "stl");
        play(def, thief, "STEAL", "");
      }
      offense = def;
      return;
    }
    if (r < 0.2) {
      // Non-shooting foul.
      const fouler = pick(floor[def], () => 1);
      add(def, fouler, "pf");
      play(def, fouler, "FOUL", "PERSONAL");
      const opp = teamFouls(def);
      if (SPORT === "mbb" ? opp >= 7 : opp >= 5) {
        const twoShots = SPORT === "wbb" || opp >= 10;
        freeThrows(off, shooter, twoShots ? 2 : 1);
        offense = def;
      }
      return;
    }
    const three = chance(0.38);
    const value = three ? 3 : 2;
    const fouled = chance(0.1);
    const made = chance(three ? 0.36 : fouled ? 0.4 : 0.56);
    const type = three
      ? "3PTR"
      : pick(
          ["LAYUP", "JUMPER", "DUNK", "TIPIN"],
          (t) => ({ LAYUP: 5, JUMPER: 4, DUNK: 1, TIPIN: 0.5 })[t] ?? 1,
        );
    add(off, shooter, "fga");
    if (three) add(off, shooter, "tpa");
    shots.push({ period, remainingMs: remaining, side: off, value, made });
    if (made) {
      add(off, shooter, "fgm");
      if (three) add(off, shooter, "tpm");
      add(off, shooter, "pts", value);
      score[off] += value;
      play(off, shooter, "GOOD", type, true);
      const mates = floor[off].filter((p) => p !== shooter);
      if (chance(0.55)) {
        const passer = pick(mates, (p) => (p.row.apg ?? 0.5) + 0.3);
        add(off, passer, "ast");
        play(off, passer, "ASSIST", "");
      }
      if (fouled) {
        const fouler = pick(floor[def], () => 1);
        add(def, fouler, "pf");
        play(def, fouler, "FOUL", "SHOOTING");
        freeThrows(off, shooter, 1);
      }
      offense = def;
      return;
    }
    play(off, shooter, "MISS", type);
    if (!three && chance(0.07)) {
      const blocker = pick(floor[def], (p) => p.row.rpg ?? 2);
      add(def, blocker, "blk");
      play(def, blocker, "BLOCK", "");
    }
    if (fouled) {
      const fouler = pick(floor[def], () => 1);
      add(def, fouler, "pf");
      play(def, fouler, "FOUL", "SHOOTING");
      freeThrows(off, shooter, value);
      offense = def;
      return;
    }
    const offensive = chance(0.29);
    const side = offensive ? off : def;
    const reb = pick(floor[side], (p) => (p.row.rpg ?? 1) + 0.5);
    add(side, reb, "reb");
    play(side, reb, "REBOUND", offensive ? "OFF" : "DEF");
    offense = side;
  }

  function substitute() {
    for (const side of sides) {
      const bench = roster[side].filter((p) => !floor[side].includes(p) && p.line.pf < 5);
      const swaps = 1 + Math.floor(rand() * 2);
      for (let i = 0; i < swaps && bench.length; i++) {
        const tired = pick(floor[side], (p) => p.secs / 60 + p.line.pf * 3 + 1);
        const fresh = pick(bench, (p) => (p.row.mpg ?? 3) + 1);
        bench.splice(bench.indexOf(fresh), 1);
        floor[side][floor[side].indexOf(tired)] = fresh;
        play(side, tired, "SUB", "OUT");
        play(side, fresh, "SUB", "IN");
      }
      // Anyone with 5 fouls sits.
      for (const p of floor[side].filter((x) => x.line.pf >= 5)) {
        const fresh = roster[side].find((x) => !floor[side].includes(x) && x.line.pf < 5);
        if (!fresh) continue;
        floor[side][floor[side].indexOf(p)] = fresh;
        play(side, p, "SUB", "OUT");
        play(side, fresh, "SUB", "IN");
      }
    }
  }

  /** Advances the game by `ms` of game time. */
  function advance(ms: number) {
    if (phase === "pregame") {
      if (--pregameTicks <= 0) phase = "live";
      return;
    }
    if (phase === "final") return;
    if (phase === "end" || phase === "halftime") {
      period++;
      remaining = period > PERIODS ? 5 * 60_000 : PERIOD_MS;
      nextSubAt = remaining - 4 * 60_000;
      phase = "live";
      if (SPORT === "mbb" && period === 2) {
        timeouts.away = Math.min(timeouts.away, 3);
        timeouts.home = Math.min(timeouts.home, 3);
      }
      return;
    }
    let left = ms;
    while (left > 0 && phase === "live") {
      const step = Math.round(10_000 + rand() * 12_000);
      const used = Math.min(step, remaining, left);
      for (const side of sides) for (const p of floor[side]) p.secs += used / 1000;
      remaining -= used;
      left -= used;
      if (remaining <= 0) {
        remaining = 0;
        if (period >= PERIODS && score.away !== score.home) phase = "final";
        else
          phase =
            SPORT === "mbb" && period === 1
              ? "halftime"
              : SPORT === "wbb" && period === 2
                ? "halftime"
                : "end";
        break;
      }
      if (used === step) possession();
      if (remaining <= nextSubAt) {
        nextSubAt -= 4 * 60_000;
        if (chance(0.5)) {
          play(null, null, "TIMEOUT", "MEDIA");
        } else {
          const side = pick(sides, () => 1);
          if (timeouts[side] > 0) {
            timeouts[side]--;
            plays.push({
              period,
              time: time(),
              side,
              team: abbr(side),
              uni: "TM",
              name: "TEAM",
              action: "TIMEOUT",
              type: "30SEC",
              score: null,
            });
          }
        }
        substitute();
      }
    }
    for (const side of sides) for (const p of roster[side]) p.line.min = Math.floor(p.secs / 60);
    teamLine.away.min = Math.floor(roster.away.reduce((s, p) => s + p.secs, 0) / 60);
    teamLine.home.min = Math.floor(roster.home.reduce((s, p) => s + p.secs, 0) / 60);
  }

  function snapshot(): LiveSnapshotInput {
    const now = Date.now();
    const running = phase === "live";
    const players: Record<string, StatLine> = {};
    for (const side of sides)
      for (const p of roster[side])
        if (p.secs > 0 || p.line.pf > 0) players[p.live.id] = { ...p.line };
    const teamOf = (side: Side) => {
      const d = docs[side];
      return {
        id: `${d.team.abbreviation?.toLowerCase() ?? side}-${SPORT}`,
        espnId: String(d.team.id),
        name: d.team.location ?? d.team.name,
        shortName: d.team.location ?? d.team.short_name ?? d.team.name,
        mascot: d.team.mascot ?? "",
        abbreviation: d.team.abbreviation ?? side.toUpperCase(),
        primaryColor: d.team.color,
        secondaryColor: d.team.alternate_color,
        logo: d.team.logo,
        overall: d.record ? { wins: d.record.wins, losses: d.record.losses } : null,
        conference: d.record?.conference ?? null,
        conferenceName: d.team.conference?.short_name ?? null,
        players: roster[side].map((p) => p.live),
      };
    };
    return {
      version: 1,
      sentAt: now,
      game: {
        id: `${SEASON - 1}-${String(SEASON % 100).padStart(2, "0")}/sim/${AWAY}.at.${HOME}`,
        program: SPORT,
        season: `${SEASON - 1}-${String(SEASON % 100).padStart(2, "0")}`,
        startsAt: new Date().toISOString(),
        title: "Simulated game",
        venue: { name: "Daskalakis Athletic Center", city: "Philadelphia", state: "PA" },
      },
      teams: { away: teamOf("away"), home: teamOf("home") },
      live: {
        phase,
        period,
        clock: running
          ? { running: true, remainingMs: remaining, since: now }
          : { running: false, remainingMs: remaining },
        shotClock: running
          ? { running: true, remainingMs: 30_000 - Math.floor(rand() * 20) * 1000, since: now }
          : null,
        score: { ...score },
        timeouts: { ...timeouts },
        bonus: null,
        possession: phase === "live" ? offense : null,
        starters,
        team: { away: { ...teamLine.away }, home: { ...teamLine.home } },
        players,
        shots: [...shots],
      },
      plays: [...plays],
    };
  }

  async function push() {
    const res = await fetch(`${URL_}/api/push`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${TOKEN}` },
      body: JSON.stringify(snapshot()),
    });
    if (!res.ok) throw new Error(`push ${res.status}: ${await res.text()}`);
  }

  if (JUMP > 0) {
    let left = JUMP * 1000;
    while (left > 0 && phase !== "final") {
      const chunk = Math.min(left, 30_000);
      advance(chunk);
      left -= chunk;
    }
  }
  await push();
  console.log(
    `pushed ${abbr("away")} ${score.away} at ${abbr("home")} ${score.home}, ${phase} P${period} ${time()}`,
  );
  if (ONCE) return;
  for (;;) {
    await new Promise((r) => setTimeout(r, 1000));
    advance(SPEED * 1000);
    await push();
    if (phase === "final") {
      console.log(`final: ${abbr("away")} ${score.away}, ${abbr("home")} ${score.home}`);
      return;
    }
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
