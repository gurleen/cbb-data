import { EMPTY_LINE } from "@cbb/shared/live";
import { describe, expect, it } from "vitest";
import { type BoxSort, DEFAULT_SORT, nextSort, sortRows } from "./box-score";

const row = (id: string, pts: number, starter = false) => ({
  player: { id, lastName: id } as never,
  line: { ...EMPTY_LINE, pts },
  starter,
  played: true,
});
// Already in starters order.
const rows = [row("A", 4, true), row("B", 10, true), row("C", 7), row("D", 0)];
const ids = (s: BoxSort, floor: string[] = []) =>
  sortRows(
    rows,
    s,
    (id) => floor.includes(id),
    () => null,
  ).map((r) => r.player.id);

describe("box score order", () => {
  it("keeps starters order by default", () => {
    expect(ids(DEFAULT_SORT)).toEqual(["A", "B", "C", "D"]);
  });

  it("puts the five on the floor first, otherwise in starters order", () => {
    expect(ids({ ...DEFAULT_SORT, base: "floor" }, ["D", "B"])).toEqual(["B", "D", "A", "C"]);
  });

  it("cycles a column high-low, low-high, then back to the base order", () => {
    const one = nextSort(DEFAULT_SORT, "pts");
    expect(ids(one)).toEqual(["B", "C", "A", "D"]);
    const two = nextSort(one, "pts");
    expect(ids(two)).toEqual(["D", "A", "C", "B"]);
    expect(ids(nextSort(two, "pts"))).toEqual(["A", "B", "C", "D"]);
  });

  it("sorts names A to Z first", () => {
    expect(nextSort(DEFAULT_SORT, "name").dir).toBe("asc");
  });
});
