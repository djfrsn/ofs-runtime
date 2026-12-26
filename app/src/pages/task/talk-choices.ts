/**
 * What a reader opened and closed in a conversation, kept by the names of its rows while it is open.
 * A row is drawn anew when it goes into a row of several, or into that of a helper agent, as the
 * turn goes on or ends; it then stands as it was left.
 */
import { createContext, useContext, useEffect, useState } from "react";
import {
  type FoldRow,
  foldIdOf,
  type Row,
  type RunRow,
  runIdOf,
} from "./talk-rows.ts";

/** What a row shows under itself. */
export type Shows = "result" | "json" | "nothing";

type Choices = Map<string, Shows>;

export const TalkChoices = createContext<Choices | undefined>(undefined);

export const newChoices = (): Choices => new Map();

/** A row of several has a name for each of its calls: the end of a turn may take it apart. */
export const namesOfRun = ({ calls }: RunRow): readonly string[] =>
  calls.map(({ id }) => runIdOf(id));

export const namesOfFold = ({ calls, run }: FoldRow): readonly string[] => [
  ...calls.map(({ id }) => foldIdOf(id)),
  ...(run === undefined ? [] : namesOfRun(run)),
];

const isOpen = (choices: Choices, id: string) =>
  (choices.get(id) ?? "nothing") !== "nothing";

/** Whether the reader opened one of these rows, or one inside them. */
function anyOpened(choices: Choices, rows: readonly Row[]): boolean {
  return rows.some((row) => {
    if (row.row === "run")
      return (
        namesOfRun(row).some((id) => isOpen(choices, id)) ||
        anyOpened(choices, row.calls)
      );
    if (row.row === "fold")
      return (
        namesOfFold(row).some((id) => isOpen(choices, id)) ||
        anyOpened(choices, row.rows)
      );
    return (
      isOpen(choices, row.id) ||
      (row.row === "call" && anyOpened(choices, row.inside))
    );
  });
}

/**
 * What the row of these names shows: as it began, until a hand changes it. A row that came to hold
 * one that was opened is open, so that it is still seen.
 */
export function useShows(
  names: readonly string[],
  byItself: boolean,
  inside: readonly Row[] = [],
) {
  const choices = useContext(TalkChoices);
  const [chosen, choose] = useState(() =>
    names.map((name) => choices?.get(name)).find((one) => one !== undefined),
  );
  if (
    chosen === undefined &&
    choices !== undefined &&
    anyOpened(choices, inside)
  )
    choose("result");
  useEffect(() => {
    if (chosen !== undefined)
      for (const name of names) choices?.set(name, chosen);
  }, [choices, chosen, names]);
  const shows = chosen ?? (byItself ? "result" : "nothing");
  const turned = (to: Shows) => ({
    open: shows === to,
    onTurn: () => choose(shows === to ? "nothing" : to),
  });
  return { shows, result: turned("result"), json: turned("json") };
}
