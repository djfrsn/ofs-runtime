/** Made-up states of a factory, and how far a task is in them. Every name is made up. */
import type {
  PartStanding,
  StatePart,
  TaskStates,
} from "../../../src/exec/states-types.ts";

/** A state by its name and its parts; the name of a mark begins with `+`. */
export type MadeUpState = readonly [name: string, parts: readonly string[]];

export const THREE_STATES: readonly MadeUpState[] = [
  ["Tested", ["unit-tests", "browser-tests", "review"]],
  ["Merged", ["approve-merge", "merge"]],
  ["Done", ["+checks-on-main", "+in-a-release"]],
];

const LETTERS = {
  green: "o",
  running: "r",
  waiting: "w",
  failed: "f",
  open: "-",
  "not-needed": "n",
} satisfies Record<PartStanding, string>;

const isStanding = (word: string): word is PartStanding => word in LETTERS;
const standingOf = (letter: string) =>
  Object.keys(LETTERS)
    .filter(isStanding)
    .find((word) => LETTERS[word] === letter) ?? "open";

/** `far` has a letter for each part, a word for each state: "ooo w- --". */
export function madeUpStates(
  far: string,
  names: readonly MadeUpState[] = THREE_STATES,
  /** Why a mark says that it failed. */
  reason?: string,
): TaskStates {
  const words = far.split(" ");
  let isReached = true;
  const states = names.map(([name, parts], at) => {
    const all = parts.map((part, n): StatePart => {
      const is = standingOf(words[at]?.charAt(n) ?? "-");
      const isMark = part.startsWith("+");
      return {
        name: isMark ? part.slice(1) : part,
        kind: isMark ? "mark" : "stage",
        is,
        ...(isMark && is === "failed" && reason !== undefined && { reason }),
      };
    });
    const needed = all.filter(({ is }) => is !== "not-needed");
    const green = needed.filter(({ is }) => LETTERS[is] === "o").length;
    isReached &&= green === needed.length;
    // As the server says it: a state that needs nothing is not reached, and holds none back.
    return {
      name,
      reached: isReached && green > 0,
      green,
      of: needed.length,
      parts: all,
    };
  });
  const reached = states.findLast((state) => state.reached)?.name;
  return { states, ...(reached !== undefined && { reached }) };
}
