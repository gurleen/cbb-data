import type { Side } from "@cbb/shared/live";
import { cn } from "@cbb/shared/utils";
import { useState } from "react";
import { GameProvider, useGame, useGameModel } from "@/lib/game-model";
import { type LiveFeed, useLiveFeed, useNow } from "@/lib/live-socket";
import { BoxScore, type BoxSort, DEFAULT_SORT } from "./box-score";
import { FlowStrip } from "./flow-strip";
import { Leaders } from "./leaders";
import { PlayByPlay } from "./play-by-play";
import { PlayerCard } from "./player-card";
import { RecentPlays } from "./recent-plays";
import { Scoreboard } from "./scoreboard";
import { TeamCompare } from "./team-compare";
import { TopBar } from "./top-bar";

type Tab = "box" | "teams" | "plays";
const TABS: { id: Tab; label: string }[] = [
  { id: "box", label: "Box score" },
  { id: "teams", label: "Team comparison" },
  { id: "plays", label: "Play-by-play" },
];

export function GameScreen({ onSignedOut }: { onSignedOut: () => void }) {
  const [game, setGame] = useState<string | null>(() =>
    new URL(location.href).searchParams.get("game"),
  );
  const feed = useLiveFeed(game, onSignedOut);

  const pick = (id: string | null) => {
    setGame(id);
    const url = new URL(location.href);
    if (id) url.searchParams.set("game", id);
    else url.searchParams.delete("game");
    history.replaceState(null, "", url);
  };

  return (
    <div className="min-h-dvh">
      <TopBar feed={feed} game={game} onPick={pick} onSignedOut={onSignedOut} />
      {feed.snapshot ? (
        <Game feed={feed as LiveFeed & { snapshot: NonNullable<LiveFeed["snapshot"]> }} />
      ) : (
        <Waiting feed={feed} following={!game} />
      )}
    </div>
  );
}

function Waiting({ feed, following }: { feed: LiveFeed; following: boolean }) {
  return (
    <main className="mx-auto grid max-w-md place-items-center px-6 py-24 text-center">
      <div className="space-y-2">
        <h1 className="text-xl font-semibold">
          {feed.status === "open" ? "No game right now" : "Connecting…"}
        </h1>
        <p className="text-muted-foreground">
          {following
            ? "This page updates on its own once the game starts."
            : "No data for this game yet. Pick another game above, or follow the active one."}
        </p>
      </div>
    </main>
  );
}

export function Game({
  feed,
}: {
  feed: LiveFeed & { snapshot: NonNullable<LiveFeed["snapshot"]> };
}) {
  const s = feed.snapshot;
  const running = s.live.clock.running;
  const now = useNow(feed.skew, running, 1000);
  const [tab, setTab] = useState<Tab>("box");
  const [mobileSide, setMobileSide] = useState<Side>("away");
  const [card, setCard] = useState<{ side: Side; id: string } | null>(null);
  const model = useGameModel(s, now, feed.skew, (side, id) => setCard({ side, id }));

  return (
    <GameProvider value={model}>
      <Scoreboard />
      <FlowStrip />
      <nav
        className="sticky top-[var(--board-h)] z-20 flex gap-1 border-b bg-background/95 px-3 backdrop-blur md:px-5"
        aria-label="Views"
      >
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            aria-current={tab === t.id ? "page" : undefined}
            className={cn(
              "-mb-px border-b-2 px-3 py-2.5 text-sm font-medium whitespace-nowrap",
              tab === t.id
                ? "border-primary text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {t.label}
          </button>
        ))}
      </nav>
      <main className="px-3 py-4 md:px-5">
        {tab === "box" ? <BoxTab side={mobileSide} onSide={setMobileSide} /> : null}
        {tab === "teams" ? <TeamCompare /> : null}
        {tab === "plays" ? <PlayByPlay /> : null}
      </main>
      <PlayerCard card={card} onClose={() => setCard(null)} />
    </GameProvider>
  );
}

function BoxTab({ side, onSide }: { side: Side; onSide: (s: Side) => void }) {
  const { s } = useGame();
  const [sort, setSort] = useState<BoxSort>(DEFAULT_SORT);
  return (
    <div className="grid gap-4 *:min-w-0 2xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_340px]">
      {/* Phones: one team at a time. */}
      <div className="flex gap-1 rounded-md border bg-surface p-1 md:hidden" role="tablist">
        {(["away", "home"] as const).map((x) => (
          <button
            key={x}
            type="button"
            role="tab"
            aria-selected={side === x}
            onClick={() => onSide(x)}
            className={cn(
              "flex-1 rounded-sm py-1.5 text-sm font-medium",
              side === x ? "bg-background text-foreground shadow-sm" : "text-muted-foreground",
            )}
          >
            {s.teams[x].abbreviation}
          </button>
        ))}
      </div>
      <div className="grid gap-x-4 gap-y-2 *:min-w-0 xl:grid-cols-2 2xl:col-span-2">
        <SortBar sort={sort} onSort={setSort} />
        <div className={cn(side !== "away" && "max-md:hidden")}>
          <BoxScore side="away" sort={sort} onSort={setSort} />
        </div>
        <div className={cn(side !== "home" && "max-md:hidden")}>
          <BoxScore side="home" sort={sort} onSort={setSort} />
        </div>
      </div>
      <aside className="grid content-start items-start gap-4 *:min-w-0 lg:grid-cols-2 2xl:grid-cols-1">
        <Leaders />
        <RecentPlays />
      </aside>
    </div>
  );
}

const COLUMN_NAMES: Record<string, string> = {
  name: "name",
  min: "minutes",
  pts: "points",
  avg: "season average",
  reb: "rebounds",
  ast: "assists",
  fg: "field goals",
  tp: "3-pointers",
  ft: "free throws",
  stl: "steals",
  blk: "blocks",
  to: "turnovers",
  pf: "fouls",
};

/** Row order for both box scores: a base order, or a column when one is picked. */
function SortBar({ sort, onSort }: { sort: BoxSort; onSort: (s: BoxSort) => void }) {
  const bases = [
    { id: "starters", label: "Starters first" },
    { id: "floor", label: "On floor first" },
  ] as const;
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs xl:col-span-2">
      <fieldset className="flex rounded-md border p-0.5">
        <legend className="sr-only">Row order</legend>
        {bases.map((b) => {
          const on = !sort.key && sort.base === b.id;
          return (
            <button
              key={b.id}
              type="button"
              aria-pressed={on}
              onClick={() => onSort({ base: b.id, key: null, dir: "desc" })}
              className={cn(
                "rounded-sm px-2 py-1",
                on
                  ? "bg-surface font-medium text-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {b.label}
            </button>
          );
        })}
      </fieldset>
      <span className="text-muted-foreground">
        {sort.key
          ? `Sorted by ${COLUMN_NAMES[sort.key]}, ${sort.key === "name" ? (sort.dir === "asc" ? "A to Z" : "Z to A") : sort.dir === "asc" ? "low to high" : "high to low"}.`
          : "Pick a column to sort."}
      </span>
    </div>
  );
}
