/**
 * Time, cost and agent hours by the place the work ran at (`ofs numbers`, docs/numbers.md): the
 * agents' turns with the cost and the time the spend report counts (`spend.ts`), and the commands
 * the runtime ran for a task. Each counts by the time it returned, whatever became of its task.
 */
import {
  addTurnTime,
  emptyAgentTime,
  type AgentTime,
} from "../model/agent-time.js";
import { placeOf, TurnPlaces } from "../model/place.js";
import { addTurnCost, emptyCost, type CostSum } from "./cost.js";
import type { NumbersEvent } from "./facts.js";
import {
  fieldsOf,
  finiteOf,
  numberOf,
  textOf,
  type PayloadFields,
} from "./payload.js";
import {
  emptyTaskSpend,
  foldTaskSpend,
  SPEND_EVENT_TYPES,
  type TaskSpend,
  type TurnSpend,
} from "./spend.js";

/** The event that ends a command, with the one that started it and carries its place. */
const STARTED_BY = new Map([
  ["command.ended", "command.started"],
  ["finally.ended", "finally.started"],
]);

/** The events that are a command's only one, written when it ended: they carry its place. */
const WHOLE_COMMANDS = ["check.ran", "setup.ran"];

/** Event types `foldTaskPlaces` reads. Readers may fetch only these. */
export const PLACE_EVENT_TYPES: readonly string[] = [
  ...SPEND_EVENT_TYPES,
  "turn.started",
  ...STARTED_BY.values(),
  ...STARTED_BY.keys(),
  ...WHOLE_COMMANDS,
];

/** One command that ended: when, where, and how long it took. */
interface CommandRun {
  place: string;
  at: number;
  ms: number;
}

/** What the numbers by place need of one task, folded from its events in log order. */
export interface TaskPlaces {
  spend: TaskSpend;
  turnPlaces: TurnPlaces;
  /** The turns of `spend` that returned, each with its place. */
  turns: { place: string; turn: TurnSpend }[];
  /** The place of the last start of each kind: a task runs one command at a time. */
  commandPlaces: Map<string, string>;
  commands: CommandRun[];
}

export function emptyTaskPlaces(taskId: string): TaskPlaces {
  return {
    spend: emptyTaskSpend(taskId),
    turnPlaces: new TurnPlaces(),
    turns: [],
    commandPlaces: new Map(),
    commands: [],
  };
}

/** What a payload says of the place, and of which turn it is. */
const placeFields = (payload: PayloadFields) => ({
  sessionKey: textOf(payload["sessionKey"]),
  attempt: numberOf(payload["attempt"]),
  place: textOf(payload["place"]),
});

function foldCommand(
  task: TaskPlaces,
  { type, time }: NumbersEvent,
  payload: PayloadFields,
): void {
  const startedBy = STARTED_BY.get(type);
  if (startedBy === undefined && !WHOLE_COMMANDS.includes(type)) return;
  // A check that passed before on the same commit was counted then, and ran nothing now.
  if (payload["passedBefore"] !== undefined) return;
  const at = Date.parse(time);
  if (Number.isNaN(at)) return;
  const place =
    startedBy === undefined
      ? placeOf(placeFields(payload))
      : (task.commandPlaces.get(startedBy) ?? placeOf({}));
  const ms = Math.max(0, finiteOf(payload["durationMs"]) ?? 0);
  task.commands.push({ place, at, ms });
}

/** Folds one event into `task` (mutates and returns it). Events must come in log order. */
export function foldTaskPlaces(
  task: TaskPlaces,
  event: NumbersEvent,
): TaskPlaces {
  const payload = fieldsOf(event.payload);
  const { length } = task.spend.turns;
  foldTaskSpend(task.spend, event);
  const turn = task.spend.turns[length];
  if (turn !== undefined)
    task.turns.push({ place: task.turnPlaces.of(placeFields(payload)), turn });
  if (event.type === "turn.started")
    task.turnPlaces.start(placeFields(payload));
  else if (event.type === "command.started" || event.type === "finally.started")
    task.commandPlaces.set(event.type, placeOf(placeFields(payload)));
  else foldCommand(task, event, payload);
  return task;
}

/** Time, cost and agent hours of some turns and commands. */
export interface PlaceNumbers {
  /** The recorded time of the turns and of the commands together. */
  timeMs: number;
  /** The agent hours: the time of the turns that returned. */
  agentTime: AgentTime;
  /** The commands the runtime ran for tasks, and how long they took. */
  commandTime: { ms: number; commands: number };
  cost: CostSum;
}

export interface PlacesReport {
  total: PlaceNumbers;
  /** One row for each place something ran at, the most time first. */
  byPlace: (PlaceNumbers & { place: string })[];
}

const emptyNumbers = (): PlaceNumbers => ({
  timeMs: 0,
  agentTime: emptyAgentTime(),
  commandTime: { ms: 0, commands: 0 },
  cost: emptyCost(),
});

function addTurn(sum: PlaceNumbers, turn: TurnSpend): void {
  sum.timeMs += turn.durationMs ?? 0;
  addTurnTime(sum.agentTime, turn);
  addTurnCost(sum.cost, turn.usage);
}

function addCommand(sum: PlaceNumbers, { ms }: CommandRun): void {
  sum.timeMs += ms;
  sum.commandTime.ms += ms;
  sum.commandTime.commands += 1;
}

/** The numbers of what returned at `since` (ms) or later, or of everything without it. */
export function placesReport(
  tasks: Iterable<TaskPlaces>,
  since = Number.NEGATIVE_INFINITY,
): PlacesReport {
  const total = emptyNumbers();
  const places = new Map<string, PlaceNumbers>();
  const sumsOf = (place: string): PlaceNumbers[] => {
    const own = places.get(place) ?? emptyNumbers();
    places.set(place, own);
    return [total, own];
  };
  for (const { turns, commands } of tasks) {
    for (const { place, turn } of turns)
      if (turn.at >= since) for (const sum of sumsOf(place)) addTurn(sum, turn);
    for (const command of commands)
      if (command.at >= since)
        for (const sum of sumsOf(command.place)) addCommand(sum, command);
  }
  const byPlace = [...places]
    .map(([place, numbers]) => ({ place, ...numbers }))
    .toSorted((a, b) => b.timeMs - a.timeMs || a.place.localeCompare(b.place));
  return { total, byPlace };
}

/** What each number of the report means, as `placesReport` computes it. */
export const PLACE_DEFINITIONS = {
  place:
    "The machine a turn or a command ran on, by its short name; one logged before places were recorded is local.",
  time: "The agent hours and the time of the commands together.",
  agentHours:
    "The time of every agent turn that returned, tool calls included, judge turns too. A turn whose time was not recorded adds none and is counted apart.",
  commands:
    "The time of the checks, the commands of command stages and the setup and finally steps that ended; waiting for the work pool before a check or a stage's command is not in it.",
  cost: "What the turns reported. What the runtime estimated for turns that reported none stands beside it, marked ~, and is never added; a turn with neither is counted, not taken as zero.",
} as const satisfies Record<string, string>;
