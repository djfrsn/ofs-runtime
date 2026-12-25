/**
 * What a plugin reads back of its own records with `records.read` (docs/plugins.md, "Reading its own
 * records"): those it handed the host for one factory, a page at a time. The plugin is never a
 * parameter of the plugin's request, so it cannot name another one.
 */
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { PluginError } from "./errors.js";
import { problemsText } from "./manifest.js";
import {
  RECORDS_PER_PAGE,
  type RecordPage,
  type RecordQuery,
} from "./protocol.js";

/** A page ends at this many bytes of records, so that it fits in a message whatever views it holds. */
const PAGE_BYTES = 512 * 1024;

const querySchema = z.strictObject({
  id: z.string().exactOptional(),
  task: z.string().exactOptional(),
  kind: z.string().exactOptional(),
  cursor: z.string().exactOptional(),
  limit: z.int().min(1).max(RECORDS_PER_PAGE).exactOptional(),
});

const notValid = (why: string) =>
  new PluginError(`called records.read with what is not valid: ${why}`);

/** The parameters of `records.read`, checked. */
export function checkQuery(given: unknown): RecordQuery {
  const read = querySchema.safeParse(given ?? {});
  if (!read.success) throw notValid(problemsText(read.error));
  if (read.data.cursor !== undefined) placeAt(read.data.cursor);
  return read.data;
}

/** Where a record is among its plugin's, in the order of the pages: its kind of record and its key. */
const placeSchema = z.tuple([z.string(), z.string()]);
type Place = z.infer<typeof placeSchema>;

const cursorAt = (place: Place): string => JSON.stringify(place);

function placeAt(cursor: string): Place {
  try {
    return placeSchema.parse(JSON.parse(cursor));
  } catch {
    throw notValid("cursor: is not the next of a page");
  }
}

const rowSchema = z.object({
  record: z.string(),
  id: z.string(),
  body: z.string(),
});

export class OwnRecords {
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  /**
   * A page of the plugin's records, by their key and not by time: a key does not change when a
   * record is replaced, so no record that is there throughout is missed or given twice.
   */
  page(plugin: string, query: RecordQuery): RecordPage {
    const { id, task, kind, cursor, limit = RECORDS_PER_PAGE } = query;
    const [afterRecord, afterId] =
      cursor === undefined ? ["", ""] : placeAt(cursor);
    const where = ["plugin = ?", "(record, id) > (?, ?)"];
    const values = [plugin, afterRecord, afterId];
    if (id !== undefined) {
      // A view of a task and a measure are kept under their id and the task's.
      where.push(
        "((record IN ('observation', 'signal') AND id = ?) OR (record = 'view' AND body ->> '$.view.id' = ?) OR (record = 'measure' AND body ->> '$.measure' = ?))",
      );
      values.push(id, id, id);
    }
    if (task !== undefined) {
      where.push("task = ?");
      values.push(task);
    }
    if (kind !== undefined) {
      where.push(
        "record IN ('observation', 'signal') AND body ->> '$.kind' = ?",
      );
      values.push(kind);
    }
    const rows = this.db
      .prepare(
        `SELECT record, id, body FROM records WHERE ${where.join(" AND ")} ORDER BY record, id`,
      )
      .iterate(...values);
    const records: RecordPage["records"][number][] = [];
    let last = cursor;
    let bytes = 0;
    for (const given of rows) {
      const row = rowSchema.parse(given);
      bytes += Buffer.byteLength(row.body);
      const full = records.length === limit || bytes > PAGE_BYTES;
      if (full && records.length > 0 && last !== undefined)
        return { records, next: last };
      records.push(JSON.parse(row.body));
      last = cursorAt([row.record, row.id]);
    }
    return { records };
  }
}
