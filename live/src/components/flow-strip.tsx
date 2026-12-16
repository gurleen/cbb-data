import type { Side } from "@cbb/shared/live";
import { cn } from "@cbb/shared/utils";
import { Flame, Snowflake, TrendingUp } from "lucide-react";
import { type Insight, insights, periodShort } from "@/lib/derive";
import { useGame } from "@/lib/game-model";

/** Runs, droughts and streaks for each team, around the linescore and the game's flow. */
export function FlowStrip() {
  const g = useGame();
  const { s, flow } = g;
  const started = s.live.phase !== "pregame" || g.timeline.length > 0;
  if (!started) return <Pregame />;
  return (
    <section
      aria-label="Game flow"
      className="grid gap-3 border-b px-3 py-3 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] md:items-center md:px-5"
    >
      <Chips side="away" />
      <div className="flex flex-col items-center gap-1.5 max-md:order-first">
        <Linescore />
        <p className="text-xs text-muted-foreground">
          {flow.leadChanges} lead change{flow.leadChanges === 1 ? "" : "s"} · {flow.ties} tie
          {flow.ties === 1 ? "" : "s"}
          {(["away", "home"] as const).map((side) =>
            flow.largestLead[side] ? (
              <span key={side}>
                {" "}
                · {s.teams[side].abbreviation} led by {flow.largestLead[side].margin}
              </span>
            ) : null,
          )}
        </p>
      </div>
      <Chips side="home" />
    </section>
  );
}

function Chips({ side }: { side: Side }) {
  const g = useGame();
  const list = insights(g.program, g.s, side, g.now);
  return (
    <div className={cn("flex flex-wrap items-center gap-1.5", side === "home" && "md:justify-end")}>
      <span className="w-10 text-xs font-semibold text-muted-foreground md:hidden">
        {g.s.teams[side].abbreviation}
      </span>
      {list.length ? (
        list.map((i) => <Chip key={i.kind} insight={i} />)
      ) : (
        <span className="text-xs text-muted-foreground">Nothing notable</span>
      )}
    </div>
  );
}

function Chip({ insight }: { insight: Insight }) {
  const hot = insight.tone === "hot";
  const Icon = insight.kind === "run" ? TrendingUp : hot ? Flame : Snowflake;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-sm",
        hot ? "border-primary/40 bg-primary/10" : "border-border bg-surface",
      )}
    >
      <Icon
        className={cn("size-3.5", hot ? "text-primary" : "text-muted-foreground")}
        aria-hidden
      />
      {insight.text}
    </span>
  );
}

function Linescore() {
  const g = useGame();
  const { s, lines } = g;
  const periods = lines.away.length;
  return (
    <table className="font-mono text-sm">
      <thead>
        <tr className="text-xs text-muted-foreground">
          <th className="pr-3 text-left font-normal" />
          {Array.from({ length: periods }, (_, i) => (
            <th
              // biome-ignore lint/suspicious/noArrayIndexKey: periods are positional
              key={i}
              className={cn(
                "w-8 text-center font-normal",
                i + 1 === s.live.period && "text-foreground",
              )}
            >
              {periodShort(g.program, i + 1)}
            </th>
          ))}
          <th className="w-10 text-center font-normal">T</th>
        </tr>
      </thead>
      <tbody>
        {(["away", "home"] as const).map((side) => (
          <tr key={side}>
            <th className="pr-3 text-left font-sans text-xs font-semibold">
              {s.teams[side].abbreviation}
            </th>
            {lines[side].map((pts, i) => (
              <td
                // biome-ignore lint/suspicious/noArrayIndexKey: periods are positional
                key={i}
                className={cn("text-center", i + 1 > s.live.period && "text-muted-foreground/50")}
              >
                {i + 1 > s.live.period ? "–" : pts}
              </td>
            ))}
            <td className="text-center font-semibold">{s.live.score[side]}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Before the tip: records, ratings and form instead of runs. */
function Pregame() {
  const g = useGame();
  return (
    <section
      aria-label="Pregame"
      className="grid gap-2 border-b px-3 py-3 text-sm md:grid-cols-2 md:px-5"
    >
      {(["away", "home"] as const).map((side) => {
        const r2 = g.season$[side];
        const last = r2.games?.games.filter((x) => x.completed).slice(-5) ?? [];
        return (
          <div
            key={side}
            className={cn(
              "flex flex-wrap items-center gap-x-3 gap-y-1",
              side === "home" && "md:justify-end",
            )}
          >
            <span className="font-semibold">{g.s.teams[side].abbreviation}</span>
            {r2.team?.ratings ? (
              <span className="text-muted-foreground">
                Net {r2.team.ratings.net_rtg?.toFixed(1) ?? "—"}
                {r2.team.ranks.net_rtg ? ` (#${r2.team.ranks.net_rtg})` : ""} · Pace{" "}
                {r2.team.ratings.pace?.toFixed(1) ?? "—"}
              </span>
            ) : null}
            {last.length ? (
              <span className="inline-flex gap-0.5" title="Last 5 games">
                {last.map((x) => (
                  <span
                    key={x.game_id}
                    className={cn(
                      "w-4 rounded-sm text-center text-xs font-semibold",
                      x.result === "W"
                        ? "bg-positive/20 text-positive"
                        : "bg-negative/15 text-negative",
                    )}
                  >
                    {x.result}
                  </span>
                ))}
              </span>
            ) : null}
          </div>
        );
      })}
    </section>
  );
}
