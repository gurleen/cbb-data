"""
Builds the /demo replay: one finished ESPN game turned into StatCrew-style plays that
src/demo/replay.ts plays back. Reads sportsdataverse's season parquet files (the same upstream as
the ETL), so any game with play-by-play works.

    cd etl && uv run python ../live/scripts/build_demo.py --game 401920873 \
        --out ../live/public/demo-data/game.json

--data points at a folder that already holds the parquet files (skips the ~40 MB download).
"""

from __future__ import annotations

import argparse
import json
import re
import tempfile
import urllib.request
from pathlib import Path

import duckdb

BASE = "https://github.com/sportsdataverse/sportsdataverse-data/releases/download"
FILES = {
    "pbp": "espn_mens_college_basketball_pbp/play_by_play_{season}.parquet",
    "schedule": "espn_mens_college_basketball_schedules/mbb_schedule_{season}.parquet",
    "box": "espn_mens_college_basketball_player_boxscores/player_box_{season}.parquet",
}
API = "https://cbb-api.gurleens1628.workers.dev"

SHOT_TYPES = {"LayUpShot": "LAYUP", "DunkShot": "DUNK", "TipShot": "TIPIN", "JumpShot": "JUMPER"}
TURNOVERS = {
    "bad_pass": "BADPASS",
    "out_of_bounds_bad_pass": "BADPASS",
    "lost_ball": "LOSTBALL",
    "out_of_bounds_lost_ball": "LOSTBALL",
    "traveling": "TRAVEL",
    "offensive_foul": "OFFENSIVE",
    "shot_clock": "SHOTCLOCK",
    "unspecified": "",
}


def fetch(season: int, data: Path | None) -> dict[str, Path]:
    out = {}
    folder = data or Path(tempfile.mkdtemp(prefix="demo-"))
    for key, pattern in FILES.items():
        rel = pattern.format(season=season)
        path = folder / Path(rel).name
        if not path.exists():
            print(f"downloading {rel}")
            urllib.request.urlretrieve(f"{BASE}/{rel}", path)
        out[key] = path
    return out


def rows(con: duckdb.DuckDBPyConnection, sql: str, *params) -> list[dict]:
    cur = con.execute(sql, list(params))
    cols = [d[0] for d in cur.description]
    return [dict(zip(cols, r, strict=True)) for r in cur.fetchall()]


def record_before(con, sched: Path, team: int, date: str) -> tuple[dict, dict, str | None]:
    """Overall and conference W-L, and streak, from games finished before `date`."""
    games = rows(
        con,
        f"""select home_id, away_id, home_winner, conference_competition as conf
            from '{sched}' where status_type_completed and game_date < ?::date
              and (home_id = ? or away_id = ?) order by game_date""",
        date,
        team,
        team,
    )
    overall = {"wins": 0, "losses": 0}
    conf = {"wins": 0, "losses": 0}
    results = []
    for g in games:
        won = g["home_winner"] == (g["home_id"] == team)
        overall["wins" if won else "losses"] += 1
        if g["conf"]:
            conf["wins" if won else "losses"] += 1
        results.append(won)
    streak = None
    if results:
        n = 1
        while n < len(results) and results[-n - 1] == results[-1]:
            n += 1
        streak = f"{'W' if results[-1] else 'L'}{n}"
    return overall, conf, streak


def conference_name(team: int, season: int) -> str | None:
    try:
        req = urllib.request.Request(
            f"{API}/v1/mbb/{season}/teams/{team}", headers={"User-Agent": "cbb-live-demo"}
        )
        with urllib.request.urlopen(req, timeout=20) as r:
            doc = json.load(r)
        return (doc["team"].get("conference") or {}).get("short_name")
    except Exception as err:  # noqa: BLE001 - the name is a nicety
        print(f"no conference for {team}: {err}")
        return None


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--game", type=int, required=True, help="ESPN game id")
    ap.add_argument("--season", type=int, default=2027)
    ap.add_argument("--data", type=Path)
    ap.add_argument("--out", type=Path, required=True)
    a = ap.parse_args()

    files = fetch(a.season, a.data)
    con = duckdb.connect()
    [g] = rows(
        con,
        f"""select game_id, game_date::varchar as date, start_date as starts,
              venue_full_name as venue, venue_address_city as city, venue_address_state as state,
              conference_competition as conf,
              home_id, home_location, home_name, home_abbreviation, home_short_display_name,
              home_color, home_alternate_color, home_logo,
              away_id, away_location, away_name, away_abbreviation, away_short_display_name,
              away_color, away_alternate_color, away_logo
            from '{files["schedule"]}' where game_id = ?""",
        a.game,
    )
    side_of = {g["home_id"]: "home", g["away_id"]: "away"}

    box = rows(
        con,
        f"""select athlete_id, athlete_display_name as name, athlete_jersey as jersey,
              athlete_position_abbreviation as pos, athlete_headshot_href as headshot,
              team_id, starter, did_not_play as dnp
            from '{files["box"]}' where game_id = ? order by team_id, starter desc,
              minutes desc nulls last""",
        a.game,
    )
    teams = {}
    starters = {"away": [], "home": []}
    for side in ("away", "home"):
        tid = g[f"{side}_id"]
        overall, conf, streak = record_before(con, files["schedule"], tid, g["date"])
        players = []
        for p in (r for r in box if r["team_id"] == tid):
            first, _, last = (p["name"] or "").partition(" ")
            pid = f"p{p['athlete_id']}"
            players.append(
                {
                    "id": pid,
                    "espnId": str(p["athlete_id"]),
                    "firstName": first,
                    "lastName": last or first,
                    "jersey": p["jersey"] or "",
                    "position": p["pos"] or "",
                    "headshot": p["headshot"],
                }
            )
            if p["starter"]:
                starters[side].append(pid)
        color = lambda c: f"#{c}" if c and not c.startswith("#") else c  # noqa: E731
        teams[side] = {
            "id": f"{g[f'{side}_abbreviation'].lower()}-mbb",
            "espnId": str(tid),
            "name": g[f"{side}_location"],
            "shortName": g[f"{side}_short_display_name"],
            "mascot": g[f"{side}_name"],
            "abbreviation": g[f"{side}_abbreviation"],
            "primaryColor": color(g[f"{side}_color"]),
            "secondaryColor": color(g[f"{side}_alternate_color"]),
            "logo": g[f"{side}_logo"],
            "overall": overall,
            "conference": conf,
            "conferenceName": conference_name(tid, a.season),
            "streak": streak,
            "players": players,
        }
    roster_ids = {p["id"] for t in teams.values() for p in t["players"]}

    pbp = rows(
        con,
        f"""select period_number as period, clock_minutes as m, clock_seconds as s, team_id,
              offense_team_id as off, athlete_id_1 as a1, athlete_id_2 as a2, type_text as kind,
              text, shooting_play as shot, scoring_play as scored, points_attempted as value,
              away_score, home_score, is_free_throw as ft, is_offensive_rebound as oreb,
              turnover_type_std as tov, is_shooting_foul as shooting, is_technical as tech,
              sub_in_player_id as sub_in, sub_out_player_id as sub_out
            from '{files["pbp"]}' where game_id = ? order by order_index""",
        a.game,
    )

    events = []
    names = {p["id"]: p for t in teams.values() for p in t["players"]}

    def pid(athlete) -> str | None:
        key = f"p{int(athlete)}" if athlete is not None else None
        return key if key in roster_ids else None

    for r in pbp:
        period = r["period"]
        clock = int(r["m"] or 0) * 60 + int(float(r["s"] or 0))
        length = 1200 if period <= 2 else 300
        start = (period - 1) * 1200 if period <= 2 else 2400 + (period - 3) * 300
        t = start + length - clock
        side = side_of.get(r["team_id"])
        if r["kind"] in ("ShortTimeOut", "RegularTimeOut", "FullTimeOut") and side is None:
            # "NJIT Timeout": the team is only in the text.
            for s in ("away", "home"):
                if r["text"].startswith(teams[s]["name"]):
                    side = s
        off = side_of.get(r["off"])
        base = {
            "t": t,
            "period": period,
            "time": f"{clock // 60}:{clock % 60:02d}",
            "clock": clock,
            "side": side,
            "off": off,
        }

        def emit(action: str, type_: str = "", who=None, base=base, **extra) -> None:
            events.append({**base, "action": action, "type": type_, "pid": who, **extra})

        kind = r["kind"]
        p1 = pid(r["a1"])
        scored = {"score": {"away": r["away_score"], "home": r["home_score"]}}
        if (
            kind in ("Jumpball", "End Period", "End Game")
            or side is None
            and kind != "OfficialTVTimeOut"
        ):
            continue
        if r["shot"]:
            made = bool(r["scored"])
            if r["ft"]:
                emit(
                    "GOOD" if made else "MISS",
                    "FT",
                    p1,
                    value=1,
                    **(scored if made else {}),
                )
                continue
            value = 3 if r["value"] == 3 else 2
            type_ = "3PTR" if value == 3 else SHOT_TYPES.get(kind, "JUMPER")
            emit(
                "GOOD" if made else "MISS",
                type_,
                p1,
                value=value,
                **(scored if made else {}),
            )
            if made and pid(r["a2"]):
                emit("ASSIST", "", pid(r["a2"]))
        elif "Rebound" in kind:
            if kind == "Dead Ball Rebound":
                emit("REBOUND", "DEADB", None)
            else:
                emit("REBOUND", "OFF" if r["oreb"] else "DEF", p1)
        elif "Turnover" in kind:
            emit("TURNOVER", TURNOVERS.get(r["tov"] or "", (r["tov"] or "").upper()), p1)
        elif kind == "Steal":
            emit("STEAL", "", p1)
        elif kind == "Block Shot":
            emit("BLOCK", "", p1)
        elif "Foul" in kind:
            emit("FOUL", "TECH" if r["tech"] else "SHOOTING" if r["shooting"] else "PERSONAL", p1)
        elif kind == "Substitution":
            if pid(r["sub_out"]):
                emit("SUB", "OUT", pid(r["sub_out"]))
            if pid(r["sub_in"]):
                emit("SUB", "IN", pid(r["sub_in"]))
        elif kind == "OfficialTVTimeOut":
            emit("TIMEOUT", "MEDIA", None)
        elif "TimeOut" in kind:
            emit("TIMEOUT", "30SEC" if kind == "ShortTimeOut" else "FULL", None)
        else:
            print(f"skipped {kind}: {r['text']}")

    for e in events:
        p = names.get(e["pid"]) if e["pid"] else None
        e["uni"] = p["jersey"] if p else "TM"
        e["name"] = f"{p['lastName']}, {p['firstName']}".upper() if p else "TEAM"
        e["team"] = teams[e["side"]]["abbreviation"] if e["side"] else ""

    away, home = teams["away"], teams["home"]
    slug = lambda s: re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")  # noqa: E731
    out = {
        "source": f"ESPN play-by-play, game {a.game}",
        "game": {
            "id": f"demo/{g['date']}/{slug(away['name'])}.at.{slug(home['name'])}",
            "program": "mbb",
            "season": f"{a.season - 1}-{a.season % 100:02d}",
            "startsAt": g["starts"],
            "title": None,
            "conferenceGame": bool(g["conf"]),
            "venue": {"name": g["venue"], "city": g["city"] or "", "state": g["state"] or ""},
            "espnId": str(a.game),
        },
        "teams": teams,
        "starters": starters,
        "periods": max(e["period"] for e in events),
        "events": events,
    }
    a.out.parent.mkdir(parents=True, exist_ok=True)
    a.out.write_text(json.dumps(out, separators=(",", ":")))
    final = [e["score"] for e in events if "score" in e][-1]
    print(
        f"wrote {a.out} ({a.out.stat().st_size // 1024} KB): {away['abbreviation']} at "
        f"{home['abbreviation']}, {len(events)} plays, final {final}"
    )


if __name__ == "__main__":
    main()
