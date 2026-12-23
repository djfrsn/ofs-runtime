/**
 * The work of `ofs plugin records`: what plugins handed the host for one factory, newest first
 * (docs/plugins.md, "The extension store"). It reads the extension store and starts no plugin.
 */
import { plain, PluginError } from "../../plugins/errors.js";
import {
  readRecords,
  type StoredRecord,
} from "../../plugins/extension-store.js";
import { readPlugin } from "../../plugins/store.js";
import { readConfig } from "../../registry/config.js";
import { findFactory } from "../../registry/registry.js";
import type { CliContext } from "../context.js";
import { EXIT } from "../exit.js";
import { json } from "../shared.js";
import { run } from "./plugin.js";

export interface RecordsFlags {
  factory: string;
  task?: string;
  limit: string;
  json?: boolean;
}

/** The `RecordFilter` of the arguments, while it is put together. */
interface Chosen {
  plugin?: string;
  task?: string;
}

/** A text is cut to no less than this, however narrow the terminal is or long the link. */
const MIN_TEXT = 20;

function limitOf(text: string): number {
  const limit = Number(text);
  if (!/^\d+$/.test(text) || !Number.isSafeInteger(limit) || limit < 1)
    throw new PluginError(
      `--limit takes a whole number of at least 1, not ${text}`,
    );
  return limit;
}

/**
 * Newest first by the record's own time, then by when it was stored. The times are compared as
 * times: a plugin may leave out the fraction of a second, so their texts do not sort.
 */
function newestFirst(a: StoredRecord, b: StoredRecord): number {
  return (
    Date.parse(b.record.time) - Date.parse(a.record.time) ||
    Date.parse(b.storedAt) - Date.parse(a.storedAt)
  );
}

/** Cut to `room` code points, so no surrogate pair is split. */
function cut(text: string, room: number): string {
  const characters = [...text];
  return characters.length > room
    ? `${characters.slice(0, room - 1).join("")}…`
    : text;
}

/** One record on one line. Its text gives way to the width; its link is whole, so it can be used. */
function recordLine(
  { plugin, record }: StoredRecord,
  columns: number | undefined,
): string {
  const { time, task, kind, status, link } = record;
  const before = plain([time, plugin, task, kind, status].join("  "));
  const text = plain(record.text.replace(/\s+/g, " ").trim());
  const address = link?.kind === "outside" ? link.url : link?.path;
  const after = address === undefined ? "" : `  ${plain(address)}`;
  const room =
    columns === undefined
      ? Infinity
      : Math.max(MIN_TEXT, columns - before.length - 2 - after.length);
  return `${before}  ${cut(text, room)}${after}\n`;
}

export function pluginRecordsAction(
  context: CliContext,
  plugin: string | undefined,
  opts: RecordsFlags,
): Promise<void> {
  const { io, options } = context;
  return run(context, (env) => {
    const limit = limitOf(opts.limit);
    const { id, name } = findFactory(readConfig(env).factories, opts.factory);
    // Refuses an id that is not installed.
    if (plugin !== undefined) readPlugin(plugin, env);
    const filter: Chosen = {};
    if (plugin !== undefined) filter.plugin = plugin;
    if (opts.task !== undefined) filter.task = opts.task;
    const all = readRecords(id, filter, env).toSorted(newestFirst);
    const records = all.slice(0, limit);
    if (opts.json) {
      json(io, { factory: { id, name }, records });
      return EXIT.ok;
    }
    if (all.length === 0) {
      const from = plugin === undefined ? "" : ` from ${plugin}`;
      const about = opts.task === undefined ? "" : ` about task ${opts.task}`;
      io.stdout(`${plain(`no records${from}${about} in ${name} (${id})`)}\n`);
    }
    const columns = options.columns ?? process.stdout.columns;
    for (const record of records) io.stdout(recordLine(record, columns));
    if (all.length > limit)
      io.stdout(
        `${all.length - limit} more not shown; show all with: --limit ${all.length}\n`,
      );
    return EXIT.ok;
  });
}
