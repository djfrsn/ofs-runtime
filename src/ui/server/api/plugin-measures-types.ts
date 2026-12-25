/**
 * The answer of `GET /api/plugin-measures` (`plugin-measures.ts`): the numbers of one group of a
 * plugin's measures over one factory, which is one tab of Metrics. The schema is strict and the
 * handler parses its own answer through it, so nothing reaches the page that is not named here.
 *
 * Every text a plugin supplied (a label, what a measure means, why a value is not known) is plain
 * text: the page draws it as written, never as markup.
 */
import { z } from "zod";
import {
  MEASURE_AGGREGATES,
  MEASURE_SPLITS,
  MEASURE_UNITS,
} from "../../../plugins/protocol.js";

/** The version of this answer's shape. While it is 0 it may change with any release. */
export const PLUGIN_MEASURES_VERSION = 0;

const time = z.string();
const value = z.number().nullable();

/** A number over some tasks; null when none of them has a value, never a zero for that. */
const made = {
  value,
  /** How many tasks it is made of. */
  counted: z.number(),
  /** How many were left out of it, because the plugin gave no value for them. */
  without: z.number(),
};

/** Oldest first; a day, a week or seven days without a value is null. */
const trend = z.array(value);

const measure = z.strictObject({
  ...made,
  /** `<plugin>/<name>`. */
  id: z.string(),
  label: z.string(),
  about: z.string(),
  /** A duration is in ms, money in US dollars, a share of tasks from 0 to 1. */
  unit: z.enum(MEASURE_UNITS),
  aggregate: z.enum(MEASURE_AGGREGATES),
  better: z.enum(["up", "down"]).exactOptional(),
  /** The chart it is one part of each bar of. */
  stack: z.string().exactOptional(),
  splits: z.array(z.enum(MEASURE_SPLITS)),
  /** The same number over the period before. Absent for all time. */
  previous: z.strictObject(made).exactOptional(),
  /** One for each `step` of the range. */
  points: z.array(
    z.strictObject({
      /** The UTC day, `2026-03-01`; of a week its Monday. */
      day: z.string(),
      value,
      /** Over the seven days that end with it. */
      rolling: value,
    }),
  ),
  trend,
  /** One for each worker, model or adapter; absent when the measure has not the split asked for. */
  groups: z
    .array(z.strictObject({ ...made, key: z.string(), trend }))
    .exactOptional(),
});

/** The tasks behind one number: those it is made of, then those left out of it. */
const behind = z.strictObject({
  measure: z.string(),
  /** The worker, model or adapter whose tasks they are; absent for all. */
  row: z.string().exactOptional(),
  tasks: z.array(
    z.strictObject({
      task: z.string(),
      ticket: z.string().exactOptional(),
      /** Its name, else the first line of its request. */
      name: z.string().exactOptional(),
      /** The name was made from the request, or is its first line: the task has no title yet. */
      standIn: z.literal(true).exactOptional(),
      /** When it is counted. */
      at: time,
      value,
      /** Why there is no value, in the plugin's words. */
      why: z.string().exactOptional(),
    }),
  ),
});

export const pluginMeasuresAnswer = z.strictObject({
  version: z.literal(PLUGIN_MEASURES_VERSION),
  /** The server's clock when it answered. */
  now: time,
  factory: z.string(),
  plugin: z.strictObject({ id: z.string(), name: z.string() }),
  group: z.string(),
  range: z.strictObject({
    kind: z.string(),
    label: z.string(),
    from: time,
    to: time,
    /** Set for all time, whose start is no date a reader should be shown. */
    allTime: z.boolean().exactOptional(),
  }),
  split: z.enum(["none", ...MEASURE_SPLITS]),
  /** The worker the tasks were narrowed to, when one was asked for. */
  worker: z.string().exactOptional(),
  /** The workers the factory's tasks ran on, whatever the range and the filter. */
  workers: z.array(z.string()),
  /** The automation whose tasks alone were asked for. */
  automation: z.string().exactOptional(),
  /** The automations that started tasks of the factory, whatever the range and the filter. */
  automations: z.array(z.string()),
  /** What a point of a chart is: a day, or a week when the range is long. */
  step: z.enum(["day", "week"]),
  /** `stale`: what the host asks of the plugin fails, so the numbers may be older than the tasks. */
  state: z.enum(["fresh", "stale"]),
  /** When the plugin last answered; absent when it never has. */
  at: time.exactOptional(),
  /** Why the tasks of the factory cannot be read; every number is then of no task. */
  unreadable: z
    .strictObject({ kind: z.string(), message: z.string() })
    .exactOptional(),
  measures: z.array(measure),
  /** Set when the tasks behind a number were asked for. */
  behind: behind.exactOptional(),
});

export type PluginMeasuresResponse = z.infer<typeof pluginMeasuresAnswer>;
export type PluginMeasure = z.infer<typeof measure>;
