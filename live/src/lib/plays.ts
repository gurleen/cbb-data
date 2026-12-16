import type { Play } from "@cbb/shared/live";
import { checkName, describePlay } from "./derive";
import { displayName, type GameModel } from "./game-model";

/** The roster's name for a play's player, else StatCrew's check name. */
export function playerFor(g: GameModel, play: Play): string {
  if (play.uni === "TM" || !play.side) return "Team";
  const p = g.byJersey[play.side].get(play.uni);
  return p ? displayName(p) : checkName(play.name);
}

export function playText(g: GameModel, play: Play): string {
  return describePlay(play, playerFor(g, play));
}

/** Plays worth showing in a short feed: no subs, no assists/steals on their own line. */
export function isHeadline(play: Play): boolean {
  return !["SUB"].includes(play.action);
}
