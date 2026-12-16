import type { PlayerDoc, Sport } from "@cbb/shared/api-types";
import type { LivePlayer, Side, Sides, StoredSnapshot } from "@cbb/shared/live";
import { createContext, useContext, useMemo } from "react";
import {
  type Flow,
  gameFlow,
  jerseyIndex,
  linescores,
  onFloor,
  type Program,
  type Run,
  type ScoreEvent,
  scoringTimeline,
  seasonYear,
  teamFouls,
  unansweredRuns,
} from "./derive";
import { type TeamContext, usePlayerDocs, useTeamContext } from "./season-data";

export interface GameModel {
  s: StoredSnapshot;
  program: Program;
  sport: Sport;
  season: number;
  /** Server-anchored now, ticking once a second while the clock runs. */
  now: number;
  skew: number;
  timeline: ScoreEvent[];
  flow: Flow;
  runs: Run[];
  lines: Sides<number[]>;
  fouls: Sides<number> | null;
  floor: Sides<Set<string>> | null;
  season$: Sides<TeamContext>;
  /** R2 player pages by R2 player id, for everyone who has played. */
  playerDocs: Map<number, PlayerDoc>;
  player(side: Side, id: string): LivePlayer | undefined;
  byJersey: Sides<Map<string, LivePlayer>>;
  openPlayer(side: Side, id: string): void;
}

const Ctx = createContext<GameModel | null>(null);
export const GameProvider = Ctx.Provider;

export function useGame(): GameModel {
  const g = useContext(Ctx);
  if (!g) throw new Error("useGame outside GameProvider");
  return g;
}

export function useGameModel(
  s: StoredSnapshot,
  now: number,
  skew: number,
  openPlayer: (side: Side, id: string) => void,
): GameModel {
  const program = s.game.program;
  const sport: Sport = program;
  const season = seasonYear(s.game.season);
  const derived = useMemo(() => {
    const timeline = scoringTimeline(program, s);
    return {
      timeline,
      flow: gameFlow(timeline),
      runs: unansweredRuns(timeline),
      lines: linescores(program, s),
      fouls: teamFouls(program, s),
      floor: onFloor(s),
      byJersey: {
        away: jerseyIndex(s.teams.away.players),
        home: jerseyIndex(s.teams.home.players),
      },
      index: {
        away: new Map(s.teams.away.players.map((p) => [p.id, p])),
        home: new Map(s.teams.home.players.map((p) => [p.id, p])),
      },
    };
  }, [s, program]);

  const away = useTeamContext(sport, season, s.teams.away);
  const home = useTeamContext(sport, season, s.teams.home);

  const played = useMemo(() => {
    const ids: number[] = [];
    for (const side of ["away", "home"] as const) {
      const ctx = side === "away" ? away : home;
      for (const [id, r] of ctx.roster) {
        const line = s.live.players[id];
        if (line && (line.min > 0 || line.pts > 0 || line.reb > 0)) ids.push(r.player_id);
      }
    }
    return ids.sort((a, b) => a - b);
  }, [away, home, s.live.players]);
  const playerDocs = usePlayerDocs(sport, season, played);

  return {
    s,
    program,
    sport,
    season,
    now,
    skew,
    ...derived,
    season$: { away, home },
    playerDocs,
    player: (side, id) => derived.index[side].get(id),
    openPlayer,
  };
}

/** `Josh Reed`, or the StatCrew check name when the jersey isn't on the roster. */
export function displayName(p: Pick<LivePlayer, "firstName" | "lastName">): string {
  return p.firstName ? `${p.firstName} ${p.lastName}` : p.lastName;
}

/** `J. Reed`, for tight cells. */
export function shortName(p: Pick<LivePlayer, "firstName" | "lastName">): string {
  return p.firstName ? `${p.firstName[0]}. ${p.lastName}` : p.lastName;
}
