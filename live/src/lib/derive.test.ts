import { LiveSnapshot, type LiveSnapshotInput, type Play } from "@cbb/shared/live";
import { describe, expect, it } from "vitest";
import {
  bonusFor,
  checkName,
  currentRun,
  describePlay,
  formatClock,
  foulTrouble,
  gameFlow,
  insights,
  linescores,
  onFloor,
  parseClock,
  periodLabel,
  playedMs,
  scoringTimeline,
  shootingStreak,
  statusText,
  teamFouls,
  unansweredRuns,
} from "./derive";

const line = {};
function snap(
  over: Partial<LiveSnapshotInput["live"]> = {},
  plays: Partial<Play>[] = [],
): LiveSnapshot {
  return LiveSnapshot.parse({
    version: 1,
    sentAt: 0,
    game: { id: "g", program: "mbb", season: "2026-27" },
    teams: {
      away: {
        id: "a",
        name: "Away",
        abbreviation: "AWY",
        players: [
          { id: "a1", lastName: "One", jersey: "1" },
          { id: "a2", lastName: "Two", jersey: "2" },
        ],
      },
      home: {
        id: "h",
        name: "Home",
        abbreviation: "HOM",
        players: [{ id: "h1", lastName: "Uno", jersey: "1" }],
      },
    },
    live: {
      phase: "live",
      period: 1,
      clock: { running: false, remainingMs: 10 * 60_000 },
      score: { away: 0, home: 0 },
      team: { away: line, home: line },
      ...over,
    },
    plays: plays.map((p) => ({
      period: 1,
      time: "19:00",
      side: "home",
      action: "GOOD",
      type: "LAYUP",
      ...p,
    })),
  });
}

/** A scoring play at `time` in `period` that leaves the score at away-home. */
const basket = (
  time: string,
  away: number,
  home: number,
  side: "away" | "home",
  period = 1,
): Partial<Play> => ({
  time,
  period,
  side,
  action: "GOOD",
  score: { away, home },
});

describe("clock and periods", () => {
  it("formats the clock like the scoreboard", () => {
    expect(formatClock(13 * 60_000 + 59_900)).toBe("13:59");
    expect(formatClock(4_380)).toBe("4.3");
  });
  it("parses StatCrew times", () => {
    expect(parseClock("19:40")).toBe(1_180_000);
    expect(parseClock("0:04.3")).toBe(4_300);
    expect(parseClock("junk")).toBeNull();
  });
  it("labels periods and overtime", () => {
    expect(periodLabel("mbb", 2)).toBe("2nd Half");
    expect(periodLabel("wbb", 3)).toBe("3rd Qtr");
    expect(periodLabel("mbb", 3)).toBe("OT");
    expect(periodLabel("wbb", 6)).toBe("2OT");
  });
  it("counts game time across periods and overtime", () => {
    expect(playedMs("mbb", 2, 10 * 60_000)).toBe(30 * 60_000);
    expect(playedMs("mbb", 3, 60_000)).toBe(44 * 60_000);
    expect(playedMs("wbb", 4, 0)).toBe(40 * 60_000);
  });
  it("writes the status line for breaks", () => {
    expect(statusText("mbb", snap({ phase: "halftime" }), 0)).toBe("Halftime");
    expect(statusText("mbb", snap({ phase: "final", period: 3 }), 0)).toBe("Final/OT");
    expect(statusText("wbb", snap({ phase: "end", period: 1 }), 0)).toBe("End of 1st Qtr");
  });
});

describe("scoring timeline and flow", () => {
  const s = snap({}, [
    basket("19:30", 0, 2, "home"),
    basket("19:00", 3, 2, "away"),
    basket("18:30", 3, 3, "home"),
    { time: "18:20", side: "away", action: "MISS", type: "3PTR" },
    basket("18:00", 3, 6, "home"),
    basket("17:00", 3, 8, "home"),
  ]);
  it("reads points from the running score", () => {
    const t = scoringTimeline("mbb", s);
    expect(t.map((e) => [e.side, e.points])).toEqual([
      ["home", 2],
      ["away", 3],
      ["home", 1],
      ["home", 3],
      ["home", 2],
    ]);
  });
  it("counts lead changes, ties and largest leads", () => {
    const f = gameFlow(scoringTimeline("mbb", s));
    // Away took the lead, then home retook it after the tie: two changes.
    expect(f.leadChanges).toBe(2);
    expect(f.ties).toBe(1);
    expect(f.largestLead.home?.margin).toBe(5);
    expect(f.largestLead.away?.margin).toBe(1);
  });
  it("finds unanswered runs", () => {
    const runs = unansweredRuns(scoringTimeline("mbb", s), 6);
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ side: "home", for: 6 });
  });
  it("builds a linescore from plays when the feed has none", () => {
    const two = snap({ period: 2 }, [
      basket("19:00", 0, 2, "home"),
      basket("10:00", 3, 2, "away", 2),
    ]);
    expect(linescores("mbb", two)).toEqual({ away: [0, 3], home: [2, 0] });
  });
  it("falls back to shots without plays", () => {
    const shots = snap({
      shots: [
        { period: 1, remainingMs: 1_100_000, side: "away", value: 3, made: true },
        { period: 1, remainingMs: 1_000_000, side: "home", value: 2, made: false },
      ],
    });
    expect(scoringTimeline("mbb", shots).map((e) => e.score)).toEqual([{ away: 3, home: 0 }]);
  });
});

describe("insights", () => {
  it("reports a run with the opponent held to a third", () => {
    const t = scoringTimeline(
      "mbb",
      snap({}, [
        basket("19:00", 2, 0, "away"),
        basket("18:00", 2, 3, "home"),
        basket("17:30", 2, 6, "home"),
        basket("17:00", 4, 6, "away"),
        basket("16:30", 4, 9, "home"),
      ]),
    );
    const run = currentRun(t, "home", playedMs("mbb", 1, 16.5 * 60_000));
    expect(run).toMatchObject({ for: 9, against: 2 });
  });
  it("reports a scoring drought from the live clock", () => {
    const s = snap({ clock: { running: false, remainingMs: 15 * 60_000 } }, [
      basket("19:30", 0, 2, "home"),
    ]);
    const away = insights("mbb", s, "away", 0).map((i) => i.text);
    expect(away).toContain("No points in 5:00");
  });
  it("calls out streaky shooting", () => {
    expect(shootingStreak([true, false, false, false, false, false])).toEqual({ made: 0, of: 5 });
    expect(shootingStreak([false, true, true, true, true, true, true, true])).toEqual({
      made: 7,
      of: 7,
    });
    expect(shootingStreak([true, true, false, true, true, true, true, true, true, true])).toEqual({
      made: 9,
      of: 10,
    });
    expect(shootingStreak([true, false, true, false])).toBeNull();
  });
});

describe("fouls and the floor", () => {
  it("counts team fouls by half and carries the second half into overtime", () => {
    const fouls = [1, 2, 2, 3].map((period) => ({
      period,
      side: "away" as const,
      action: "FOUL",
      type: "PERSONAL",
    }));
    expect(teamFouls("mbb", snap({ period: 3 }, fouls))).toEqual({ away: 3, home: 0 });
    expect(teamFouls("mbb", snap({ period: 1 }, fouls))).toEqual({ away: 1, home: 0 });
  });
  it("puts the other side in the bonus from team fouls", () => {
    const s = snap();
    expect(bonusFor("mbb", s, { away: 7, home: 0 }, "home")).toBe("bonus");
    expect(bonusFor("mbb", s, { away: 10, home: 0 }, "home")).toBe("double");
    expect(bonusFor("wbb", s, { away: 5, home: 0 }, "home")).toBe("double");
    expect(bonusFor("mbb", s, { away: 6, home: 0 }, "home")).toBe("none");
  });
  it("grades foul trouble by game stage", () => {
    expect(foulTrouble("mbb", 1, 2)).toBe("warn");
    expect(foulTrouble("mbb", 2, 2)).toBe("ok");
    expect(foulTrouble("mbb", 2, 4)).toBe("danger");
    expect(foulTrouble("wbb", 4, 5)).toBe("out");
  });
  it("tracks who is on the floor through substitutions", () => {
    const s = snap({ starters: { away: ["a1"], home: ["h1"] } }, [
      { side: "away", uni: "1", action: "SUB", type: "OUT" },
      { side: "away", uni: "2", action: "SUB", type: "IN" },
    ]);
    const floor = onFloor(s);
    expect([...(floor?.away ?? [])]).toEqual(["a2"]);
    expect([...(floor?.home ?? [])]).toEqual(["h1"]);
  });
});

describe("play text", () => {
  it("turns StatCrew tokens into a sentence", () => {
    const p = {
      period: 1,
      time: "1:00",
      side: "home",
      team: "",
      uni: "5",
      name: "REED, JOSH",
      score: null,
    } as const;
    expect(checkName("REED, JOSH")).toBe("Josh Reed");
    expect(describePlay({ ...p, action: "GOOD", type: "3PTR" }, "Josh Reed")).toBe(
      "Josh Reed made 3-pointer",
    );
    expect(describePlay({ ...p, action: "REBOUND", type: "OFF" }, "Josh Reed")).toBe(
      "Josh Reed offensive rebound",
    );
    expect(describePlay({ ...p, uni: "TM", action: "TIMEOUT", type: "MEDIA" }, "Team")).toBe(
      "Media timeout",
    );
  });
});
