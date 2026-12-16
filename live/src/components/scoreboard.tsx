import { type LiveTeam, remainingAt, type Side } from "@cbb/shared/live";
import { TeamLogo } from "@cbb/shared/team-logo";
import { cn } from "@cbb/shared/utils";
import { useEffect, useRef, useState } from "react";
import { bonusFor, formatClock, statusText } from "@/lib/derive";
import { useGame } from "@/lib/game-model";
import { useNow } from "@/lib/live-socket";
import { teamAccent } from "@/lib/team-color";

/** The score, clock and situation: always on screen (sticky), readable from across a table. */
export function Scoreboard() {
  const g = useGame();
  const { s } = g;
  const live = s.live;
  const running = live.clock.running || !!live.shotClock?.running;
  const now = useNow(g.skew, running, 100);
  const remaining = remainingAt(live.clock, now);
  const shot =
    live.shotClock && ["live", "pregame"].includes(live.phase)
      ? remainingAt(live.shotClock, now)
      : null;
  const status = statusText(g.program, s, now);
  const showClock = !["final", "halftime", "pregame"].includes(live.phase);
  const margin = live.score.home - live.score.away;

  return (
    <section
      aria-label="Scoreboard"
      className="sticky top-0 z-30 grid h-[var(--board-h)] grid-cols-[minmax(0,1fr)_auto_auto_auto_minmax(0,1fr)] items-center gap-2 border-b bg-background/95 px-3 backdrop-blur md:gap-5 md:px-5"
    >
      <TeamBlock side="away" />
      <Score side="away" />
      <div className="flex min-w-[88px] flex-col items-center md:min-w-[150px]" aria-live="off">
        {showClock ? (
          <span
            className={cn(
              "font-mono text-2xl leading-none font-semibold md:text-5xl",
              remaining < 60_000 && live.clock.running && "text-live",
            )}
          >
            {formatClock(remaining)}
          </span>
        ) : null}
        <span
          className={cn(
            "mt-1 text-xs font-medium tracking-wide text-muted-foreground uppercase md:text-sm",
            !showClock && "text-base text-foreground md:text-xl",
          )}
        >
          {status}
        </span>
        <span className="mt-0.5 flex items-center gap-2 text-xs text-muted-foreground">
          {shot !== null ? (
            <span className={cn("font-mono", shot <= 5_000 && "text-warn")} title="Shot clock">
              SC {Math.ceil(shot / 1000)}
            </span>
          ) : null}
          {margin !== 0 && live.phase !== "pregame" ? (
            <span className="max-md:hidden">
              {s.teams[margin > 0 ? "home" : "away"].abbreviation} by {Math.abs(margin)}
            </span>
          ) : null}
        </span>
      </div>
      <Score side="home" />
      <TeamBlock side="home" />
    </section>
  );
}

function Score({ side }: { side: Side }) {
  const { s } = useGame();
  const value = s.live.score[side];
  const flash = useFlash(value);
  const has = s.live.possession === side;
  return (
    <div
      className={cn("relative flex items-center gap-1.5", side === "home" && "flex-row-reverse")}
    >
      <span
        className={cn(
          "rounded-md px-1 font-mono text-4xl leading-none font-semibold md:text-6xl",
          flash && "flash",
        )}
      >
        <span className="sr-only">{s.teams[side].abbreviation} </span>
        {value}
      </span>
      <span
        className={cn("text-xs text-primary md:text-sm", !has && "invisible")}
        title="Possession"
      >
        <span aria-hidden>{side === "away" ? "◀" : "▶"}</span>
        {has ? <span className="sr-only">has possession</span> : null}
      </span>
    </div>
  );
}

function TeamBlock({ side }: { side: Side }) {
  const g = useGame();
  const t: LiveTeam = g.s.teams[side];
  const r2 = g.season$[side].team;
  const record =
    t.overall ?? (r2?.record ? { wins: r2.record.wins, losses: r2.record.losses } : null);
  const conf = t.conference ?? r2?.record?.conference ?? null;
  const confName = t.conferenceName ?? r2?.team.conference?.short_name ?? null;
  const logo = t.logo ?? r2?.team.logo ?? null;
  const timeouts = g.s.live.timeouts?.[side];
  const fouls = g.fouls?.[side];
  const bonus = bonusFor(g.program, g.s, g.fouls, side);
  const home = side === "home";

  return (
    <div
      className={cn(
        // Phones: logo over abbreviation over the situation line, centred. Wider: a row, hugging the score.
        "flex min-w-0 flex-col items-center gap-1 text-center md:flex-row md:gap-3",
        home
          ? "md:flex-row-reverse md:justify-self-start md:text-right"
          : "md:justify-self-end md:text-left",
      )}
    >
      <div className="relative shrink-0">
        <TeamLogo src={logo} size={64} className="max-md:size-10" />
        <span
          className="absolute -bottom-1 left-0 h-1 w-full rounded-full"
          style={{ background: teamAccent(t.primaryColor, t.secondaryColor) }}
          aria-hidden
        />
      </div>
      <div className="min-w-0">
        <div
          className={cn(
            "flex items-baseline gap-1.5 max-md:justify-center",
            home && "md:flex-row-reverse",
          )}
        >
          {t.nationalRank ? (
            <span className="text-xs text-muted-foreground">#{t.nationalRank}</span>
          ) : null}
          <span className="truncate text-sm leading-tight font-semibold md:hidden">
            {t.abbreviation}
          </span>
          <span className="truncate text-lg font-semibold max-md:hidden">
            {t.shortName || t.name}
          </span>
        </div>
        <div className="truncate text-xs text-muted-foreground max-md:hidden">
          {record ? `${record.wins}-${record.losses}` : null}
          {conf && confName ? ` · ${conf.wins}-${conf.losses} ${confName}` : null}
          {t.streak ? ` · ${t.streak}` : null}
        </div>
        <div
          className={cn(
            "mt-1 flex items-center gap-2 text-xs max-md:mt-0.5 max-md:flex-wrap max-md:justify-center max-md:gap-x-1.5 max-md:gap-y-0.5 md:gap-3",
            home && "md:flex-row-reverse",
          )}
        >
          {timeouts !== undefined ? <Timeouts left={timeouts} /> : null}
          {fouls !== undefined ? (
            <span className="text-muted-foreground" title="Team fouls this half/period">
              <span className="max-md:hidden">Fouls </span>
              <span className="font-mono text-foreground">{fouls}</span>
              <span className="md:hidden">F</span>
            </span>
          ) : null}
          {bonus !== "none" ? (
            <span
              className="rounded-sm bg-warn/15 px-1 font-medium text-warn"
              title="Shooting free throws on non-shooting fouls"
            >
              {bonus === "double" && g.program === "mbb" ? "DBL BONUS" : "BONUS"}
            </span>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function Timeouts({ left }: { left: number }) {
  const total = Math.max(4, left);
  return (
    <span className="inline-flex items-center gap-0.5" title={`${left} timeouts left`}>
      <span className="sr-only">{left} timeouts left</span>
      {Array.from({ length: total }, (_, i) => (
        <span
          // biome-ignore lint/suspicious/noArrayIndexKey: fixed pips
          key={i}
          className={cn(
            "h-1.5 w-2.5 rounded-full md:w-3",
            i < left ? "bg-foreground/80" : "bg-border",
          )}
          aria-hidden
        />
      ))}
    </span>
  );
}

/** True for a moment after `value` changes (not on first render). */
export function useFlash(value: unknown): boolean {
  const prev = useRef(value);
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (prev.current === value) return;
    prev.current = value;
    setOn(false);
    const raf = requestAnimationFrame(() => setOn(true));
    const t = setTimeout(() => setOn(false), 1600);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(t);
    };
  }, [value]);
  return on;
}
