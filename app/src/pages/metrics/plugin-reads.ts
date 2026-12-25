/**
 * What the tab of a plugin reads: the numbers of one group of its measures over a range
 * (`/api/plugin-measures`). Every number is the server's (`src/numbers/plugin-measures.ts`), made
 * of the values the plugin supplied for each task; the page computes none.
 */
import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import type { Ask } from "../../data/reads.ts";
import type { GroupPlace } from "./measures.ts";
import { narrow } from "./reads.ts";

const Value = z.number().nullable();

/** A number over some tasks, how many it is made of, and how many had no value. */
const Figure = z.object({
  value: Value,
  counted: z.number(),
  without: z.number(),
});

const Measure = Figure.extend({
  id: z.string(),
  label: z.string(),
  about: z.string(),
  unit: z.enum(["count", "share", "duration", "money"]),
  aggregate: z.enum(["sum", "median", "share"]),
  better: z.enum(["up", "down"]).optional(),
  stack: z.string().optional(),
  splits: z.array(z.enum(["worker", "model", "adapter"])),
  previous: Figure.optional(),
  points: z.array(z.object({ day: z.string(), value: Value, rolling: Value })),
  trend: z.array(Value),
  groups: z
    .array(Figure.extend({ key: z.string(), trend: z.array(Value) }))
    .optional(),
});

const Behind = z.object({
  measure: z.string(),
  row: z.string().optional(),
  tasks: z.array(
    z.object({
      task: z.string(),
      ticket: z.string().optional(),
      name: z.string().optional(),
      at: z.string(),
      value: Value,
      why: z.string().optional(),
    }),
  ),
});

const PluginMeasures = z.object({
  now: z.string(),
  plugin: z.object({ id: z.string(), name: z.string() }),
  workers: z.array(z.string()),
  automations: z.array(z.string()).optional(),
  step: z.enum(["day", "week"]),
  state: z.enum(["fresh", "stale"]),
  /** When the plugin last answered; absent when it never has. */
  at: z.string().optional(),
  unreadable: z.object({ message: z.string() }).optional(),
  measures: z.array(Measure),
  behind: Behind.optional(),
});

export type PluginMeasuresData = z.infer<typeof PluginMeasures>;
export type PluginMeasureData = z.infer<typeof Measure>;
export type BehindData = z.infer<typeof Behind>;

/** What the reader chose that the server is asked for. */
interface Asked {
  readonly range: string;
  readonly split: string;
  /** Empty for the tasks of every automation and those of none. */
  readonly automation: string;
  /** Empty for the tasks of every worker; it is then left out of the address. */
  readonly worker: string;
  /** The measure whose tasks are asked for, and the row of the split they are of. */
  readonly measure?: string;
  readonly row?: string;
}

/** Where the numbers of a group are asked for. */
export function pluginMeasuresPath(
  factory: string,
  { plugin, name }: GroupPlace,
  asked: Asked,
) {
  const { range, split, measure = "", row = "" } = asked;
  const query = new URLSearchParams({
    factory,
    plugin,
    group: name,
    range,
    split,
  });
  narrow(query, asked);
  if (measure !== "") query.set("measure", measure);
  if (row !== "") query.set("row", row);
  return `/api/plugin-measures?${query.toString()}`;
}

export const pluginMeasuresQuery = (
  ask: Ask,
  factory: string,
  group: GroupPlace,
  asked: Asked,
) => {
  const path = pluginMeasuresPath(factory, group, asked);
  return queryOptions({
    queryKey: ["metrics-plugin", path],
    queryFn: async () => {
      const reply = await ask(path);
      if (!reply.ok) throw new Error(`${path} answered ${reply.status}`);
      return PluginMeasures.parse(await reply.json());
    },
    // A task counts when it ends, and the plugin's value for it comes a moment later.
    meta: {
      follows: [
        { factory, kind: "tasks" as const },
        { factory, kind: "plugins" as const },
      ],
    },
  });
};
