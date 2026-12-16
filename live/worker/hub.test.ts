import { LiveSnapshot } from "@cbb/shared/live";
import { describe, expect, it, vi } from "vitest";

vi.mock("cloudflare:workers", () => ({ DurableObject: class {} }));
const { anchor } = await import("./hub");

describe("anchor", () => {
  it("moves running clocks from the sender's clock to ours", () => {
    const snap = LiveSnapshot.parse({
      version: 1,
      sentAt: 1_000,
      game: { id: "g", program: "wbb", season: "2026-27" },
      teams: {
        away: { id: "a", name: "A", abbreviation: "A" },
        home: { id: "h", name: "H", abbreviation: "H" },
      },
      live: {
        phase: "live",
        period: 1,
        clock: { running: true, remainingMs: 60_000, since: 900 },
        shotClock: { running: false, remainingMs: 20_000 },
        score: { away: 0, home: 0 },
        team: { away: {}, home: {} },
      },
    });
    const stored = anchor(snap, 5_000);
    expect(stored.live.clock).toEqual({ running: true, remainingMs: 60_000, since: 4_900 });
    expect(stored.live.shotClock).toEqual({ running: false, remainingMs: 20_000 });
    expect(stored.receivedAt).toBe(5_000);
  });
});
