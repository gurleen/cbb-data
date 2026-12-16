import { cn } from "@cbb/shared/utils";
import { periodShort } from "@/lib/derive";
import { useGame } from "@/lib/game-model";
import { isHeadline, playText } from "@/lib/plays";
import { teamAccent } from "@/lib/team-color";

/** The last few plays, newest first. The Play-by-play tab has the rest. */
export function RecentPlays({ count = 10 }: { count?: number }) {
  const g = useGame();
  const plays = g.s.plays
    .map((p, i) => ({ p, i }))
    .filter(({ p }) => isHeadline(p))
    .slice(-count)
    .reverse();
  return (
    <section aria-label="Recent plays" className="rounded-lg border">
      <h2 className="border-b px-3 py-2 font-semibold">Recent plays</h2>
      {plays.length ? (
        <ol className="divide-y divide-border/60 text-sm">
          {plays.map(({ p, i }) => {
            const team = p.side ? g.s.teams[p.side] : null;
            return (
              <li
                key={i}
                className={cn("flex items-start gap-2 px-3 py-1.5", p.score && "font-medium")}
              >
                <span className="w-14 shrink-0 font-mono text-xs leading-5 text-muted-foreground">
                  {periodShort(g.program, Math.max(1, p.period))} {p.time}
                </span>
                <span
                  className="mt-1.5 size-2 shrink-0 rounded-full"
                  style={{
                    background: team
                      ? teamAccent(team.primaryColor, team.secondaryColor)
                      : "var(--border)",
                  }}
                  title={team?.abbreviation}
                  aria-hidden
                />
                <span className="min-w-0 flex-1">{playText(g, p)}</span>
                {p.score ? (
                  <span className="shrink-0 font-mono text-xs leading-5">
                    {p.score.away}-{p.score.home}
                  </span>
                ) : null}
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="px-3 py-3 text-sm text-muted-foreground">
          No play-by-play yet. It appears when StatCrew is connected.
        </p>
      )}
    </section>
  );
}
