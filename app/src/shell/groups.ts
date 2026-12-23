/**
 * What the sidebar says of each factory: its pages, what waits in it, and whether it can be used
 * here. And which groups the reader has closed, which the browser keeps until its tab is closed.
 */
import { useState } from "react";
import { z } from "zod";
import type { FactoryState, OpenGate, OverviewData } from "../data/reads.ts";
import type { OpenStorage } from "../theme/mode.ts";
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
  /** Open gates of the factory. */
  readonly gates: number;
  readonly health: Health;
  /** The words of its state: what is wrong, or that nothing is. Undefined while it is not known. */
  readonly words: string | undefined;
  /** The branch its files are read from. Null where there is none, undefined while not known. */
  readonly branch: string | null | undefined;
  readonly items: readonly NavigationItem[];
}

/** How many tasks of a factory wait at an open gate: a task may wait at several. */
const waitingIn = (gates: readonly OpenGate[], factory: string) =>
  new Set(
    gates.filter((gate) => gate.factory.id === factory).map((g) => g.taskId),
  ).size;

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
}): FactoryGroup[] {
  const { data, states, viewed, proposals, pluginPages } = props;
  const hidden = new Set(data.problems.map(({ id }) => id));
  // The overview lists those it cannot read last; the states are in the registry's order.
  const place = (id: string) => states?.findIndex((one) => one.id === id) ?? 0;
  const all = [...data.factories, ...data.problems].toSorted(
    (a, b) => place(a.id) - place(b.id),
  );
  return all.map(({ id, name }) => {
    const state = states?.find((one) => one.id === id);
    const { health, words } = healthOf(hidden.has(id), state);
    return {
      id,
      name,
      gates: data.factories.find((one) => one.id === id)?.openGates ?? 0,
      health,
      words,
      branch: states === undefined ? undefined : (state?.branch ?? null),
      items: navigation({
        factory: id,
        counts: {
          waiting: waitingIn(data.gates, id),
          proposals: id === viewed ? proposals : undefined,
        },
        pluginPages,
      }),
    };
  });
}

/** What the end of a group's head says: what waits, else what is wrong, else nothing. */
export function noteOf({ gates, health, words }: FactoryGroup) {
  return {
    waiting: gates > 0 ? `${written(gates)} waiting` : undefined,
    problem: gates > 0 || health === "ok" ? undefined : words,
  };
}

/** Everything a group says in one line, for where only its icon is seen. */
export function wordsOf(group: FactoryGroup): string {
  const { waiting, problem } = noteOf(group);
  const parts = [group.name, waiting, problem ?? group.words];
  return parts
    .filter((part) => part !== undefined && part !== "Can run here")
    .join(", ");
}

const KEY = "ofs-app-groups-closed";

const Kept = z.array(z.string());

function kept(open: OpenStorage): readonly string[] {
  try {
    return Kept.parse(JSON.parse(open().getItem(KEY) ?? "[]"));
  } catch {
    return [];
  }
}

/** The groups that are closed, and what opens or closes one. Every group is open until it is closed. */
export function useClosedGroups(
  open: OpenStorage,
): readonly [closed: ReadonlySet<string>, turn: (id: string) => void] {
  const [closed, setClosed] = useState(() => new Set(kept(open)));
  const turn = (id: string) => {
    const next = new Set(closed);
    if (!next.delete(id)) next.add(id);
    setClosed(next);
    try {
      open().setItem(KEY, JSON.stringify([...next]));
    } catch {
      // The choice holds until the page is closed.
    }
  };
  return [closed, turn];
}
