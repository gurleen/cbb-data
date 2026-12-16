import { Button } from "@cbb/shared/ui/button";
import { cn } from "@cbb/shared/utils";
import { useQuery } from "@tanstack/react-query";
import { Pause, Play, RotateCcw } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Game } from "@/components/game-screen";
import { ThemeToggle } from "@/components/top-bar";
import { periodLabel } from "@/lib/derive";
import type { LiveFeed } from "@/lib/live-socket";
import { type DemoGame, describeTime, gameLength, periodSpans, snapshotAt } from "./replay";

const DATA_URL = "/demo-data/game.json";
const TICK_MS = 250;
const SPEEDS = [1, 4, 16] as const;
/** Real seconds the replay sits on halftime or a period break before carrying on. */
const BREAK_S = 4;

/**
 * /demo: a finished game replayed through the real UI, no sign-in. Not linked from anywhere.
 */
export function DemoScreen() {
  const data = useQuery({
    queryKey: ["demo"],
    queryFn: async () => {
      const res = await fetch(DATA_URL);
      if (!res.ok) throw new Error(`Demo data ${res.status}`);
      return (await res.json()) as DemoGame;
    },
    staleTime: Infinity,
  });

  if (data.isError) {
    return (
      <div className="grid min-h-dvh place-items-center p-6 text-muted-foreground">
        Couldn't load the demo game.
      </div>
    );
  }
  if (!data.data) return null;
  return <Replay d={data.data} />;
}

function Replay({ d }: { d: DemoGame }) {
  const spans = useMemo(() => periodSpans(d), [d]);
  const total = gameLength(d);
  const [half] = spans;
  // Open mid-second-half so every view has something in it.
  const [t, setT] = useState(() => (half ? half.end + 8 * 60 : 0));
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(1);
  const [now, setNow] = useState(() => Date.now());
  const holdUntil = useRef(0);

  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => {
      const wall = Date.now();
      setNow(wall);
      if (wall < holdUntil.current) return;
      setT((cur) => {
        if (cur >= total) return cur;
        const next = Math.min(total, cur + (TICK_MS / 1000) * speed);
        // Stop on each period's last second, then hold there for a moment.
        const boundary = spans.find((s) => cur < s.end && next >= s.end && s.end < total);
        if (boundary) {
          holdUntil.current = wall + BREAK_S * 1000;
          return boundary.end;
        }
        return next;
      });
    }, TICK_MS);
    return () => clearInterval(id);
  }, [playing, speed, spans, total]);

  useEffect(() => {
    if (t >= total) setPlaying(false);
  }, [t, total]);

  const holding = now < holdUntil.current;
  const snapshot = useMemo(
    () => snapshotAt(d, t, now, playing && !holding && speed === 1),
    [d, t, now, playing, holding, speed],
  );
  const feed: LiveFeed = {
    snapshot,
    games: [],
    activeId: null,
    status: "open",
    skew: 0,
    lastMessageAt: now,
  };

  const seek = (to: number) => {
    const next = Math.max(0, Math.min(total, to));
    // Landing on a break holds there like playback does.
    const onBreak = spans.some((s) => s.end === next && next < total);
    holdUntil.current = onBreak ? Date.now() + BREAK_S * 1000 : 0;
    setT(next);
  };
  const second = spans[1];
  const marks = [
    { label: "Tip", t: 0 },
    ...(half ? [{ label: "Halftime", t: half.end }] : []),
    ...(second ? [{ label: "2nd half 10:00", t: second.start + 600 }] : []),
    { label: "Last 2:00", t: total - 120 },
    { label: "Final", t: total },
  ];
  const at = describeTime(d, t);

  return (
    <div className="min-h-dvh">
      <header className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 border-b px-3 py-1.5 text-sm md:px-5">
        <span className="font-semibold tracking-wide">LIVE</span>
        <span className="rounded bg-surface px-1.5 py-0.5 text-xs text-muted-foreground">
          Demo replay
        </span>
        <span className="hidden truncate text-muted-foreground lg:inline">
          {d.teams.away.name} at {d.teams.home.name},{" "}
          {new Date(d.game.startsAt ?? "").toLocaleDateString(undefined, {
            month: "short",
            day: "numeric",
            year: "numeric",
          })}
        </span>
        <div className="ml-auto flex items-center gap-1.5">
          <Button
            variant="ghost"
            size="icon"
            className="size-8"
            onClick={() => {
              if (t >= total) seek(0);
              setPlaying(t >= total || !playing);
            }}
            title={playing ? "Pause" : t >= total ? "Replay from tip" : "Play"}
          >
            {playing ? (
              <Pause className="size-4" />
            ) : t >= total ? (
              <RotateCcw className="size-4" />
            ) : (
              <Play className="size-4" />
            )}
            <span className="sr-only">{playing ? "Pause" : "Play"}</span>
          </Button>
          <fieldset className="flex rounded-md border p-0.5">
            <legend className="sr-only">Speed</legend>
            {SPEEDS.map((s) => (
              <button
                key={s}
                type="button"
                aria-pressed={speed === s}
                onClick={() => setSpeed(s)}
                className={cn(
                  "rounded-sm px-1.5 py-0.5 text-xs tabular-nums",
                  speed === s ? "bg-surface text-foreground" : "text-muted-foreground",
                )}
              >
                {s}×
              </button>
            ))}
          </fieldset>
          <ThemeToggle />
        </div>
        <div className="flex w-full items-center gap-3 pb-0.5">
          <label className="flex min-w-0 flex-1 items-center gap-2">
            <span className="w-28 shrink-0 text-xs text-muted-foreground tabular-nums">
              {periodLabel(d.game.program, at.period)} {at.clock}
            </span>
            <input
              type="range"
              min={0}
              max={total}
              step={1}
              value={Math.round(t)}
              onChange={(e) => seek(Number(e.target.value))}
              className="min-w-0 flex-1 accent-primary"
              aria-label="Game time"
            />
          </label>
          <div className="hidden gap-1 md:flex">
            {marks.map((m) => (
              <button
                key={m.label}
                type="button"
                onClick={() => seek(m.t)}
                className="rounded-sm px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-surface hover:text-foreground"
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>
      </header>
      <Game feed={feed as LiveFeed & { snapshot: NonNullable<LiveFeed["snapshot"]> }} />
    </div>
  );
}
