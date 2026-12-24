/**
 * The measures of a plugin (docs/plugins.md, "Measures"): the check of one as it is declared, and
 * of a record that holds the value of one for a task. What is made of the values is in
 * `src/numbers/plugin-measures.ts`.
 */
import { z } from "zod";
import {
  MEASURE_AGGREGATES,
  MEASURE_SPLITS,
  MEASURE_UNITS,
  type MeasureDeclaration,
  type MeasureRecord,
} from "./protocol.js";
import { words } from "./settings.js";

/** The limits of what a plugin declares of its measures, in measures and in characters. */
const MEASURE_LIMITS = {
  measures: 32,
  label: 60,
  about: 300,
  group: 40,
  stack: 60,
  unknown: 200,
} as const;

const oneOf = <const T extends readonly [string, ...string[]]>(names: T) =>
  z.enum(names, {
    error: (issue) =>
      `${JSON.stringify(issue.input)} is none of: ${names.join(", ")}`,
  });

export const measuresSchema = z
  .array(
    z.strictObject({
      id: z
        .string()
        .regex(
          /^[a-z0-9][a-z0-9.-]*\/[a-z0-9][a-z0-9-]{0,63}$/,
          "is not `<plugin>/<name>` in lower case",
        ),
      label: words(MEASURE_LIMITS.label),
      about: words(MEASURE_LIMITS.about),
      unit: oneOf(MEASURE_UNITS),
      aggregate: oneOf(MEASURE_AGGREGATES),
      better: oneOf(["up", "down"]).exactOptional(),
      group: words(MEASURE_LIMITS.group),
      splits: z.array(oneOf(MEASURE_SPLITS)).readonly().exactOptional(),
      stack: words(MEASURE_LIMITS.stack).exactOptional(),
    }),
  )
  .max(MEASURE_LIMITS.measures)
  .readonly();

/** What is wrong with one measure beside its shape, each with the field it is about. */
function problemsOf(
  measure: MeasureDeclaration,
  all: readonly MeasureDeclaration[],
  pluginId: string,
): string[] {
  const { id, label, unit, aggregate, stack, group, splits = [] } = measure;
  const problems: string[] = [];
  const same = all.find((one) => one.label === label && one.group === group);
  if (same !== undefined)
    problems.push(
      `label: ${JSON.stringify(label)} is already that of ${same.id}, on the same tab`,
    );
  if (!id.startsWith(`${pluginId}/`))
    problems.push(`id: must start with ${pluginId}/`);
  if ((unit === "share") !== (aggregate === "share"))
    problems.push(
      `aggregate: ${aggregate} does not go with the unit ${unit}; a share of tasks is put together as share, and nothing else is`,
    );
  if (new Set(splits).size < splits.length)
    problems.push("splits: names one twice");
  if (stack === undefined) return problems;
  if (aggregate !== "sum")
    problems.push("stack: only sums are stacked in one chart");
  const other = all.find(
    (one) => one.stack === stack && one.group === group && one.unit !== unit,
  );
  if (other !== undefined)
    problems.push(
      `stack: ${JSON.stringify(stack)} already holds ${other.id}, whose unit is ${other.unit}`,
    );
  return problems;
}

/** What is wrong with the measures a plugin declares, beside their shape. */
export const measureProblems = (
  measures: readonly MeasureDeclaration[],
  pluginId: string,
): string[] =>
  measures.flatMap((measure, at) =>
    problemsOf(measure, measures.slice(0, at), pluginId).map(
      (problem) => `measures.${at}.${problem}`,
    ),
  );

export const measureSchema = z
  .strictObject({
    record: z.literal("measure"),
    measure: z.string(),
    task: z.string(),
    time: z.iso.datetime(),
    value: z
      .number("is not a finite number")
      .min(0, "is less than 0")
      .max(Number.MAX_SAFE_INTEGER, "is too large")
      .exactOptional(),
    unknown: words(MEASURE_LIMITS.unknown).exactOptional(),
  })
  .refine(
    ({ value, unknown }) => (value === undefined) !== (unknown === undefined),
    "has either a value or, as unknown, the reason why there is none yet",
  ) satisfies z.ZodType<MeasureRecord>;

/** Whether a value can be one of the measure: for a share, whether the task counts, 1 or 0. */
export const fits = (
  { aggregate }: Pick<MeasureDeclaration, "aggregate">,
  value: number,
): boolean => aggregate !== "share" || value === 0 || value === 1;

/** What is wrong with a measure record beside its shape and its task; undefined when nothing is. */
export function valueProblem(
  { measure, value }: MeasureRecord,
  declared: readonly MeasureDeclaration[],
): string | undefined {
  const known = declared.find(({ id }) => id === measure);
  if (known === undefined)
    return `measure: ${JSON.stringify(measure)} is no measure it declared with register`;
  return value === undefined || fits(known, value)
    ? undefined
    : `value: ${value} is neither 1 nor 0, and ${measure} is a share of tasks`;
}
