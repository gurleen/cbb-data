import { LiveSnapshot } from "@cbb/shared/live";
import { Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import {
  bearer,
  createSession,
  SESSION_COOKIE,
  SESSION_TTL_S,
  safeEqual,
  verifySession,
} from "./auth";

export { LiveHub } from "./hub";

/** cbb-api origin for local dev, where the service binding has nothing to reach. */
const DEV_API = "https://cbb-api.gurleens1628.workers.dev";

type App = { Bindings: Env };
/** Optional dev-only var (.dev.vars), kept out of the generated Env. */
type DevEnv = Env & { CBB_API_URL?: string };
const app = new Hono<App>();

const hub = (env: Env) => env.HUB.get(env.HUB.idFromName("hub"));
const json = (status: number, body: unknown) => Response.json(body, { status });

app.use("/api/*", async (c, next) => {
  await next();
  if (!c.res.headers.has("Cache-Control")) c.header("Cache-Control", "no-store");
  c.header("X-Robots-Tag", "noindex");
});

// -- session ---------------------------------------------------------------------------------

app.post("/api/login", async (c) => {
  if (!c.env.LIVE_PASSWORD) return json(503, { error: "LIVE_PASSWORD is not set" });
  const ip = c.req.header("CF-Connecting-IP") ?? "local";
  if (c.env.LOGIN_LIMITER) {
    const { success } = await c.env.LOGIN_LIMITER.limit({ key: ip });
    if (!success) return json(429, { error: "Too many attempts. Wait a minute." });
  }
  const body = await c.req.json().catch(() => null);
  const password = typeof body?.password === "string" ? body.password : "";
  if (!(await safeEqual(password, c.env.LIVE_PASSWORD))) {
    return json(401, { error: "Wrong password" });
  }
  setCookie(c, SESSION_COOKIE, await createSession(c.env.LIVE_PASSWORD, Date.now()), {
    httpOnly: true,
    secure: new URL(c.req.url).protocol === "https:",
    sameSite: "Lax",
    path: "/",
    maxAge: SESSION_TTL_S,
  });
  return c.json({ ok: true });
});

app.post("/api/logout", (c) => {
  deleteCookie(c, SESSION_COOKIE, { path: "/" });
  return c.json({ ok: true });
});

app.get("/api/session", async (c) => {
  const ok =
    !!c.env.LIVE_PASSWORD &&
    (await verifySession(c.env.LIVE_PASSWORD, getCookie(c, SESSION_COOKIE), Date.now()));
  return c.json({ authenticated: ok });
});

// -- push (graphics server) -----------------------------------------------------------------

const requirePushToken = async (c: {
  env: Env;
  req: { header(n: string): string | undefined };
}) => {
  const token = bearer(c.req.header("Authorization"));
  return !!c.env.LIVE_PUSH_TOKEN && !!token && (await safeEqual(token, c.env.LIVE_PUSH_TOKEN));
};

app.post("/api/push", async (c) => {
  if (!(await requirePushToken(c))) return json(401, { error: "Bad or missing push token" });
  const body = await c.req.json().catch(() => undefined);
  const parsed = LiveSnapshot.safeParse(body);
  if (!parsed.success) {
    const issues = parsed.error.issues.slice(0, 20).map((i) => `${i.path.join(".")}: ${i.message}`);
    return json(400, {
      error: "Snapshot failed validation",
      issues,
      total: parsed.error.issues.length,
    });
  }
  return c.json(await hub(c.env).push(parsed.data));
});

app.delete("/api/push/games/:id{.+}", async (c) => {
  if (!(await requirePushToken(c))) return json(401, { error: "Bad or missing push token" });
  const removed = await hub(c.env).remove(decodeURIComponent(c.req.param("id")));
  return removed ? c.json({ ok: true }) : json(404, { error: "No such game" });
});

/**
 * Season data from R2, via the cbb-api Worker: /api/cbb/v1/mbb/2027/teams/2182. Open without a session:
 * cbb-api is public already, and the /demo page needs it.
 */
app.get("/api/cbb/*", async (c) => {
  const path = new URL(c.req.url).pathname.replace(/^\/api\/cbb/, "");
  if (!/^\/v1\/[\w/-]+$/.test(path)) return json(400, { error: "Bad path" });
  const res = import.meta.env?.PROD
    ? await c.env.API.fetch(`https://cbb-api.internal${path}`)
    : await fetch(`${(c.env as DevEnv).CBB_API_URL || DEV_API}${path}`);
  return new Response(res.body, {
    status: res.status,
    headers: {
      "Content-Type": res.headers.get("Content-Type") ?? "application/json",
      // Season data changes daily at most; the browser's query cache handles freshness.
      "Cache-Control": "private, max-age=300",
    },
  });
});

// -- everything below needs a session -------------------------------------------------------

app.use("/api/*", async (c, next) => {
  const ok =
    !!c.env.LIVE_PASSWORD &&
    (await verifySession(c.env.LIVE_PASSWORD, getCookie(c, SESSION_COOKIE), Date.now()));
  if (!ok) return json(401, { error: "Sign in first" });
  await next();
});

app.get("/api/games", async (c) => c.json(await hub(c.env).list()));

app.get("/api/games/:id{.+}", async (c) => {
  const snap = await hub(c.env).get(decodeURIComponent(c.req.param("id")));
  return snap ? c.json({ now: Date.now(), snapshot: snap }) : json(404, { error: "No such game" });
});

app.get("/api/ws", (c) => hub(c.env).fetch(c.req.raw));

app.all("/api/*", () => json(404, { error: "Not found" }));

export default app;
