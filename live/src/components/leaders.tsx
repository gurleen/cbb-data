import type { Side, StatLine } from "@cbb/shared/live";
import { shortName, useGame } from "@/lib/game-model";
import { boxRows } from "./box-score";

const STATS: { key: keyof StatLine; label: string }[] = [
  { key: "pts", label: "PTS" },
  { key: "reb", label: "REB" },
  { key: "ast", label: "AST" },
];

/** Tonight's leader in each headline stat, per team. */
export function Leaders() {
  return (
    <section aria-label="Leaders" className="rounded-lg border">
      <h2 className="border-b px-3 py-2 font-semibold">Leaders</h2>
      <table className="w-full text-sm">
        <tbody>
          {STATS.map((stat) => (
            <tr key={stat.key} className="border-b border-border/60 last:border-0">
              <th className="w-12 px-3 py-2 text-left text-xs font-medium text-muted-foreground">
                {stat.label}
              </th>
              {(["away", "home"] as const).map((side) => (
                <Leader key={side} side={side} stat={stat.key} />
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function Leader({ side, stat }: { side: Side; stat: keyof StatLine }) {
  const g = useGame();
  const rows = boxRows(g, side).filter((r) => (r.line[stat] ?? 0) > 0);
  const best = rows.sort((a, b) => (b.line[stat] ?? 0) - (a.line[stat] ?? 0))[0];
  return (
    <td className="px-2 py-2">
      {best ? (
        <button
          type="button"
          className="flex w-full items-baseline gap-1.5 text-left hover:text-primary"
          onClick={() => g.openPlayer(side, best.player.id)}
        >
          <span className="font-mono text-base font-semibold">{best.line[stat]}</span>
          <span className="truncate">{shortName(best.player)}</span>
          <span className="text-xs text-muted-foreground">{g.s.teams[side].abbreviation}</span>
        </button>
      ) : (
        <span className="text-muted-foreground">–</span>
      )}
    </td>
  );
}
