import { Button } from "@cbb/shared/ui/button";
import { cn } from "@cbb/shared/utils";
import { LogOut, Moon, Sun } from "lucide-react";
import { useState } from "react";
import { formatSpan } from "@/lib/derive";
import { type LiveFeed, useNow } from "@/lib/live-socket";

/** Updates older than this, mid-game, get called out. */
const STALE_MS = 45_000;

export function TopBar({
  feed,
  game,
  onPick,
  onSignedOut,
}: {
  feed: LiveFeed;
  game: string | null;
  onPick: (id: string | null) => void;
  onSignedOut: () => void;
}) {
  const now = useNow(0, true, 1000);
  const age = feed.lastMessageAt ? now - feed.lastMessageAt : null;
  const inPlay = feed.snapshot && !["final", "pregame"].includes(feed.snapshot.live.phase);
  const stale = inPlay && age !== null && age > STALE_MS;

  const status =
    feed.status === "open"
      ? stale
        ? { tone: "warn", text: `No update for ${formatSpan(age!)}` }
        : { tone: "ok", text: "Connected" }
      : feed.status === "reconnecting"
        ? { tone: "bad", text: "Reconnecting…" }
        : { tone: "muted", text: "Connecting…" };

  async function signOut() {
    await fetch("/api/logout", { method: "POST" }).catch(() => null);
    onSignedOut();
  }

  return (
    <header className="flex h-11 items-center gap-3 border-b px-3 text-sm md:px-5">
      <span className="font-semibold tracking-wide">LIVE</span>
      <label className="min-w-0">
        <span className="sr-only">Game</span>
        <select
          value={game ?? ""}
          onChange={(e) => onPick(e.target.value || null)}
          className="h-7 max-w-[52vw] truncate rounded-md border bg-surface px-2 text-sm md:max-w-xs"
        >
          <option value="">Follow active game</option>
          {feed.games.map((g) => (
            <option key={g.id} value={g.id}>
              {g.away} {g.score.away} at {g.home} {g.score.home}
              {g.id === feed.activeId ? " (active)" : ""}
              {g.phase === "final" ? " · Final" : ""}
            </option>
          ))}
        </select>
      </label>
      <span
        className={cn(
          "ml-auto inline-flex items-center gap-1.5 text-xs",
          status.tone === "warn" && "text-warn",
          status.tone === "bad" && "text-negative",
          status.tone !== "warn" && status.tone !== "bad" && "text-muted-foreground",
        )}
        role="status"
      >
        <span
          className={cn(
            "size-2 rounded-full",
            status.tone === "ok" && "bg-positive",
            status.tone === "warn" && "bg-warn",
            status.tone === "bad" && "bg-negative",
            status.tone === "muted" && "bg-muted-foreground",
          )}
          aria-hidden
        />
        <span className="max-sm:sr-only">{status.text}</span>
      </span>
      <ThemeToggle />
      <Button variant="ghost" size="icon" className="size-8" onClick={signOut} title="Sign out">
        <LogOut className="size-4" />
        <span className="sr-only">Sign out</span>
      </Button>
    </header>
  );
}

export function ThemeToggle() {
  const [light, setLight] = useState(() => document.documentElement.classList.contains("light"));
  const toggle = () => {
    const next = !light;
    const root = document.documentElement;
    root.classList.remove("dark", "light");
    root.classList.add(next ? "light" : "dark");
    try {
      localStorage.setItem("live-theme", next ? "light" : "dark");
    } catch {
      // private mode: the toggle still works for this visit
    }
    setLight(next);
  };
  return (
    <Button
      variant="ghost"
      size="icon"
      className="size-8"
      onClick={toggle}
      title={light ? "Dark theme" : "Light theme"}
    >
      {light ? <Moon className="size-4" /> : <Sun className="size-4" />}
      <span className="sr-only">{light ? "Switch to dark theme" : "Switch to light theme"}</span>
    </Button>
  );
}
