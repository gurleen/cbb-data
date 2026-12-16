# live

An internal live view of one basketball game, for the broadcast crew. The DTV graphics server
pushes the game (score, clock, box score, play-by-play from AllSport and StatCrew), and the page
adds season context from this repo's R2 data: season averages, highs, D-I ranks, recent games.

It is one Cloudflare Worker (`cbb-live`):

* the React page (static assets, Vite),
* `/api/*` (Hono): password sign-in, the push endpoint, a proxy to `cbb-api` for season data
  (open without a session, since cbb-api is public anyway),
* one Durable Object (`LiveHub`) that stores pushed games and fans each push out to browsers
  over WebSockets.

The push format is in [`docs/live-push.md`](../docs/live-push.md).

## What's on the page

* **Scoreboard** (always on screen): score, clock, period, shot clock, possession, timeouts, team
  fouls, bonus.
* **Game flow:** linescore, lead changes and ties, largest leads, and each team's current run,
  scoring or field-goal drought, and hot or cold shooting.
* **Box score:** both teams side by side (one at a time on a phone), with season PPG next to
  tonight's points, who's on the floor, foul trouble, and DD/TD and season-high badges. Leaders
  and the last 10 plays sit alongside.
* **Team comparison:** tonight against each team's season averages and D-I ranks, plus record
  splits, last 5 games and top scorers.
* **Play-by-play:** a margin chart, then every play by period, with runs, lead changes and ties
  marked. Filter by period, team, scoring plays.
* **Player card** (click any player): tonight's line, tonight vs season with highs and D-I ranks,
  callouts like "ties season high" or "2 rebounds from a double-double", last 5 games, tonight's
  plays, career.

## Demo

`/demo` replays a finished game through the real page, with no sign-in. Nothing links to it. It
opens 8 minutes into the second half at real speed; the header has play/pause, 1×/4×/16×, a
scrubber, and jumps to tip, halftime and the last two minutes.

The game is `public/demo-data/game.json`: Drexel's 62-50 win at NJIT on Dec 13, 2026, built from
ESPN's play-by-play (via sportsdataverse) by `scripts/build_demo.py`. `src/demo/replay.ts` turns
it into the snapshot the graphics server would have sent at any moment. Its final box score
matches ESPN's (`src/demo/replay.test.ts`). To swap in another game, pass its ESPN id:

```bash
cd ../etl && uv run python ../live/scripts/build_demo.py --game 401920873 --out ../live/public/demo-data/game.json
```

## Setup

Secrets, once per deploy target:

```bash
npx wrangler secret put LIVE_PASSWORD
```

```bash
npx wrangler secret put LIVE_PUSH_TOKEN
```

`LIVE_PASSWORD` is what the crew types. Sessions last 14 days, and changing the password signs
everyone out. `LIVE_PUSH_TOKEN` goes in the graphics server's config. Login attempts are limited
to 10 a minute per IP.

`.github/workflows/live.yml` deploys on pushes to `main` that touch `live/` or `packages/shared/`.

## Local development

From the repo root, `npm ci`, then:

```bash
cd live
```

```bash
cp .dev.vars.example .dev.vars
```

```bash
npm run dev
```

That serves on `localhost:3100` (password from `.dev.vars`). In another terminal, push a fake
game: two real teams from cbb-api, played out at 10x speed, starting 1,500 game seconds in.

```bash
npm run simulate -- --jump 1500 --speed 10
```

`--away`/`--home` take ESPN team ids, `--sport wbb` plays quarters, `--once` pushes one snapshot
and exits. Other scripts: `npm test`, `npm run typecheck`, `npm run lint`, `npm run build`,
`npm run cf-typegen` (after changing `wrangler.jsonc`).
