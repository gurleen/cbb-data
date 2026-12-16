import type { GameSummary, ServerMessage, StoredSnapshot } from "@cbb/shared/live";
import { useEffect, useRef, useState } from "react";

export type SocketStatus = "connecting" | "open" | "reconnecting" | "unauthorized";

export interface LiveFeed {
  snapshot: StoredSnapshot | null;
  games: GameSummary[];
  activeId: string | null;
  status: SocketStatus;
  /** Server clock minus ours, ms: add to Date.now() to read the server-anchored clocks. */
  skew: number;
  /** Our clock when the last snapshot arrived. */
  lastMessageAt: number | null;
}

const PING_MS = 15_000;
/** No message (pong included) for this long means the socket is dead. */
const STALE_MS = 40_000;

/**
 * One WebSocket to the hub. `game` null follows whatever game the graphics server pushed last.
 * Reconnects with backoff, and re-checks the session when it can't connect (a WebSocket can't read
 * a 401).
 */
export function useLiveFeed(game: string | null, onUnauthorized: () => void): LiveFeed {
  const [state, setState] = useState<LiveFeed>({
    snapshot: null,
    games: [],
    activeId: null,
    status: "connecting",
    skew: 0,
    lastMessageAt: null,
  });
  const gameRef = useRef(game);
  const wsRef = useRef<WebSocket | null>(null);
  const unauthorized = useRef(onUnauthorized);
  unauthorized.current = onUnauthorized;

  useEffect(() => {
    let closed = false;
    let attempt = 0;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let ping: ReturnType<typeof setInterval> | undefined;
    let lastSeen = Date.now();

    const connect = () => {
      const proto = location.protocol === "https:" ? "wss" : "ws";
      const q = gameRef.current ? `?game=${encodeURIComponent(gameRef.current)}` : "";
      const ws = new WebSocket(`${proto}://${location.host}/api/ws${q}`);
      wsRef.current = ws;
      ws.onopen = () => {
        attempt = 0;
        lastSeen = Date.now();
        setState((s) => ({ ...s, status: "open" }));
        ping = setInterval(() => {
          if (Date.now() - lastSeen > STALE_MS) ws.close();
          else if (ws.readyState === WebSocket.OPEN) ws.send("ping");
        }, PING_MS);
      };
      ws.onmessage = (ev) => {
        lastSeen = Date.now();
        if (ev.data === "pong") return;
        let msg: ServerMessage;
        try {
          msg = JSON.parse(ev.data);
        } catch {
          return;
        }
        const skew = msg.now - Date.now();
        if (msg.type === "snapshot") {
          setState((s) => ({ ...s, snapshot: msg.snapshot, skew, lastMessageAt: Date.now() }));
        } else if (msg.type === "games") {
          setState((s) => ({ ...s, games: msg.games, activeId: msg.activeId, skew }));
        }
      };
      ws.onclose = async () => {
        clearInterval(ping);
        if (closed) return;
        const res = await fetch("/api/session").catch(() => null);
        const body = res ? await res.json().catch(() => null) : null;
        if (body && body.authenticated === false) {
          setState((s) => ({ ...s, status: "unauthorized" }));
          unauthorized.current();
          return;
        }
        setState((s) => ({ ...s, status: "reconnecting" }));
        const delay = Math.min(10_000, 500 * 2 ** attempt++) + Math.random() * 300;
        retry = setTimeout(connect, delay);
      };
    };
    connect();
    return () => {
      closed = true;
      clearTimeout(retry);
      clearInterval(ping);
      wsRef.current?.close();
    };
  }, []);

  // Switching games reuses the socket.
  useEffect(() => {
    if (gameRef.current === game) return;
    gameRef.current = game;
    setState((s) => ({ ...s, snapshot: s.snapshot?.game.id === game ? s.snapshot : null }));
    const ws = wsRef.current;
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "subscribe", game }));
  }, [game]);

  return state;
}

/** Re-renders every `ms` while `active`, returning the server-anchored now. */
export function useNow(skew: number, active: boolean, ms = 100): number {
  const [now, setNow] = useState(() => Date.now() + skew);
  useEffect(() => {
    setNow(Date.now() + skew);
    if (!active) return;
    const t = setInterval(() => setNow(Date.now() + skew), ms);
    return () => clearInterval(t);
  }, [skew, active, ms]);
  return now;
}
