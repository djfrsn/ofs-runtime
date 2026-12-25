/** The work of `ofs numbers`; `src/cli/commands/numbers.ts` declares the command. */
import type { Store } from "../../exec/store.js";
import {
  emptyTaskPlaces,
  foldTaskPlaces,
  PLACE_DEFINITIONS,
  PLACE_EVENT_TYPES,
  placesReport,
  type PlaceNumbers,
  type TaskPlaces,
} from "../../numbers/places.js";
import { readEventBody } from "../../ui/server/event-body.js";
import type { CliContext } from "../context.js";
import { EXIT } from "../exit.js";
import { sinceTime, withReadHome } from "../read-home.js";
import { json } from "../shared.js";

export interface NumbersFlags {
  factory?: string;
  since?: string;
  json?: boolean;
}

function tasksOf(store: Store): Iterable<TaskPlaces> {
  const tasks = new Map<string, TaskPlaces>();
  for (const row of store.rawEvents({ types: PLACE_EVENT_TYPES })) {
    const event = readEventBody(row.body);
    if (event === undefined) continue;
    const task = tasks.get(row.taskId) ?? emptyTaskPlaces(row.taskId);
    tasks.set(row.taskId, foldTaskPlaces(task, event));
  }
  return tasks.values();
}

const hours = (ms: number) => `${(ms / 3_600_000).toFixed(2)}h`;

/** `$1.20, ~$0.30 estimated, turns with neither: 2`: only the parts there are. */
function costText({ cost }: PlaceNumbers): string {
  const parts = [
    ...(cost.usd === null ? [] : [`$${cost.usd.toFixed(2)}`]),
    ...(cost.estimatedUsd === null
      ? []
      : [`~$${cost.estimatedUsd.toFixed(2)} estimated`]),
    ...(cost.notReported === 0
      ? []
      : [`turns with neither: ${cost.notReported}`]),
  ];
  return parts.length === 0 ? "no turn" : parts.join(", ");
}

function rowText(name: string, numbers: PlaceNumbers): string {
  const { agentTime, commandTime } = numbers;
  const untimed =
    agentTime.notRecorded === 0
      ? ""
      : `, ${agentTime.notRecorded} without a time`;
  return [
    `${name}: ${hours(numbers.timeMs)}`,
    `  agent hours: ${hours(agentTime.ms ?? 0)} (turns: ${agentTime.turns}${untimed})`,
    `  commands: ${hours(commandTime.ms)} (commands: ${commandTime.commands})`,
    `  cost: ${costText(numbers)}`,
  ].join("\n");
}

export function numbersAction(
  context: CliContext,
  opts: NumbersFlags,
): Promise<void> {
  return withReadHome(context, opts.factory, (factory, home) => {
    const since = sinceTime(opts.since);
    // A factory registered and never run has no log yet.
    const store = home.storeOrNone(factory);
    const report = placesReport(
      store === undefined ? [] : tasksOf(store),
      since,
    );
    const from = since === undefined ? null : new Date(since).toISOString();
    if (opts.json)
      json(context.io, {
        factory: { id: factory.id, name: factory.name },
        since: from,
        ...report,
        definitions: PLACE_DEFINITIONS,
      });
    else
      context.io.stdout(
        `${[
          `numbers of ${factory.name}${from === null ? "" : ` since ${from}`}`,
          rowText("every place", report.total),
          ...report.byPlace.map((row) => rowText(`place ${row.place}`, row)),
        ].join("\n")}\n`,
      );
    return EXIT.ok;
  });
}
