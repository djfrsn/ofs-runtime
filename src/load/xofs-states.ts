/**
 * The rules of the states a factory names (`x-ofs.states`, docs/execution.md, "States of a task"):
 * every stage exists, one with several ways out says which of them are good, no stage and no mark is
 * named twice, and no state is empty.
 */
import { stageEntries } from "../exec/state-definitions.js";
import type { StageWays } from "../exec/stage-ways.js";
import type { StageEntry } from "../exec/task-states.js";
import type { Diagnostic, JsonObject } from "../model/types.js";
import { diag } from "./codes.js";
import { isObject, isString, objectList, pointer, stringList } from "./json.js";

/** A stage or a mark of a state, with its place in the file. */
interface Part {
  what: string;
  /** Of a stage: the entry it is named by. */
  stage?: StageEntry;
  where: { file: string; pointer: string };
}

function partsOf(state: JsonObject, at: string, file: string): Part[] {
  const place = (key: string, i: number) => ({
    file,
    pointer: pointer(at, key, i),
  });
  return [
    ...stageEntries(state["stages"]).map((stage, i) => ({
      what: `stage ${JSON.stringify(stage.stage)}`,
      stage,
      where: place("stages", i),
    })),
    ...["marks", "personMarks"].flatMap((key) =>
      stringList(state[key]).map((mark, i) => ({
        what: `mark ${JSON.stringify(mark)}`,
        where: place(key, i),
      })),
    ),
  ];
}

/**
 * What is wrong with a stage of a state. A stage with several ways out has to say which are good:
 * the runtime cannot tell the edge of an approval from that of a failure, and a state must not
 * read as reached by the second. An edge back to the stage itself starts it again, so it is none.
 */
function stageProblem(
  { stage, to: good }: StageEntry,
  stages: ReadonlyMap<string, StageWays>,
):
  | { code: "x-ofs/state-unknown-stage" | "x-ofs/state-ways"; is: string }
  | undefined {
  const ways = stages.get(stage);
  if (ways === undefined)
    return {
      code: "x-ofs/state-unknown-stage",
      is: ", which the blueprint does not have",
    };
  const out = ways.to.filter((name) => name !== stage);
  if (good === undefined)
    return out.length < 2
      ? undefined
      : {
          code: "x-ofs/state-ways",
          is: `, which has several ways out (${out.join(", ")}): name those that say its work is good, as { stage: ${stage}, to: [...] }`,
        };
  const all = [...out, ...ways.atLimit];
  const wrong = good.filter((name) => !all.includes(name));
  return wrong.length === 0
    ? undefined
    : {
        code: "x-ofs/state-ways",
        is: ` with ${wrong.map((name) => JSON.stringify(name)).join(", ")} as a way out, which it does not have (${all.join(", ")})`,
      };
}

/** The states of the factory's `ext`; `stages` are those of its expanded blueprint, with their ways out. */
export function checkStates(
  ext: JsonObject,
  stages: ReadonlyMap<string, StageWays>,
  file: string,
): Diagnostic[] {
  const settings = ext["x-ofs"];
  if (!isObject(settings)) return [];
  const out: Diagnostic[] = [];
  const names = new Set<string>();
  /** By what it is and its name: the state that has the part. */
  const holders = new Map<string, string>();
  for (const [index, state] of objectList(settings["states"]).entries()) {
    const at = pointer("/x-ofs/states", index);
    const name = isString(state["name"]) ? state["name"] : "";
    if (names.has(name))
      out.push(
        diag(
          "x-ofs/state-name",
          `two states are named ${JSON.stringify(name)}`,
          { file, pointer: pointer(at, "name") },
        ),
      );
    names.add(name);
    const parts = partsOf(state, at, file);
    if (parts.length === 0)
      out.push(
        diag(
          "x-ofs/state-empty",
          `state ${JSON.stringify(name)} names no stage and no mark, so nothing says when it is reached`,
          { file, pointer: at },
        ),
      );
    for (const { what, stage, where } of parts) {
      const holder = holders.get(what);
      if (holder !== undefined)
        out.push(
          diag(
            "x-ofs/state-part-twice",
            holder === name
              ? `state ${JSON.stringify(name)} names ${what} twice`
              : `${what} is in two states, ${JSON.stringify(holder)} and ${JSON.stringify(name)}: name it in one`,
            where,
          ),
        );
      else holders.set(what, name);
      const wrong =
        stage === undefined ? undefined : stageProblem(stage, stages);
      if (wrong !== undefined)
        out.push(
          diag(
            wrong.code,
            `state ${JSON.stringify(name)} names ${what}${wrong.is}`,
            where,
          ),
        );
    }
  }
  return out;
}
