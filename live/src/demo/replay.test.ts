import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { type DemoGame, gameLength, snapshotAt } from "./replay";

const d = JSON.parse(
  readFileSync(new URL("../../public/demo-data/game.json", import.meta.url), "utf8"),
) as DemoGame;
const NOW = 1_800_000_000_000;

describe("demo replay", () => {
  it("ends on ESPN's final box score", () => {
    const s = snapshotAt(d, gameLength(d), NOW, false);
    expect(s.live.phase).toBe("final");
    expect(s.live.score).toEqual({ away: 62, home: 50 });
    const { away, home } = s.live.team;
    expect([away.pts, away.fgm, away.fga, away.tpm, away.ftm]).toEqual([62, 24, 53, 6, 8]);
    // 19 player turnovers plus 3 team turnovers (ESPN's player rows leave those out).
    expect([away.stl, away.blk, away.to, away.pf]).toEqual([7, 3, 22, 12]);
    expect([home.pts, home.fgm, home.fga, home.tpm, home.ftm]).toEqual([50, 17, 59, 4, 12]);
    expect(away.min).toBeGreaterThanOrEqual(198);
    expect(away.min).toBeLessThanOrEqual(200);
  });

  it("tracks minutes and lines per player", () => {
    const s = snapshotAt(d, gameLength(d), NOW, false);
    const abram = d.teams.away.players.find((p) => p.lastName === "Abram");
    const line = abram && s.live.players[abram.id];
    expect(line?.pts).toBe(13);
    expect(line?.reb).toBe(10);
    expect(line?.min).toBeGreaterThanOrEqual(31);
    expect(line?.min).toBeLessThanOrEqual(32);
  });

  it("pauses at halftime and runs the clock mid-period", () => {
    const half = snapshotAt(d, 1200, NOW, true);
    expect(half.live.phase).toBe("halftime");
    expect(half.live.clock).toEqual({ running: false, remainingMs: 0 });
    const mid = snapshotAt(d, 1500, NOW, true);
    expect(mid.live.phase).toBe("live");
    expect(mid.live.period).toBe(2);
    expect(mid.live.clock).toEqual({ running: true, remainingMs: 900_000, since: NOW });
    expect(mid.plays.every((p) => p.period <= 2)).toBe(true);
  });
});
