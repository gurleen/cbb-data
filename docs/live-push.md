# Pushing a game to the live view

The live view (`live/`) shows one game to the broadcast crew. It gets its data from the DTV
graphics server (`gurleen/dtv-graphics-2027`), which pushes snapshots of the game it is running.
This page is the contract for that push. The schema itself is
[`packages/shared/src/live/contract.ts`](../packages/shared/src/live/contract.ts); it validates every
push, so a bad snapshot gets a `400` with the failing fields.

## The request

```
POST https://<live host>/api/push
Authorization: Bearer <LIVE_PUSH_TOKEN>
Content-Type: application/json

{ "version": 1, "sentAt": 1797441881332, "game": {...}, "teams": {...}, "live": {...}, "plays": [...] }
```

* **Whole snapshots, not deltas.** Each push replaces the game's stored state, so a resend or an
  out-of-order retry can't corrupt anything. A mid-game snapshot is about 50-100 KB.
* **When to push:** on every change, throttled to at most 2 per second, plus a heartbeat every
  10-15 seconds while the game is on. The page flags "No update for m:ss" after 45 seconds of
  silence mid-game, so the heartbeat is what keeps a long timeout from looking like an outage.
* **Clocks:** send them exactly as `BasketballLive` holds them (`{ running, remainingMs, since }`),
  with `sentAt` = `Date.now()` on the same machine. The live app shifts `since` by
  `receivedAt - sentAt`, so the graphics PC's clock doesn't need to be right.
* **Which game is shown:** the last game pushed is the active one. Browsers that follow the
  active game switch on their own. The app keeps the 25 most recent games.
* **Removing a test game:** `DELETE /api/push/games/<url-encoded game id>` with the same token.

Responses: `200 {"id", "receivedAt"}`, `400` (validation, with up to 20 issues), `401` (token).

## Fields, and where they come from in the graphics repo

| Snapshot field | Graphics repo source |
|---|---|
| `game.id`, `program`, `startsAt`, `title`, `conferenceGame` | `Game` |
| `game.season` | `Game.seasonId` (`2026-27`) |
| `game.venue` | `Venue` (name, city, state) |
| `teams.{away,home}.id` | `Team.id` |
| `.espnId` | `School.espnId`. **This is the join to season data**: without it the team gets no season stats, ranks or game log |
| `.name`, `.shortName`, `.mascot` | `School` |
| `.abbreviation`, `.primaryColor`, `.secondaryColor`, `.logo` | `TeamView.brand` (school values with the program's `branding` applied) |
| `.overall`, `.conference`, `.streak`, `.nationalRank` | `TeamSeason` |
| `.conferenceRank` | `TeamSeason.rank` |
| `.conferenceName` | `Conference.shortName` of `TeamSeason.conferenceId` |
| `.players[]` | `Player` rows for the team and season |
| `.players[].espnId` | the id in `Player.sourceKey` when it is `espn:<id>`, else null |
| `live` | `BasketballLive`, minus `sport`, `gameId`, `authority` and `overridden` |
| `plays` | the StatCrew feed's `events` (`StatcrewPlay[]`), in file order |
| `linescores` | optional; StatCrew's `<linescore line="24,40">` per team. Without it the app sums plays |

Players are keyed by `Player.id` everywhere (`live.players`, `live.starters`). Plays are joined to
players by jersey (`uni`), as the StatCrew feed already does.

Season data is matched by ESPN id first. A player without one is matched by jersey on the ESPN
roster, then by name, so a missing `espnId` degrades rather than breaks.

## What the app works out itself

From `plays` (and `live.shots` when there are no plays): the linescore, runs, scoring and
field-goal droughts, lead changes and ties, team fouls and bonus (men: 7/10, women: 5 per
quarter), who is on the floor (starters plus `SUB` `IN`/`OUT` plays), and foul trouble. The feed's
`bonus` flag is only used when there are no plays.

## A sketch of the pusher

This is untested against the server and only meant to show the shape. It belongs in a small
module in `apps/server` (or a `packages/live-push` process like the other `live-*` packages) that
watches the active game.

```ts
const URL = process.env.LIVE_PUSH_URL;     // https://<live host>/api/push
const TOKEN = process.env.LIVE_PUSH_TOKEN;
let timer: ReturnType<typeof setTimeout> | null = null;
let last = 0;

/** Call on every live-state, plays or World change for the active game. */
export function schedulePush(build: () => unknown) {
  if (!URL || !TOKEN || timer) return;
  const wait = Math.max(0, 500 - (Date.now() - last));
  timer = setTimeout(async () => {
    timer = null;
    last = Date.now();
    try {
      const res = await fetch(URL, {
        method: "POST",
        headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" },
        body: JSON.stringify(build()),
      });
      if (!res.ok) console.warn(`live push ${res.status}: ${await res.text()}`);
    } catch (err) {
      console.warn(`live push failed: ${(err as Error).message}`); // the next change retries
    }
  }, wait);
}
// Plus setInterval(() => schedulePush(build), 10_000) while a game is active.
```

`build()` assembles the snapshot from the table above, with `version: 1` and `sentAt: Date.now()`.

## Trying it without the graphics server

`live/scripts/simulate.ts` plays a fake game between two real teams and pushes it the same way:

```bash
npm run simulate -w live -- --jump 1500 --speed 10
```
