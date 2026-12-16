import { DurableObject } from "cloudflare:workers";
import {
  type GameSummary,
  type LiveSnapshot,
  type ServerMessage,
  type StoredSnapshot,
  shiftClock,
} from "@cbb/shared/live";

/** Games kept after they stop being pushed; the oldest go first. */
const MAX_GAMES = 25;

interface Attachment {
  /** Follow whichever game was pushed last, or watch one game. */
  follow: boolean;
  game: string | null;
}

/** Re-anchors every running clock from the sender's clock to ours. */
export function anchor(snapshot: LiveSnapshot, receivedAt: number): StoredSnapshot {
  const offset = receivedAt - snapshot.sentAt;
  return {
    ...snapshot,
    sentAt: receivedAt,
    receivedAt,
    live: {
      ...snapshot.live,
      clock: shiftClock(snapshot.live.clock, offset),
      shotClock: snapshot.live.shotClock && shiftClock(snapshot.live.shotClock, offset),
    },
  };
}

export function summarize(s: StoredSnapshot): GameSummary {
  return {
    id: s.game.id,
    program: s.game.program,
    season: s.game.season,
    away: s.teams.away.abbreviation,
    home: s.teams.home.abbreviation,
    score: s.live.score,
    phase: s.live.phase,
    receivedAt: s.receivedAt,
  };
}

/**
 * The one hub: stores each pushed game's latest snapshot and fans pushes out to browsers over
 * hibernatable WebSockets. A browser either follows the active game (the last one pushed) or
 * watches one game by id.
 */
export class LiveHub extends DurableObject<Env> {
  private games = new Map<string, GameSummary>();
  private activeId: string | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.activeId = (await ctx.storage.get<string>("active")) ?? null;
      const index = (await ctx.storage.get<GameSummary[]>("index")) ?? [];
      for (const g of index) this.games.set(g.id, g);
    });
    // Keepalive pings are answered without waking the object.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  async push(snapshot: LiveSnapshot): Promise<{ id: string; receivedAt: number }> {
    const stored = anchor(snapshot, Date.now());
    const id = stored.game.id;
    this.games.set(id, summarize(stored));
    this.activeId = id;
    const pruned = this.prune();
    await this.ctx.storage.put({
      [`game:${id}`]: stored,
      active: id,
      index: [...this.games.values()],
    });
    if (pruned.length) await this.ctx.storage.delete(pruned.map((g) => `game:${g}`));

    const snap = this.message({ type: "snapshot", snapshot: stored });
    const list = this.message(this.listMessage());
    for (const ws of this.ctx.getWebSockets()) {
      const a = ws.deserializeAttachment() as Attachment | null;
      if (!a) continue;
      if (a.follow || a.game === id) this.send(ws, snap);
      this.send(ws, list);
    }
    return { id, receivedAt: stored.receivedAt };
  }

  async remove(id: string): Promise<boolean> {
    if (!this.games.delete(id)) return false;
    if (this.activeId === id) this.activeId = this.latest()?.id ?? null;
    await this.ctx.storage.delete(`game:${id}`);
    await this.ctx.storage.put({ index: [...this.games.values()], active: this.activeId });
    const list = this.message(this.listMessage());
    for (const ws of this.ctx.getWebSockets()) this.send(ws, list);
    return true;
  }

  list(): { activeId: string | null; games: GameSummary[] } {
    return { activeId: this.activeId, games: this.sorted() };
  }

  async get(id: string | null): Promise<StoredSnapshot | null> {
    const key = id ?? this.activeId;
    if (!key) return null;
    return (await this.ctx.storage.get<StoredSnapshot>(`game:${key}`)) ?? null;
  }

  /** The Worker has already checked the session; this only upgrades. */
  async fetch(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return new Response("Expected a WebSocket", { status: 426 });
    }
    const game = new URL(request.url).searchParams.get("game");
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server);
    const attachment: Attachment = { follow: !game, game: game || null };
    server.serializeAttachment(attachment);
    this.send(server, this.message(this.listMessage()));
    const snap = await this.get(attachment.game);
    if (snap) this.send(server, this.message({ type: "snapshot", snapshot: snap }));
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    if (typeof raw !== "string") return;
    let msg: { type?: string; game?: unknown };
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    if (msg.type === "subscribe") {
      const game = typeof msg.game === "string" && msg.game ? msg.game : null;
      ws.serializeAttachment({ follow: !game, game } satisfies Attachment);
      const snap = await this.get(game);
      if (snap) this.send(ws, this.message({ type: "snapshot", snapshot: snap }));
    } else if (msg.type === "ping") {
      this.send(ws, this.message({ type: "pong" }));
    }
  }

  async webSocketClose(ws: WebSocket, code: number): Promise<void> {
    try {
      ws.close(code === 1005 ? 1000 : code, "closing");
    } catch {
      // already closed
    }
  }

  private listMessage() {
    return { type: "games" as const, activeId: this.activeId, games: this.sorted() };
  }

  private message(m: DistributiveOmit<ServerMessage, "now">): string {
    return JSON.stringify({ ...m, now: Date.now() });
  }

  private send(ws: WebSocket, data: string) {
    try {
      ws.send(data);
    } catch {
      // the socket closed between getWebSockets() and send(); its close handler cleans up
    }
  }

  private sorted(): GameSummary[] {
    return [...this.games.values()].sort((a, b) => b.receivedAt - a.receivedAt);
  }

  private latest(): GameSummary | undefined {
    return this.sorted()[0];
  }

  private prune(): string[] {
    const extra = this.sorted().slice(MAX_GAMES);
    for (const g of extra) this.games.delete(g.id);
    return extra.map((g) => g.id);
  }
}

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
