import { describe, expect, it } from "vitest";
import { teamAccent } from "./team-color";

describe("teamAccent", () => {
  it("keeps a mid-tone primary", () => expect(teamAccent("#9e1b32", "#000000")).toBe("#9e1b32"));
  it("falls back to a usable secondary", () =>
    expect(teamAccent("#07294d", "#c8102e")).toBe("#c8102e"));
  it("lightens a dark primary with no usable secondary", () => {
    const c = teamAccent("#07294d", "#ffffff");
    expect(c).not.toBe("#07294d");
    expect(c).toMatch(/^#[0-9a-f]{6}$/);
  });
  it("handles missing colors", () => expect(teamAccent(null)).toBe("var(--muted-foreground)"));
});
