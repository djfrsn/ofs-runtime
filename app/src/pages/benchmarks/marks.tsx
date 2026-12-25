/** What tells the configurations of a run apart on its page: the colour of each, and its mark. */
import { AgentBox, AgentMark, ModelMark } from "../../kit/agent-mark.tsx";
import type { RunData, SuiteData } from "./reads.ts";

/** The colour of a configuration by its place in the run: as the board has the first three. */
const SERIES = [1, 3, 4, 2, 5, 6];

export const seriesOf = (run: RunData, name: string) =>
  SERIES[run.configurations.findIndex((one) => one.name === name)] ?? 6;

/** The one thing all of them are; undefined when there is none, or more than one. */
const only = (names: readonly string[]) =>
  new Set(names).size === 1 ? names[0] : undefined;

/**
 * The agent a configuration ran, or where it names only a model, the model. A report has the
 * overrides as one line of words, so their parts are those of the suite's own file, and only while
 * it says the same as the report. A configuration that names neither, or several, has neither.
 */
function ranOn(
  one: { readonly name: string; readonly overrides: string } | undefined,
  suite: SuiteData | undefined,
) {
  const parts =
    suite?.configurations.find(
      ({ name, overrides }) =>
        name === one?.name && overrides === one.overrides,
    )?.parts ?? [];
  const harnesses = parts.flatMap((part) => part.harness ?? []);
  const model =
    harnesses.length > 0
      ? undefined
      : only(parts.flatMap((part) => part.model ?? []));
  return { harness: only(harnesses), model };
}

/** The mark in a line of text, before the name of the configuration. */
export function markOf(...of: Parameters<typeof ranOn>) {
  const { harness, model } = ranOn(...of);
  if (harness !== undefined) return <AgentMark adapter={harness} />;
  return model === undefined ? undefined : <ModelMark model={model} />;
}

/** The mark in a box, before the name of the one that is named first. */
export function boxOf(...of: Parameters<typeof ranOn>) {
  const { harness } = ranOn(...of);
  return harness === undefined ? undefined : <AgentBox adapter={harness} />;
}
