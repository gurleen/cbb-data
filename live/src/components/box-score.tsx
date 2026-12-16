import { EMPTY_LINE, type LivePlayer, type Side, type StatLine } from "@cbb/shared/live";
import { TeamLogo } from "@cbb/shared/team-logo";
import { cn } from "@cbb/shared/utils";
import { doubleCount, type FoulLevel, foulTrouble, pct } from "@/lib/derive";
import { displayName, type GameModel, useGame } from "@/lib/game-model";
import { seasonHighs } from "@/lib/season-data";
import { teamAccent } from "@/lib/team-color";

interface Row {
  player: LivePlayer;
  line: StatLine;
  starter: boolean;
  played: boolean;
}

/** Starters in their order, then the bench by minutes; players with no line yet sit at the bottom. */
export function boxRows(g: GameModel, side: Side): Row[] {
  const team = g.s.teams[side];
  const starters = g.s.live.starters[side];
  const rows = team.players.map((player) => {
    const line = g.s.live.players[player.id];
    return {
      player,
      line: line ?? EMPTY_LINE,
      starter: starters.includes(player.id),
      played:
        !!line &&
        (line.min > 0 || line.pts + line.reb + line.ast + line.pf + line.fga + line.to > 0),
    };
  });
  const rank = (r: Row) => (r.starter ? 0 : r.played ? 1 : 2);
  return rows.sort(
    (a, b) =>
      rank(a) - rank(b) ||
      (a.starter && b.starter
        ? starters.indexOf(a.player.id) - starters.indexOf(b.player.id)
        : 0) ||
      b.line.min - a.line.min ||
      b.line.pts - a.line.pts ||
      Number(a.player.jersey || 99) - Number(b.player.jersey || 99),
  );
}

const FOUL_CLASS: Record<FoulLevel, string> = {
  ok: "",
  warn: "text-warn font-semibold",
  danger: "bg-negative/15 text-negative font-semibold",
  out: "bg-negative text-white font-semibold",
};

const NUM = "px-1 text-right font-mono tabular-nums 2xl:px-1.5";

export function BoxScore({ side }: { side: Side }) {
  const g = useGame();
  const team = g.s.teams[side];
  const rows = boxRows(g, side);
  const shown = rows.filter((r) => r.starter || r.played);
  const dnp = rows.filter((r) => !r.starter && !r.played);
  const t = g.s.live.team[side];
  const floor = g.floor?.[side];
  const roster = g.season$[side].roster;
  const logo = team.logo ?? g.season$[side].team?.team.logo;

  return (
    <section aria-label={`${team.name} box score`} className="min-w-0 rounded-lg border">
      <header className="flex items-center gap-2 border-b px-3 py-2">
        <span
          className="h-4 w-1 rounded-full"
          style={{ background: teamAccent(team.primaryColor, team.secondaryColor) }}
          aria-hidden
        />
        <TeamLogo src={logo} size={20} />
        <h2 className="truncate font-semibold">{team.name}</h2>
        <span className="ml-auto font-mono text-lg font-semibold">{g.s.live.score[side]}</span>
      </header>
      <div className="scroll-thin overflow-x-auto">
        <table className="w-full min-w-[590px] border-collapse text-sm">
          <thead>
            <tr className="border-b text-xs text-muted-foreground">
              <th className="sticky left-0 z-10 bg-background py-1.5 pr-2 pl-3 text-left font-medium">
                Player
              </th>
              <th className={cn(NUM, "font-medium")}>MIN</th>
              <th className={cn(NUM, "font-medium text-foreground")}>PTS</th>
              <th className={cn(NUM, "font-medium")} title="Season points per game">
                avg
              </th>
              <th className={cn(NUM, "font-medium")}>REB</th>
              <th className={cn(NUM, "font-medium")}>AST</th>
              <th className={cn(NUM, "font-medium")}>FG</th>
              <th className={cn(NUM, "font-medium")}>3PT</th>
              <th className={cn(NUM, "font-medium")}>FT</th>
              <th className={cn(NUM, "font-medium")}>STL</th>
              <th className={cn(NUM, "font-medium")}>BLK</th>
              <th className={cn(NUM, "font-medium")}>TO</th>
              <th className={cn(NUM, "pr-3 font-medium")}>PF</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r, i) => {
              const r2 = roster.get(r.player.id);
              const doc = r2 ? g.playerDocs.get(r2.player_id) : undefined;
              const highs = doc ? seasonHighs(doc.games) : null;
              const onFloor = floor?.has(r.player.id);
              const foul = foulTrouble(g.program, g.s.live.period, r.line.pf);
              const dd = doubleCount(r.line);
              const atHigh = highs && r.line.pts > 0 && r.line.pts >= highs.pts;
              const firstBench = !r.starter && i > 0 && shown[i - 1].starter;
              return (
                <tr
                  key={r.player.id}
                  className={cn(
                    "group h-[var(--row-h)] cursor-pointer border-b border-border/60 hover:bg-surface-hover",
                    firstBench && "border-t-2 border-t-border",
                  )}
                  onClick={() => g.openPlayer(side, r.player.id)}
                >
                  <td className="sticky left-0 z-10 bg-background py-1 pr-2 pl-3 group-hover:bg-surface-hover">
                    <button
                      type="button"
                      className="flex max-w-[190px] items-center gap-2 text-left"
                      onClick={(e) => {
                        e.stopPropagation();
                        g.openPlayer(side, r.player.id);
                      }}
                    >
                      <span
                        className={cn(
                          "size-1.5 shrink-0 rounded-full",
                          onFloor ? "bg-positive" : "bg-transparent",
                        )}
                        title={onFloor ? "On the floor" : undefined}
                        aria-hidden
                      />
                      {onFloor ? <span className="sr-only">On the floor,</span> : null}
                      <span className="w-6 shrink-0 text-right font-mono text-xs text-muted-foreground">
                        {r.player.jersey}
                      </span>
                      <span className="truncate font-medium">{displayName(r.player)}</span>
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {r.player.position}
                      </span>
                      {dd >= 2 ? (
                        <Badge title={dd >= 3 ? "Triple-double" : "Double-double"}>
                          {dd >= 3 ? "TD" : "DD"}
                        </Badge>
                      ) : null}
                      {atHigh ? <Badge title={`Season high is ${highs.pts}`}>SH</Badge> : null}
                    </button>
                  </td>
                  <td className={cn(NUM, "text-muted-foreground")}>{r.line.min || "–"}</td>
                  <td className={cn(NUM, "text-base font-semibold")}>{r.line.pts}</td>
                  <td className={cn(NUM, "text-xs text-muted-foreground")}>
                    {r2?.ppg?.toFixed(1) ?? ""}
                  </td>
                  <td className={NUM}>{r.line.reb}</td>
                  <td className={NUM}>{r.line.ast}</td>
                  <td className={NUM}>
                    {r.line.fgm}-{r.line.fga}
                  </td>
                  <td className={NUM}>
                    {r.line.tpm}-{r.line.tpa}
                  </td>
                  <td className={NUM}>
                    {r.line.ftm}-{r.line.fta}
                  </td>
                  <td className={NUM}>{r.line.stl}</td>
                  <td className={NUM}>{r.line.blk}</td>
                  <td className={NUM}>{r.line.to}</td>
                  <td className={cn(NUM, "pr-3")}>
                    <span
                      className={cn(
                        "inline-block min-w-5 rounded-sm px-1 text-center",
                        FOUL_CLASS[foul],
                      )}
                      title={
                        foul === "out"
                          ? "Fouled out"
                          : foul === "danger"
                            ? "4 fouls"
                            : foul === "warn"
                              ? "Foul trouble"
                              : undefined
                      }
                    >
                      {r.line.pf}
                    </span>
                  </td>
                </tr>
              );
            })}
            <tr className="h-[var(--row-h)] bg-surface font-medium">
              <td className="sticky left-0 z-10 bg-surface py-1 pr-2 pl-3">Team</td>
              <td className={NUM} />
              <td className={cn(NUM, "text-base font-semibold")}>{t.pts}</td>
              <td className={NUM} />
              <td className={NUM}>{t.reb}</td>
              <td className={NUM}>{t.ast}</td>
              <td className={NUM}>
                {t.fgm}-{t.fga}
              </td>
              <td className={NUM}>
                {t.tpm}-{t.tpa}
              </td>
              <td className={NUM}>
                {t.ftm}-{t.fta}
              </td>
              <td className={NUM}>{t.stl}</td>
              <td className={NUM}>{t.blk}</td>
              <td className={NUM}>{t.to}</td>
              <td className={cn(NUM, "pr-3")}>{t.pf}</td>
            </tr>
            <tr className="text-xs text-muted-foreground">
              <td className="sticky left-0 z-10 bg-background py-1 pr-2 pl-3">Pct</td>
              <td colSpan={5} />
              <td className={NUM}>{pct(t.fgm, t.fga)}</td>
              <td className={NUM}>{pct(t.tpm, t.tpa)}</td>
              <td className={NUM}>{pct(t.ftm, t.fta)}</td>
              <td colSpan={4} />
            </tr>
          </tbody>
        </table>
      </div>
      {dnp.length ? (
        <p className="border-t px-3 py-2 text-xs text-muted-foreground">
          <span className="font-medium">No stats yet: </span>
          {dnp.map((r, i) => (
            <span key={r.player.id}>
              {i > 0 ? ", " : ""}
              <button
                type="button"
                className="hover:text-foreground"
                onClick={() => g.openPlayer(side, r.player.id)}
              >
                {r.player.jersey ? `#${r.player.jersey} ` : ""}
                {r.player.lastName}
              </button>
            </span>
          ))}
        </p>
      ) : null}
    </section>
  );
}

function Badge({ children, title }: { children: string; title: string }) {
  return (
    <span
      title={title}
      className="shrink-0 rounded-sm bg-primary/15 px-1 text-[10px] leading-4 font-semibold text-primary"
    >
      {children}
    </span>
  );
}
