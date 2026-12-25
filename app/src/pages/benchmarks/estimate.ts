/**
 * What a planned benchmark run comes to: its trials, and what earlier trials of the same tasks
 * under the same configurations say of its time and its cost. Nothing here is made up: a task and
 * configuration that never ran adds nothing, and the plan says how many of them there are.
 */
import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import { atLeastWords } from "../../kit/board-words.ts";
import type { Ask } from "../../data/reads.ts";

const Cell = z.object({
  configuration: z.string(),
  task: z.string(),
  trials: z.number(),
  durationMs: z.number().nullable(),
  costReported: z.number(),
  costUsd: z.number().nullable(),
});

const Earlier = z.object({ runs: z.number(), cells: z.array(Cell) });

export type EarlierData = z.infer<typeof Earlier>;

export const estimatePath = (factory: string, suite: string) =>
  `/api/bench-estimate?factory=${encodeURIComponent(factory)}&suite=${encodeURIComponent(suite)}`;

export const estimateQuery = (ask: Ask, factory: string, suite: string) =>
  queryOptions({
    queryKey: ["bench-estimate", factory, suite],
    queryFn: async (): Promise<EarlierData> => {
      const path = estimatePath(factory, suite);
      const reply = await ask(path);
      if (!reply.ok) throw new Error(`${path} answered ${reply.status}`);
      return Earlier.parse(await reply.json());
    },
    retry: false,
  });

export interface Plan {
  readonly tasks: readonly string[];
  readonly configurations: readonly string[];
  /** Trials of each task under each configuration. */
  readonly trials: number;
}

export interface Estimated {
  readonly trials: number;
  /** How many pairs of a task and a configuration the plan has. */
  readonly pairs: number;
  /** The sum over the pairs whose earlier trials reported a cost; null when none did. */
  readonly costUsd: number | null;
  /** The pairs no earlier trial of which reported a cost. */
  readonly unpriced: number;
  /** The sum over the pairs that ran before; null unless every pair did. */
  readonly durationMs: number | null;
  /** The pairs that never ran. */
  readonly untimed: number;
}

export function estimateOf(
  plan: Plan,
  earlier: EarlierData | undefined,
): Estimated {
  const cells = new Map(
    (earlier?.cells ?? []).map((cell) => [
      JSON.stringify([cell.configuration, cell.task]),
      cell,
    ]),
  );
  let cost = 0;
  let priced = 0;
  let time = 0;
  let timed = 0;
  let pairs = 0;
  for (const configuration of plan.configurations)
    for (const task of plan.tasks) {
      pairs += 1;
      const cell = cells.get(JSON.stringify([configuration, task]));
      if (cell?.costUsd != null) {
        priced += 1;
        cost += cell.costUsd * plan.trials;
      }
      if (cell?.durationMs != null) {
        timed += 1;
        time += cell.durationMs * plan.trials;
      }
    }
  return {
    trials: pairs * plan.trials,
    pairs,
    costUsd: priced === 0 ? null : cost,
    unpriced: pairs - priced,
    durationMs: pairs > 0 && timed === pairs ? time : null,
    untimed: pairs - timed,
  };
}

/** `~2h 10m`, `~38m`, `~12s`. */
export function aboutTime(ms: number): string {
  const seconds = ms / 1000;
  const minutes = Math.round(seconds / 60);
  if (minutes === 0) return `~${Math.max(1, Math.round(seconds))}s`;
  const hours = Math.floor(minutes / 60);
  const rest = `${minutes % 60}m`;
  return hours === 0 ? `~${rest}` : `~${hours}h ${rest.padStart(3, "0")}`;
}

const count = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;

/** `6 tasks × 3 configs × 2`. */
export const formulaWords = (plan: Plan) =>
  `${count(plan.tasks.length, "task", "tasks")} × ${count(plan.configurations.length, "config", "configs")} × ${plan.trials}`;

export const costWords = ({ costUsd }: Estimated) =>
  costUsd === null ? "No estimate" : `${atLeastWords(costUsd)} local estimate`;

/** How the figures are to be read: what they are from, and what they leave out. */
export function noteWords(estimated: Estimated, runs: number): string {
  const { pairs, unpriced, untimed, costUsd } = estimated;
  if (pairs === 0) return "Pick at least one task and one configuration.";
  if (runs === 0)
    return "No estimate: this suite has not run on this machine, and the runtime does not guess what a trial will use.";
  const of = `${unpriced} of ${pairs} pairs of a task and a configuration`;
  const cost =
    costUsd === null
      ? "No estimate of the cost: no earlier trial of these reported one."
      : unpriced === 0
        ? "Cost is a local estimate from earlier trials of the same tasks and configurations, and reads as a lower bound."
        : `Cost is from earlier trials and leaves out ${of}, which reported none: read it as a lower bound.`;
  const time =
    untimed === 0
      ? ""
      : ` No estimate of the time: ${count(untimed, "pair has", "pairs have")} not run before.`;
  return cost + time;
}

/** A word of a shell command, quoted when it holds more than a name does. */
const word = (text: string) =>
  /^[\w.:/@=-]+$/.test(text) ? text : `'${text.replaceAll("'", "'\\''")}'`;

/** The trials `ofs bench` gives each task under each configuration when none are named. */
const COMMAND_TRIALS = 3;

/** The command that queues the plan: `ofs bench <suite>` with what narrows it. */
export function commandOf(
  factory: string,
  suite: string,
  plan: Plan,
  all: { readonly tasks: number; readonly configurations: number },
): string {
  const words = ["ofs", "bench", word(suite), "--factory", word(factory)];
  if (plan.configurations.length < all.configurations)
    for (const one of plan.configurations)
      words.push("--configuration", word(one));
  if (plan.tasks.length < all.tasks)
    for (const one of plan.tasks) words.push("--task", word(one));
  if (plan.trials !== COMMAND_TRIALS)
    words.push("--trials", String(plan.trials));
  return words.join(" ");
}
