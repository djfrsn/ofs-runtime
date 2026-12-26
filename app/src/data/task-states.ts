/**
 * How far a task is in the states of its factory (`src/exec/states-types.ts`), as the pages read it
 * and as they say it. The names are the factory's; a task without states has none of this.
 */
import { z } from "zod";
import type { PartStanding } from "../../../src/exec/states-types.ts";
import type { ShownState, StateStand } from "../kit/states.tsx";
import type { StandingTask } from "./doing-facts.ts";
import { waitOf } from "./under-way.ts";

/** The server's word for how a part stands, and the page's. */
const PART_WORDS = {
  green: "passed",
  running: "running",
  waiting: "waiting",
  failed: "failed",
  open: "open",
  "not-needed": "not-needed",
} as const satisfies Record<PartStanding, string>;

const isStanding = (word: string): word is PartStanding =>
  Object.hasOwn(PART_WORDS, word);

const PartIs = z.string().transform((word, read) => {
  if (isStanding(word)) return PART_WORDS[word];
  read.addIssue(`${word} is no standing this page knows`);
  return z.NEVER;
});

const Part = z.object({
  name: z.string(),
  kind: z.enum(["stage", "mark"]),
  is: PartIs,
  reason: z.string().optional(),
});

const State = z.object({
  name: z.string(),
  reached: z.boolean(),
  green: z.number(),
  of: z.number(),
  parts: z.array(Part),
});

/** A field of a task; none where the server says it in a way this page does not know. */
export const States = z
  .object({ reached: z.string().optional(), states: z.array(State) })
  .optional()
  .catch(undefined);

export type StatesData = NonNullable<z.infer<typeof States>>;
export type StateData = z.infer<typeof State>;
export type PartData = z.infer<typeof Part>;

/** The states of a task; undefined where its factory names none. */
export const statesOf = (task: {
  readonly states?: StatesData | undefined;
}): StatesData | undefined =>
  task.states === undefined || task.states.states.length === 0
    ? undefined
    : task.states;

const ENDED: ReadonlySet<string> = new Set([
  "completed",
  "failed",
  "cancelled",
]);

/** Whether the task goes on only when a person does something. */
const waitsOnPerson = (task: StandingTask) =>
  !ENDED.has(task.status) &&
  ((task.holds?.length ?? 0) > 0 ||
    task.status === "waiting_gate" ||
    waitOf(task) === "person");

export const hasFailed = ({ parts }: StateData) =>
  parts.some(({ is }) => is === "failed");

function standOf(state: StateData, task: StandingTask): StateStand {
  if (state.reached) return "done";
  if (hasFailed(state)) return "fail";
  const isAt = state.parts.some(
    ({ is }) => is === "running" || is === "waiting",
  );
  if (isAt && waitsOnPerson(task)) return "wait";
  const goesOn = task.status !== "failed" && task.status !== "cancelled";
  return goesOn && (state.green > 0 || (isAt && task.status !== "queued"))
    ? "run"
    : "open";
}

/** The states in the factory's order, each with its mark and how much of it is there. */
export const shownStates = (
  { states }: StatesData,
  task: StandingTask,
): readonly ShownState[] =>
  states.map((state) => ({
    name: state.name,
    stand: standOf(state, task),
    count: state.of === 0 ? "Not needed" : `${state.green} of ${state.of}`,
  }));
