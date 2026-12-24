/** The name of a state of the work pool's model, by which the explorer finds it again. */
import type { State } from "./work-model.js";

const STATUSES = ["idle", "waiting", "holding", "dead"] as const;
const parties = new Map<string, number>();

/** A number of its own for each party's name. */
function partyNumber(party: string): number {
  const known = parties.get(party) ?? parties.size;
  parties.set(party, known);
  return known;
}

/**
 * One string for one state: a character for each number of it, as every step makes one and looks
 * it up. The number of rows is one of them, the requesters are as many in every state of one run,
 * and the turns come last, so no two states of a run share a string.
 */
export function keyOf(state: State): string {
  const { size, deaths, silences, resizes, rows, requesters, turns } = state;
  const codes = [size, deaths, silences, resizes, rows.length];
  for (const row of rows) {
    const flags =
      (row.aged ? 1 : 0) +
      (row.late ? 2 : 0) +
      (row.shut ? 4 : 0) +
      (row.silent ? 8 : 0);
    codes.push(row.r, (row.granted ?? -1) + 1, flags, row.ran);
  }
  for (const q of requesters)
    codes.push(STATUSES.indexOf(q.status), (q.told ?? -1) + 1, q.asked);
  for (const party of turns) codes.push(partyNumber(party));
  return String.fromCharCode(...codes);
}
