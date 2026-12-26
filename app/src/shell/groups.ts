/**
 * What the sidebar says of each factory: its pages, what waits in it, and whether it can be used
 * here. And which group is open.
 */
import { useEffect, useState } from "react";
import type { FactoryState, OpenGate, OverviewData } from "../data/reads.ts";
import type { OpenStorage } from "../theme/mode.ts";
import type { Shows } from "./experimental.ts";
import {
  type NavigationItem,
  navigation,
  type PluginPage,
  written,
} from "./navigation.ts";

/** What the mark at a factory's icon says. `unknown` until the server has said. */
export type Health = "ok" | "cannot-run" | "errors" | "hidden" | "unknown";

export interface FactoryGroup {
  readonly id: string;
  readonly name: string;
  /**
   * Its tasks that the Tasks page lists under Running, by id, without those that are paused. One that
   * waits to run a step again is not among them.
   */
  readonly running: readonly string[];
  /** How many of its tasks wait for a person. */
  readonly waiting: number;
  readonly health: Health;
  /** The words of its state: what is wrong, or that nothing is. Undefined while it is not known. */
  readonly words: string | undefined;
  /** The branch its files are read from. Null where there is none, undefined while not known. */
  readonly branch: string | null | undefined;
  readonly items: readonly NavigationItem[];
}

/**
 * How many tasks of a factory wait on a person: at an open gate, where a task may wait at several, or
 * for a merge.
 */
const waitingIn = (
  gates: readonly OpenGate[],
  { id, listed }: OverviewData["factories"][number],
) =>
  new Set([
    ...gates.filter((gate) => gate.factory.id === id).map((g) => g.taskId),
    ...(listed?.waiting ?? []),
  ]).size;

/** How many tasks of every factory run, wait to run a step again and wait on a person. */
export function workOf({ factories, gates, machine }: OverviewData) {
  const sum = (count: (one: OverviewData["factories"][number]) => number) =>
    factories.reduce((all, one) => all + count(one), 0);
  return {
    // An older server does not say which tasks run.
    running: factories.every(({ listed }) => listed !== undefined)
      ? sum(({ listed }) => listed?.running.length ?? 0)
      : machine.slotsUsed,
    waiting: sum(({ listed }) => listed?.retrying.length ?? 0),
    onYou: sum((one) => waitingIn(gates, one)),
  };
}

function healthOf(
  hidden: boolean,
  state: FactoryState | undefined,
): Pick<FactoryGroup, "health" | "words"> {
  if (hidden) return { health: "hidden", words: "Can't be shown" };
  if (state === undefined) return { health: "unknown", words: undefined };
  if (state.errors > 0)
    return {
      health: "errors",
      words: state.errors === 1 ? "1 error" : `${written(state.errors)} errors`,
    };
  return state.canRun
    ? { health: "ok", words: "Can run here" }
    : { health: "cannot-run", words: "Can't run here" };
}

/** A group for every factory of the overview, in its order; one that cannot be read is among them. */
export function groupsOf(props: {
  readonly data: OverviewData;
  readonly states: readonly FactoryState[] | undefined;
  /** The factory the reader is in, and how many of its proposals await an answer. */
  readonly viewed: string | undefined;
  readonly proposals: number | undefined;
  readonly pluginPages: readonly PluginPage[];
  /** The pages plugins add to one factory: those of the factory of the address. */
  readonly added?:
    | { factory: string; pages: readonly PluginPage[] }
    | undefined;
  /** Whether a page is shown (`experimental.ts`). */
  readonly shows: Shows;
}): FactoryGroup[] {
  const { data, states, viewed, proposals, pluginPages, added, shows } = props;
  const hidden = new Set(data.problems.map(({ id }) => id));
  // The overview lists those it cannot read last; the states are in the registry's order.
  const place = (id: string) => states?.findIndex((one) => one.id === id) ?? 0;
  const all = [...data.factories, ...data.problems].toSorted(
    (a, b) => place(a.id) - place(b.id),
  );
  return all.map(({ id, name }) => {
    const shown = data.factories.find((one) => one.id === id);
    const state = states?.find((one) => one.id === id);
    const { health, words } = healthOf(hidden.has(id), state);
    return {
      id,
      name,
      running: shown?.listed?.running ?? [],
      waiting: shown === undefined ? 0 : waitingIn(data.gates, shown),
      health,
      words,
      branch: states === undefined ? undefined : (state?.branch ?? null),
      items: navigation({
        factory: id,
        proposals: id === viewed ? proposals : undefined,
        pluginPages:
          id === added?.factory
            ? [...pluginPages, ...added.pages]
            : pluginPages,
        shows,
      }),
    };
  });
}

/** What is wrong with a factory, in words; nothing for one that can be used here. */
export const problemOf = ({ health, words }: FactoryGroup) =>
  health === "ok" ? undefined : words;

/** What stands after each count of a factory's tasks, for who does not see its mark. */
export const WORK_WORDS = { running: "running", waiting: "waiting on you" };

/** Both counts of a factory's tasks in words, what runs first; a zero is not said. */
export const workWords = (running: number, waiting: number): string =>
  [
    running > 0 ? `${written(running)} ${WORK_WORDS.running}` : "",
    waiting > 0 ? `${written(waiting)} ${WORK_WORDS.waiting}` : "",
  ]
    .filter((words) => words !== "")
    .join(", ");

/** What a group says in one line where only its icon is seen: what waits there, and what is wrong. */
export const wordsOf = (group: FactoryGroup): string =>
  [group.name, workWords(0, group.waiting), problemOf(group)]
    .filter((part) => part)
    .join(", ");

const KEY = "ofs-app-group-open";

function kept(open: OpenStorage): string | undefined {
  try {
    return open().getItem(KEY) ?? undefined;
  } catch {
    return undefined;
  }
}

/**
 * Which group is open: one at a time, as an accordion. The factory the reader is in opens when the
 * reader comes to it; a click on a head opens another or closes the open one. Where the reader is in
 * no factory, the one that was open last stays so, which the browser keeps until its tab is closed.
 * Until anything has chosen one, `first` is open. The answer is the id of the open group, or an
 * empty text when the reader closed it.
 */
export function useOpenGroup(
  open: OpenStorage,
  viewed: string | undefined,
  first: string | undefined,
): readonly [opened: string, turn: (id: string) => void] {
  const [chosen, setChosen] = useState(() => viewed ?? kept(open));
  const [seen, setSeen] = useState(viewed);
  if (seen !== viewed) {
    setSeen(viewed);
    if (viewed !== undefined) setChosen(viewed);
  }
  useEffect(() => {
    if (chosen === undefined) return;
    try {
      open().setItem(KEY, chosen);
    } catch {
      // The choice holds until the page is closed.
    }
  }, [open, chosen]);
  const opened = chosen ?? first ?? "";
  return [opened, (id) => setChosen(opened === id ? "" : id)];
}
