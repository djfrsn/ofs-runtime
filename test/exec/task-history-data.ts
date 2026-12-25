/**
 * A task's history as data, the factory it happens in, the words a failure tells it in, and the rules that the log it leaves
 * is held to. `task-history.ts` plays one.
 */
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { OfsEvent } from "../../src/exec/events.js";
import { TERMINAL_STATUSES } from "../../src/exec/store.js";
import type { EffectiveFactory } from "../../src/model/types.js";
import { makeFactory, type StageSpec } from "./helpers.js";

/** The stages of the factory besides `write`, which an agent works: each part can be left out. */
export interface Parts {
  /** A check after `write`. */
  check: boolean;
  /** A stage `wait`, whose command may ask to be run again two hours later. */
  command: boolean;
  /** A stage `publish` with a gate that lets the task end, sends it back or cancels it. */
  gate: boolean;
}

export type TurnDoes = "done" | "nonsense" | "asks" | "breaks";
export type CommandDoes = "succeeds" | "waits" | "fails";

/** What the work of a task comes to, in order; what is left out goes well. */
export interface Outcomes {
  turns: TurnDoes[];
  checks: ("passes" | "fails")[];
  commands: CommandDoes[];
}

type Says = "ship" | "again" | "drop" | "maybe" | "";

/** What a person does to a task. */
export type Act =
  | { do: "cancel" }
  | { do: "retry" }
  | { do: "rename"; name: string }
  /** `back`: how many openings before the newest one the answer is for. */
  | { do: "answer"; says: Says; back: number };

/** What happens while a runner works, once it has saved a step or got a result `at` times. */
export interface During {
  at: number;
  act: Act | { do: "kill" };
}

export type Step = { task: number } & (
  | Act
  | { do: "run"; during: During[] }
  /** The time a waiting command is due comes. */
  | { do: "wait" }
);

export interface History {
  steps: Step[];
  /** How many tasks there are. A step of one that is not there is of one that is. */
  tasks: 1 | 2;
  parts: Parts;
  /** Of each task: two tasks get the same, each at its own pace. */
  outcomes: Outcomes;
}

const WAIT_SECONDS = 2 * 60 * 60;
/** Where a command reads the code it ends with. */
export const EXIT_FILE = "exit-code";

/** The factory with the parts it has; its command reads what it ends with from a file in `home`. */
export function factoryOf(parts: Parts, home: string): EffectiveFactory {
  const exits = join(home, EXIT_FILE).replaceAll("\\", "/");
  const afterWait = parts.gate ? "publish" : "end";
  const write: StageSpec = {
    worker: "writer",
    gates: {
      ask: {
        prompt: "Decide.",
        outputs: "The decision.",
        x: { openIf: "requested" },
      },
    },
    x: {
      maxAttempts: 1,
      maxVisits: 2,
      checks: parts.check ? [{ name: "fits", run: "fits" }] : [],
    },
    to: parts.command ? "wait" : afterWait,
  };
  const wait: StageSpec = {
    worker: "writer",
    x: {
      run: {
        shell: "sh",
        command: `read -r code < "${exits}"; exit "$code"`,
        exitCodes: { 0: "success", 75: "retry" },
        retry: { intervalSeconds: WAIT_SECONDS, maxRuns: 3 },
      },
    },
    to: afterWait,
  };
  const publish: StageSpec = {
    worker: "writer",
    gates: {
      release: {
        prompt: "Release it?",
        outputs: "The choice.",
        x: { answers: ["ship", "again", "drop"], cancel: ["drop"] },
      },
    },
    x: { maxAttempts: 1 },
    to: [
      { to: "end", x: { when: { gate: "release", equals: "ship" } } },
      { to: "write", x: { when: { gate: "release", equals: "again" } } },
    ],
  };
  return makeFactory({
    name: "history",
    // The same for every history: a factory's id is made from it, and nothing is read there.
    root: join(tmpdir(), "ofs-history-checkout"),
    workers: { writer: { role: "foreman" } },
    blueprint: {
      worker: "writer",
      start: "write",
      stages: Object.fromEntries([
        ["write", write],
        ...(parts.command ? [["wait", wait] as const] : []),
        ...(parts.gate ? [["publish", publish] as const] : []),
      ]),
    },
  });
}

// ---------------------------------------------------------------------------
// The rules, read from a task's log
// ---------------------------------------------------------------------------

interface GateAnswers {
  /** The gate that waits for an answer. */
  open?: string;
  /** Set at the first answer to a gate that did not wait for one. */
  fault?: string;
}

/** What the log says of the answers to the task's gates. */
export function gateAnswers(events: readonly OfsEvent[]): GateAnswers {
  let open: string | undefined;
  for (const { type, payload } of events) {
    if (type === "gate.opened" || type === "gate.reopened")
      open = payload.gateId;
    else if (type === "gate.answered") {
      if (payload.gateId !== open)
        return {
          fault: `gate ${payload.gate} was answered at an opening that was over`,
        };
      open = undefined;
    }
  }
  return open === undefined ? {} : { open };
}

const ENDS: readonly string[] = TERMINAL_STATUSES.map((end) => `task.${end}`);
/** What a task that has ended does no more. */
const WORK: readonly string[] = [
  "turn.started",
  "command.started",
  "check.ran",
  "output.accepted",
  "visit.counted",
  "gate.opened",
];

/** What is wrong with the task's ends: only a retry takes one back, and no work follows one. */
export function endFault(
  events: readonly OfsEvent[],
  status: string | undefined,
): string | undefined {
  let end: string | undefined;
  for (const { type } of events) {
    if (type === "task.retried") end = undefined;
    else if (end !== undefined && [...ENDS, ...WORK].includes(type))
      return `its log holds ${type} after ${end}`;
    else if (ENDS.includes(type)) end = type;
  }
  const shown = ENDS.find((type) => type === `task.${status}`);
  return end === shown
    ? undefined
    : `it is ${status}, and the end its log holds is ${end ?? "none"}`;
}

/** Work an agent, a check or a command does, by the names the log has for it. */
export interface Work {
  what: string;
  stage: string | undefined;
  visit: number | undefined;
  /** The attempt of the visit, or the run of its command. */
  nth?: number | undefined;
  afterGate?: string | undefined;
}

export const named = ({ what, stage, visit, nth, afterGate }: Work): string =>
  `${what} of ${stage}, visit ${visit}, number ${nth}${afterGate === undefined ? "" : `, after gate ${afterGate}`}`;

/**
 * The work whose result the log holds and that is not to be done again. The retry of a failed task
 * asks for the stage it goes on in again, with its attempts from 1; any retry starts the runs of a
 * waiting command again.
 */
export function savedWork(events: readonly OfsEvent[]): ReadonlySet<string> {
  /** Each with its stage. */
  const saved = new Map<string, string | undefined>();
  const runs = new Set<string>();
  let failed = false;
  for (const { type, stage, payload } of events) {
    if (type === "task.failed") failed = true;
    else if (type === "task.cancelled") failed = false;
    else if (type === "task.retried") {
      runs.clear();
      const { phase } = payload.position;
      const again = failed && "stage" in phase ? phase.stage : undefined;
      for (const [work, of] of saved) if (of === again) saved.delete(work);
    } else if (type === "turn.completed") {
      const { visit, attempt: nth, afterGate } = payload;
      saved.set(named({ what: "turn", stage, visit, nth, afterGate }), stage);
    } else if (type === "check.ran") {
      const { visit, attempt: nth } = payload;
      saved.set(named({ what: "check", stage, visit, nth }), stage);
    } else if (type === "command.ended") {
      const { visit, run: nth, result } = payload;
      runs.add(named({ what: "command", stage, visit, nth }));
      // No later run of a visit whose command succeeded either.
      if (result === "success")
        saved.set(named({ what: "command", stage, visit }), stage);
    }
  }
  return new Set([...saved.keys(), ...runs]);
}

// ---------------------------------------------------------------------------
// A history in words
// ---------------------------------------------------------------------------

export function actWords(act: During["act"]): string {
  switch (act.do) {
    case "kill":
      return "the runner is killed";
    case "cancel":
      return "a person cancels it";
    case "retry":
      return "a person retries it";
    case "rename":
      return act.name === ""
        ? "a person takes its name away"
        : `a person renames it "${act.name}"`;
    case "answer": {
      const which =
        act.back === 0
          ? "its newest gate"
          : `the gate opened ${act.back} before its newest one`;
      return `a person answers "${act.says}" to ${which}`;
    }
  }
}

function stepWords(step: Step): string {
  if (step.do === "wait") return "the time its command waits for comes";
  if (step.do !== "run") return actWords(step);
  const during = step.during.map(
    ({ at, act }) => `; at save or result ${at}, ${actWords(act)}`,
  );
  return `a runner runs it${during.join("")}`;
}

const list = (items: readonly string[]): string =>
  items.join(", ") || "all go well";

/** The history as a person reads it, with the data a plain test plays it from. */
export function historyWords(history: History): string {
  const { steps, tasks, parts, outcomes } = history;
  const stages = [
    `write (an agent${parts.check ? ", then a check" : ""})`,
    ...(parts.command ? ["wait (a command)"] : []),
    ...(parts.gate ? ["publish (an agent, then the gate release)"] : []),
  ];
  return [
    `The factory: ${stages.join(" -> ")}`,
    `Turns: ${list(outcomes.turns)}; checks: ${list(outcomes.checks)}; commands: ${list(outcomes.commands)}`,
    ...steps.map(
      (step, at) =>
        `${at + 1}. Task ${(step.task % tasks) + 1}: ${stepWords(step)}`,
    ),
    `Then ${tasks === 1 ? "the task" : "each of the two tasks"} is run until it ends or waits for a person.`,
    `As data: ${JSON.stringify(history)}`,
  ].join("\n");
}
