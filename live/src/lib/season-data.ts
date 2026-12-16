/**
 * Season context from R2 (through the cbb-api Worker, proxied at /api/cbb): team pages with roster
 * lines and D-I ranks, game logs, and player pages. Joined to the live feed by ESPN id, then by
 * jersey, then by name.
 */
import type {
  CareerDoc,
  PlayerDoc,
  PlayerGame,
  RosterEntry,
  Sport,
  TeamDocFull,
  TeamGamesDoc,
} from "@cbb/shared/api-types";
import type { LivePlayer, LiveTeam } from "@cbb/shared/live";
import { queryOptions, useQueries, useQuery } from "@tanstack/react-query";

export class SeasonDataError extends Error {
  constructor(
    public readonly status: number,
    path: string,
  ) {
    super(`Season data ${status} for ${path}`);
  }
}

/** The public stats site; ids alone redirect to the canonical slugged page. */
export const SITE = "https://cbb.gurleen.net";

export const siteUrl = (
  sport: Sport,
  season: number,
  kind: "players" | "teams",
  id: string | number,
) => `${SITE}/${sport}/${season}/${kind}/${id}`;

async function get<T>(path: string): Promise<T> {
  const res = await fetch(`/api/cbb${path}`);
  if (!res.ok) throw new SeasonDataError(res.status, path);
  return (await res.json()) as T;
}

const STALE = 10 * 60_000;

export const teamQuery = (sport: Sport, season: number, teamId: string | null) =>
  queryOptions({
    queryKey: ["team", sport, season, teamId],
    enabled: !!teamId,
    staleTime: STALE,
    queryFn: async () => {
      const doc = await get<Partial<TeamDocFull> & TeamDocFull>(
        `/v1/${sport}/${season}/teams/${teamId}`,
      );
      return {
        ...doc,
        ranks: doc.ranks ?? {},
        rank_field: doc.rank_field ?? 0,
        roster: doc.roster ?? [],
      };
    },
  });

export const teamGamesQuery = (sport: Sport, season: number, teamId: string | null) =>
  queryOptions({
    queryKey: ["team-games", sport, season, teamId],
    enabled: !!teamId,
    staleTime: STALE,
    queryFn: () => get<TeamGamesDoc>(`/v1/${sport}/${season}/teams/${teamId}/games`),
  });

export const playerQuery = (sport: Sport, season: number, playerId: number | null) =>
  queryOptions({
    queryKey: ["player", sport, season, playerId],
    enabled: playerId !== null,
    staleTime: STALE,
    queryFn: () => get<PlayerDoc>(`/v1/${sport}/${season}/players/${playerId}`),
  });

export const careerQuery = (sport: Sport, playerId: number | null) =>
  queryOptions({
    queryKey: ["career", sport, playerId],
    enabled: playerId !== null,
    staleTime: STALE,
    queryFn: () => get<CareerDoc>(`/v1/${sport}/players/${playerId}`),
  });

const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/\b(jr|sr|ii|iii|iv)\b\.?/g, "")
    .replace(/[^a-z]/g, "");

/** The R2 roster row for a live player: ESPN id, else jersey, else full name. */
export function matchRoster(p: LivePlayer, roster: RosterEntry[]): RosterEntry | null {
  if (p.espnId) {
    const hit = roster.find((r) => String(r.player_id) === p.espnId);
    if (hit) return hit;
  }
  if (p.jersey) {
    const hit = roster.filter((r) => r.jersey === p.jersey);
    if (hit.length === 1) return hit[0];
  }
  const name = fold(`${p.firstName}${p.lastName}`);
  return roster.find((r) => fold(r.name) === name) ?? null;
}

export interface TeamContext {
  team: TeamDocFull | undefined;
  games: TeamGamesDoc | undefined;
  /** R2 roster row by live player id. */
  roster: Map<string, RosterEntry>;
  loading: boolean;
  error: boolean;
}

export function useTeamContext(sport: Sport, season: number, team: LiveTeam): TeamContext {
  const t = useQuery(teamQuery(sport, season, team.espnId));
  const g = useQuery(teamGamesQuery(sport, season, team.espnId));
  const roster = new Map<string, RosterEntry>();
  if (t.data) {
    for (const p of team.players) {
      const r = matchRoster(p, t.data.roster);
      if (r) roster.set(p.id, r);
    }
  }
  return {
    team: t.data,
    games: g.data,
    roster,
    loading: t.isLoading || g.isLoading,
    error: t.isError,
  };
}

export interface SeasonHighs {
  pts: number;
  reb: number;
  ast: number;
  fg3m: number;
  stl: number;
  blk: number;
}

export function seasonHighs(games: PlayerGame[]): SeasonHighs | null {
  if (!games.length) return null;
  const max = (k: keyof PlayerGame) => Math.max(0, ...games.map((g) => Number(g[k] ?? 0)));
  return {
    pts: max("pts"),
    reb: max("trb"),
    ast: max("ast"),
    fg3m: max("fg3m"),
    stl: max("stl"),
    blk: max("blk"),
  };
}

/** Player pages for everyone who has played tonight (for season-high watch), keyed by R2 id. */
export function usePlayerDocs(sport: Sport, season: number, ids: number[]): Map<number, PlayerDoc> {
  const results = useQueries({ queries: ids.map((id) => playerQuery(sport, season, id)) });
  const out = new Map<number, PlayerDoc>();
  results.forEach((r, i) => {
    if (r.data) out.set(ids[i], r.data);
  });
  return out;
}
