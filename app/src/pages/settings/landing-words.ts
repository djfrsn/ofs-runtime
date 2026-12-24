/** What the Landing tab says of what the factory's file sets, as words. Nothing here draws. */
import type { ReactNode } from "react";
import type { LandingData, RedData } from "./reads.ts";

interface Way {
  readonly value: string;
  readonly label: string;
  readonly aside?: string;
  readonly detail: string;
  readonly more?: ReactNode;
}

/** The branch changes land on, by its name; `main` where the file names none. */
export const branchOf = (landing: LandingData | null | undefined) =>
  landing?.base ?? "main";

const upper = (word: string) => word.slice(0, 1).toUpperCase() + word.slice(1);

/** `a`, `a and b`, `a, b and c`. */
export function listed(names: readonly string[]): string {
  const last = names.at(-1) ?? "";
  return names.length < 2
    ? last
    : `${names.slice(0, -1).join(", ")} and ${last}`;
}

/** The line under "How a change lands". */
export function reachesWords(landing: LandingData | null | undefined): string {
  const names = landing?.repositories ?? [];
  const where = names.length === 0 ? "" : ` in ${listed(names)}`;
  return `The last check before a finished change reaches ${branchOf(landing)}${where}.`;
}

/**
 * The ways a change lands: the two of the design, and one of the two it does not draw where the
 * file sets that one.
 */
export function landingWays(main: string, by: string | undefined): Way[] {
  const ways: Way[] = [
    {
      value: "queue",
      label: "Merge queue",
      detail: `The forge checks it again and merges. Slower, and ${main} only gets a change that passed on top of everything before it.`,
    },
    {
      value: "direct",
      label: "The factory's own check",
      detail: `The factory runs the check itself and pushes. Faster, and it relies on the watch below to catch a red ${main}.`,
    },
  ];
  if (by === "merge")
    ways.push({
      value: by,
      label: "Merge without a queue",
      detail: `The factory waits for the forge's checks and merges the pull request itself. ${upper(main)} may have moved since those checks ran.`,
    });
  if (by === "person")
    ways.push({
      value: by,
      label: "A person merges",
      detail:
        "The factory waits until somebody has merged the pull request on the forge.",
    });
  return ways;
}

/** What to know of a change that is pushed on the factory's own check. */
export function ownCheckWords(landing: LandingData): string {
  const main = branchOf(landing);
  const first = `No other system checks a change before it is pushed to ${main}.`;
  const { red } = landing;
  if (red?.does === undefined || red.watch?.on !== true) return first;
  return red.does === "ask"
    ? `${first} If ${main} turns red, "Ask me" below puts it in your Inbox and nothing is undone until you answer.`
    : `${first} If ${main} turns red, the watch below acts first.`;
}

/** The line under the choice of the early checks. */
export const EARLY_WORDS = {
  off: "Off: review comes back alone, and a fault on another system shows up after shipping.",
  wait: "The checks start when the implementer finishes. Review and checks come back together.",
};

/**
 * What can happen first when the branch is red, with what belongs in the card of a team's script.
 * The default is that of the scripts, so it is said only where the file `set`s one of them.
 */
export const redWays = (
  main: string,
  set: boolean,
  more?: ReactNode,
): readonly Way[] => [
  {
    value: "ask",
    label: "Ask me",
    ...(set && { aside: "default" }),
    detail: `It waits in your Inbox. Nothing is undone until you answer; ${main} can stay red while it waits.`,
  },
  {
    value: "revert",
    label: "Revert first",
    detail: `${upper(main)} is green again as soon as the revert lands. The change comes off ${main}, and landing it again is up to you.`,
  },
  {
    value: "fix",
    label: "Fix forward first",
    detail: `A task starts to fix ${main} on top of the change. The work stays, and ${main} stays red until the fix lands.`,
  },
  {
    value: "custom",
    label: "Custom",
    detail:
      "Your team's own script decides what happens. The factory runs it and does what it says.",
    more,
  },
];

/** What follows from what is done first; nothing for a way that says it all itself. */
export function redWords(does: string, main: string): string | undefined {
  if (does === "revert")
    return `If the revert does not apply, or the check still fails with it, a task fixes ${main} forward instead.`;
  if (does === "fix")
    return `The fix task waits for a free slot like any other task, and ${main} stays red until it lands.`;
  return undefined;
}

/** Why nothing would start when the branch turns red; nothing when its watch is on. */
export function watchWords(red: RedData, main: string): string | undefined {
  if (red.watch === undefined)
    return `No automation of this factory watches ${main}, so none of this starts by itself.`;
  return red.watch.on
    ? undefined
    : `The automation ${red.watch.automation} that watches ${main} is switched off, so none of this starts by itself.`;
}
