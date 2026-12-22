/**
 * The set of components of a plugin's view (docs/design/contributions.md), each with its schema, and
 * how a tree of them is read. `view.ts` is the module to import: it holds the view, its limits and
 * the check.
 *
 * Every object is strict, so a field for markup, a style, a class, a script, a colour or a pixel value
 * is refused by its name, and a size is one of a few steps.
 */
import { z } from "zod";
import { isObject, isString } from "../load/json.js";
import {
  Count,
  different,
  Gap,
  Name,
  Numbers,
  State,
  Step,
  Time,
  To,
  Value,
  Words,
} from "./view-parts.js";

// The components without others in them.

const Column = z.strictObject({
  id: Name,
  label: Words,
  type: z.enum(["text", "number", "time", "status", "link", "sparkline"]),
  size: Step.exactOptional(),
});

const Table = z
  .strictObject({
    type: z.literal("table"),
    label: Words,
    columns: z.array(Column).min(1).superRefine(different("columns", "id")),
    rows: z
      .array(
        z.strictObject({
          id: Name,
          cells: z.record(z.string(), Value),
          to: To.exactOptional(),
        }),
      )
      .superRefine(different("rows", "id")),
    empty: Words.exactOptional(),
  })
  .superRefine(({ columns, rows }, context) => {
    const types = new Map(columns.map(({ id, type }) => [id, type]));
    for (const [place, { cells }] of rows.entries())
      for (const [id, { type }] of Object.entries(cells)) {
        const expected = types.get(id);
        if (type !== expected)
          context.addIssue({
            code: "custom",
            path: ["rows", place, "cells", id],
            message:
              expected === undefined
                ? "has no column of this id"
                : `is ${type}, and its column holds ${expected}`,
          });
      }
  });

const Timeline = z.strictObject({
  type: z.literal("timeline"),
  label: Words,
  rows: z
    .array(
      z.strictObject({
        id: Name,
        at: Time,
        status: State,
        text: z.string(),
        to: To.exactOptional(),
      }),
    )
    .superRefine(different("rows", "id")),
  empty: Words.exactOptional(),
});

const Categories = z
  .strictObject({
    kind: z.enum(["bars", "stacked", "line"]),
    categories: z.array(z.string()),
    series: z
      .array(z.strictObject({ label: Words, values: Numbers }))
      .min(1)
      .superRefine(different("series", "label")),
    /** What a filter narrows the categories by: for each field one value a category. */
    fields: z
      .record(Name, z.array(z.union([z.string(), z.number(), z.null()])))
      .exactOptional(),
  })
  .superRefine(({ categories, series, fields = {} }, context) => {
    const asMany = (path: (string | number)[], found: number) => {
      if (found !== categories.length)
        context.addIssue({
          code: "custom",
          path,
          message: `has ${found} values for ${categories.length} categories`,
        });
    };
    for (const [place, { values }] of series.entries())
      asMany(["series", place, "values"], values.length);
    for (const [name, values] of Object.entries(fields))
      asMany(["fields", name], values.length);
  });

const Chart = z.strictObject({
  type: z.literal("chart"),
  title: Words,
  /** What the categories are: `Day`. */
  axis: Words,
  unit: Words.exactOptional(),
  empty: Words.exactOptional(),
  data: z.discriminatedUnion(
    "kind",
    [
      Categories,
      z.strictObject({
        kind: z.literal("distribution"),
        counted: Words,
        bins: z.array(
          z.strictObject({ from: z.number(), to: z.number(), count: Count }),
        ),
      }),
    ],
    { error: "is bars, stacked, line or distribution" },
  ),
});

const Filter = z.strictObject({
  type: z.literal("filter"),
  label: Words,
  /** The id of a table's column, or the name of a chart's field. */
  field: Name,
  by: z.discriminatedUnion(
    "kind",
    [
      z.strictObject({
        kind: z.literal("choice"),
        options: z
          .array(z.strictObject({ id: Words, label: Words }))
          .superRefine(different("options", "id")),
      }),
      z.strictObject({
        kind: z.literal("range"),
        unit: Words.exactOptional(),
      }),
    ],
    { error: "is choice or range" },
  ),
});

export const Stat = z.strictObject({
  type: z.literal("stat"),
  label: Words,
  value: z.number().nullable(),
  unit: Words.exactOptional(),
  tasks: z.strictObject({ count: Count, to: To }).exactOptional(),
});

const SINGLE = [
  z.strictObject({ type: z.literal("divider") }),
  z.strictObject({ type: z.literal("heading"), text: Words }),
  z.strictObject({
    type: z.literal("text"),
    text: z.string(),
    kind: z.enum(["plain", "code"]).exactOptional(),
  }),
  z.strictObject({
    type: z.literal("keyvalue"),
    pairs: z
      .array(z.strictObject({ label: Words, value: Value }))
      .superRefine(different("pairs", "label")),
    empty: Words.exactOptional(),
  }),
  z.strictObject({ type: z.literal("badge"), text: Words }),
  z.strictObject({
    type: z.literal("progress"),
    label: Words,
    done: z.number().nonnegative(),
    total: z.number().nonnegative().nullable(),
  }),
  State.extend({ type: z.literal("status") }),
  Stat,
  Table,
  Timeline,
  z.strictObject({ type: z.literal("link"), text: Words, to: To }),
  Chart,
  Filter,
] as const;

// The components that hold others.

interface Spaced {
  gap?: z.infer<typeof Gap>;
  children: ViewComponent[];
}

type Container =
  | (Spaced & { type: "stack" })
  | (Spaced & { type: "row"; sizes?: z.infer<typeof Step>[] })
  | (Spaced & { type: "grid"; columns: number; spans?: number[] })
  | {
      type: "split";
      first?: z.infer<typeof Step>;
      /** Two of them. */
      children: ViewComponent[];
    }
  | { type: "section"; title: string; children: ViewComponent[] }
  | { type: "card"; children: ViewComponent[] }
  | {
      type: "tabs";
      label: string;
      items: { label: string; children: ViewComponent[] }[];
    };

/** A component of the set, or the name of one that the set does not have, without what it held. */
export type ViewComponent =
  | z.infer<(typeof SINGLE)[number]>
  | Container
  | { type: "unknown"; name: string };

export const Part: z.ZodType<ViewComponent> = z.lazy(() => AnyComponent);
const children = z.array(Part);

/** The list has one entry for each child. */
const oneEach = (list: "sizes" | "spans") => ({
  path: [list],
  error: "has not one entry for each child",
});

const HOLDING = [
  z.strictObject({
    type: z.literal("stack"),
    gap: Gap.exactOptional(),
    children,
  }),
  z
    .strictObject({
      type: z.literal("row"),
      gap: Gap.exactOptional(),
      sizes: z.array(Step).exactOptional(),
      children,
    })
    .refine(
      (row) => (row.sizes ?? row.children).length === row.children.length,
      oneEach("sizes"),
    ),
  z
    .strictObject({
      type: z.literal("grid"),
      gap: Gap.exactOptional(),
      columns: z.number().int().min(1).max(12),
      spans: z.array(z.number().int().min(1).max(12)).exactOptional(),
      children,
    })
    .refine(
      (grid) => (grid.spans ?? grid.children).length === grid.children.length,
      oneEach("spans"),
    ),
  z.strictObject({
    type: z.literal("split"),
    first: Step.exactOptional(),
    children: children.length(2, "holds two components, one for each pane"),
  }),
  z.strictObject({ type: z.literal("section"), title: Words, children }),
  z.strictObject({ type: z.literal("card"), children }),
  z.strictObject({
    type: z.literal("tabs"),
    label: Words,
    items: z
      .array(z.strictObject({ label: Words, children }))
      .min(1)
      .superRefine(different("items", "label")),
  }),
] as const;

/** The types of the set, as a view names them. */
export const COMPONENT_TYPES: readonly string[] = [
  "stack",
  "row",
  "grid",
  "split",
  "section",
  "card",
  "tabs",
  "divider",
  "heading",
  "text",
  "keyvalue",
  "badge",
  "progress",
  "status",
  "stat",
  "table",
  "timeline",
  "link",
  "chart",
  "filter",
] satisfies ViewComponent["type"][];

/** The name of a component that the set lacks. */
function missingName(part: unknown): string | undefined {
  const type = isObject(part) ? part["type"] : undefined;
  return isString(type) &&
    Name.safeParse(type).success &&
    !COMPONENT_TYPES.includes(type)
    ? type
    : undefined;
}

/** A component the set lacks becomes its name: what it held is not checked, so it is not kept. */
const AnyComponent = z.preprocess(
  (part) => {
    const name = missingName(part);
    return name === undefined ? part : { type: "unknown", name };
  },
  z.discriminatedUnion(
    "type",
    [
      ...HOLDING,
      ...SINGLE,
      z.strictObject({ type: z.literal("unknown"), name: Name }),
    ],
    { error: "is no name of a component" },
  ),
);

// How a tree of them is read.

type Path = (string | number)[];
/** A component with its path. */
type Placed = [Path, ViewComponent];

/** The components directly in one, each with its path from there. */
function heldBy(part: ViewComponent): Placed[] {
  if (part.type === "tabs")
    return part.items.flatMap((item, tab) =>
      item.children.map(
        (child, place): Placed => [["items", tab, "children", place], child],
      ),
    );
  return "children" in part
    ? part.children.map((child, place): Placed => [["children", place], child])
    : [];
}

function withHeld(path: Path, part: ViewComponent): Placed[] {
  const held = heldBy(part).flatMap(([step, child]) =>
    withHeld([...path, ...step], child),
  );
  return [[path, part], ...held];
}

/** Every component of a body, in the order they are written, with its path in the view. */
export const componentsOf = (body: readonly ViewComponent[]): Placed[] =>
  body.flatMap((part, place) => withHeld(["body", place], part));

/** Whether a body has nothing to show: no component, or only ones that hold others and hold none. */
export const isEmptyBody = (body: readonly ViewComponent[]): boolean =>
  body.every(
    (part) =>
      ("children" in part || part.type === "tabs") &&
      isEmptyBody(heldBy(part).map(([, child]) => child)),
  );

/** Whether the filter finds its field in this table or chart, with values it can compare. */
function narrows(
  { field, by }: z.infer<typeof Filter>,
  part: ViewComponent,
): boolean {
  const range = by.kind === "range";
  if (part.type === "table")
    return part.columns.some(
      ({ id, type }) =>
        id === field && (range ? type === "number" : type !== "sparkline"),
    );
  if (part.type !== "chart" || part.data.kind === "distribution") return false;
  const values = part.data.fields?.[field];
  return values !== undefined && !(range && values.some(isString));
}

/**
 * What is wrong with the filters of a body: a second one of a field, or one that narrows nothing.
 * A component the set lacks may be what a filter narrows, so with one in the body none is refused
 * for narrowing nothing.
 */
export function filterProblems(
  body: readonly ViewComponent[],
): { path: Path; message: string }[] {
  const parts = componentsOf(body);
  const seen = new Set<string>();
  return parts.flatMap(([at, part]) => {
    if (part.type !== "filter") return [];
    const path = [...at, "field"];
    if (seen.has(part.field))
      return [{ path, message: "has a filter already" }];
    seen.add(part.field);
    if (
      parts.some(
        ([, other]) => other.type === "unknown" || narrows(part, other),
      )
    )
      return [];
    const message =
      "narrows nothing: no table has such a column and no chart such a field, with values of its kind";
    return [{ path, message }];
  });
}
