/**
 * What came back as JSON: records and lists of them from any tool, the changes of a call, a to-do
 * list, and a call with its result as they were recorded. A text that is no such JSON is nothing
 * here, and is shown as text.
 */
import { z } from "zod";
import type { ResultPair, ResultTodo } from "../../kit/result.tsx";

type Json = z.core.util.JSONType;

function parsed(text: string): Json | undefined {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

const Fields = z.record(z.string(), z.unknown());
const Records = z.array(Fields).min(1);
const Plain = z.union([z.string(), z.number(), z.boolean()]).transform(String);

/** A value in one cell: as it is written, and what has parts as JSON. */
function cell(value: unknown): string {
  if (value === undefined || value === null) return "";
  return Plain.safeParse(value).data ?? JSON.stringify(value);
}

const LONGEST_CELL = 300;
const LONGEST_VALUE = 5000;
/** A table has no more columns than these; how many it leaves out is said under it. */
const MOST_COLUMNS = 200;

const cut = (text: string, most: number) =>
  text.length > most ? `${text.slice(0, most)}…` : text;

export interface TableData {
  readonly columns: readonly string[];
  readonly rows: readonly (readonly string[])[];
  /** How many more labels the records have. */
  readonly without: number;
}

/** A list of records as a table; undefined for a text that is none. */
export function tableOf(text: string): TableData | undefined {
  const records = Records.safeParse(parsed(text)).data;
  if (records === undefined) return undefined;
  const columns = [...new Set(records.flatMap((one) => Object.keys(one)))];
  const shown = columns.slice(0, MOST_COLUMNS);
  return {
    columns: shown,
    without: columns.length - shown.length,
    rows: records.map((one) =>
      shown.map((column) => cut(cell(one[column]), LONGEST_CELL)),
    ),
  };
}

const NAMES = /(?:^|_)(?:path|file|command|cmd|url|id|pattern|glob)$/i;

/** One record as labels with their values; undefined for a text that is none. */
export function pairsOf(text: string): readonly ResultPair[] | undefined {
  const record = Fields.safeParse(parsed(text)).data;
  if (record === undefined) return undefined;
  const pairs = Object.entries(record);
  if (pairs.length === 0) return undefined;
  return pairs.map(([label, value]) => ({
    label,
    value: cut(cell(value), LONGEST_VALUE),
    mono: NAMES.test(label),
  }));
}

/** What a call was asked with, one of its fields; undefined where it has none of these. */
export function askedFor(
  text: string,
  names: readonly string[],
): string | undefined {
  const record = Fields.safeParse(parsed(text)).data;
  return names
    .map((name) => z.string().min(1).safeParse(record?.[name]).data)
    .find((one) => one !== undefined);
}

const Changes = z
  .array(
    z.object({
      path: z.string(),
      oldText: z.string().nullable(),
      newText: z.string(),
    }),
  )
  .min(1);
export type ChangeData = z.infer<typeof Changes>[number];

/** The changes of a call; undefined for one that was cut, which is no JSON. */
export const changesOf = (text: string): readonly ChangeData[] | undefined =>
  Changes.safeParse(parsed(text)).data;

const Todos = z.array(
  z.object({
    content: z.string(),
    status: z.string().optional().catch(undefined),
  }),
);
const STANDS: ReadonlyMap<string | undefined, ResultTodo["stand"]> = new Map([
  ["completed", "done"],
  ["in_progress", "now"],
]);

export const todosOf = (text: string): readonly ResultTodo[] | undefined =>
  Todos.safeParse(parsed(text)).data?.map(({ content, status }) => ({
    text: content,
    stand: STANDS.get(status) ?? "open",
  }));

/** A content as it is in the JSON of a call: a JSON of its own as such, and any other as text. */
export const asRecorded = (text: string): Json => parsed(text) ?? text;
