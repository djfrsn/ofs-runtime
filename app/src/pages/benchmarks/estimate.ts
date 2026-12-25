/**
 * What a planned benchmark run comes to: its trials, and what earlier trials of the same tasks
 * under the same configurations say of its time and its cost. Nothing here is made up: a task and
 * configuration that never ran adds nothing, and the plan says how many of them there are.
 */
import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import { atLeastWords, moneyWords } from "../../kit/board-words.ts";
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

/** What the trials of one configuration of the plan come to. */
export interface ConfigurationEstimate {
  readonly name: string;
  /** The mean cost of an earlier trial of the tasks that are planned; null when none reported one. */
  readonly trialUsd: number | null;
  /** How many earlier trials that mean is of. */
  readonly past: number;
  readonly costUsd: number | null;
  /** The tasks no earlier trial of which reported a cost under it. */
  readonly unpriced: number;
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
  readonly configurations: readonly ConfigurationEstimate[];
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
  const configurations = plan.configurations.map((name) => {
    const priced = plan.tasks.flatMap((task) => {
      const cell = cells.get(JSON.stringify([name, task]));
      return cell === undefined || cell.costUsd === null
        ? []
        : [{ usd: cell.costUsd, past: cell.costReported }];
    });
    const sum = priced.reduce((total, { usd }) => total + usd, 0);
    const some = priced.length > 0;
    return {
      name,
      trialUsd: some ? sum / priced.length : null,
      past: priced.reduce((total, { past }) => total + past, 0),
      costUsd: some ? sum * plan.trials : null,
      unpriced: plan.tasks.length - priced.length,
    };
  });
  const times = plan.configurations.flatMap((name) =>
    plan.tasks.flatMap(
      (task) => cells.get(JSON.stringify([name, task]))?.durationMs ?? [],
    ),
  );
  const pairs = plan.configurations.length * plan.tasks.length;
  const costs = configurations.flatMap(({ costUsd }) => costUsd ?? []);
  return {
    trials: pairs * plan.trials,
    pairs,
    costUsd:
      costs.length === 0 ? null : costs.reduce((sum, usd) => sum + usd, 0),
    unpriced: configurations.reduce((sum, { unpriced }) => sum + unpriced, 0),
    durationMs:
      pairs > 0 && times.length === pairs
        ? times.reduce((sum, ms) => sum + ms, 0) * plan.trials
        : null,
    untimed: pairs - times.length,
    configurations,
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

/** `≈ $40.00`; where a part never reported a cost it is a lower bound, `≥ $40.00`. */
export const costWords = ({
  costUsd,
  unpriced,
}: Pick<Estimated, "costUsd" | "unpriced">) =>
  costUsd === null
    ? "No estimate"
    : unpriced === 0
      ? `≈ ${moneyWords(costUsd)}`
      : atLeastWords(costUsd);

/** `$1.50 a trial, from 12 past trials`. */
export const pastWords = ({ trialUsd, past }: ConfigurationEstimate) =>
  trialUsd === null
    ? "No past trial of these tasks reported a cost"
    : `${moneyWords(trialUsd)} a trial, from ${count(past, "past trial", "past trials")}`;

/** What the figures leave out; undefined when they are of all of the plan. */
export function noteWords(
  estimated: Estimated,
  runs: number,
): string | undefined {
  const { pairs, unpriced, untimed, costUsd } = estimated;
  if (pairs === 0) return "Pick at least one task and one configuration.";
  if (runs === 0)
    return "This suite has not run on this machine, and the runtime does not guess what a trial will use.";
  const of = `${unpriced} of ${pairs} pairs of a task and a configuration`;
  const words = [
    ...(costUsd === null || unpriced === 0
      ? []
      : [
          `The cost leaves out ${of}, which reported none: it is a lower bound.`,
        ]),
    ...(untimed === 0
      ? []
      : [
          `No estimate of the time: ${count(untimed, "pair has", "pairs have")} not run before.`,
        ]),
  ];
  return words.length === 0 ? undefined : words.join(" ");
}

/** A word of a shell command, quoted when it holds more than a name does. */
const word = (text: string) =>
  /^[\w.:/@=-]+$/.test(text) ? text : `'${text.replaceAll("'", "'\\''")}'`;

/** The trials `ofs bench` gives each task under each configuration when none are named. */
const COMMAND_TRIALS = 3;

/** What a run is asked for beside its plan. */
export interface Asked {
  readonly name?: string;
  readonly branch?: string;
  readonly now?: boolean;
}

/** The command that queues the plan: `ofs bench <suite>` with what narrows it. */
export function commandOf(
  factory: string,
  suite: string,
  plan: Plan,
  all: { readonly tasks: number; readonly configurations: number },
  { name, branch, now }: Asked = {},
): string {
  const words = ["ofs", "bench", word(suite), "--factory", word(factory)];
  if (name !== undefined) words.push("--name", word(name));
  if (branch !== undefined) words.push("--branch", word(branch));
  if (plan.configurations.length < all.configurations)
    for (const one of plan.configurations)
      words.push("--configuration", word(one));
  if (plan.tasks.length < all.tasks)
    for (const one of plan.tasks) words.push("--task", word(one));
  if (plan.trials !== COMMAND_TRIALS)
    words.push("--trials", String(plan.trials));
  if (now === true) words.push("--now");
  return words.join(" ");
}
