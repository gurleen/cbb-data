import { describe, expect, it } from "vitest";
import { bearer, createSession, safeEqual, verifySession } from "./auth";

describe("sessions", () => {
  const now = Date.UTC(2026, 11, 16);
  it("accepts its own token until it expires", async () => {
    const token = await createSession("pw", now);
    expect(await verifySession("pw", token, now)).toBe(true);
    expect(await verifySession("pw", token, now + 15 * 24 * 3600_000)).toBe(false);
  });
  it("rejects a token after the password changes", async () => {
    expect(await verifySession("new", await createSession("pw", now), now)).toBe(false);
  });
  it("rejects tampered or junk tokens", async () => {
    const [exp, mac] = (await createSession("pw", now)).split(".");
    expect(await verifySession("pw", `${Number(exp) + 999}.${mac}`, now)).toBe(false);
    expect(await verifySession("pw", "nope", now)).toBe(false);
    expect(await verifySession("pw", undefined, now)).toBe(false);
  });
});

describe("helpers", () => {
  it("compares strings", async () => {
    expect(await safeEqual("a", "a")).toBe(true);
    expect(await safeEqual("a", "b")).toBe(false);
  });
  it("reads a bearer token", () => {
    expect(bearer("Bearer abc ")).toBe("abc");
    expect(bearer("Basic abc")).toBeNull();
    expect(bearer(undefined)).toBeNull();
  });
});
