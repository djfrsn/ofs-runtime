/**
 * The signals plugins gave (docs/plugins.md, "Signals"), as the report counts them beside the
 * log's own. They are rows of the factory's extension store, which is opened to read; no plugin
 * is started.
 */
import { createHash } from "node:crypto";
import { messageOf } from "../plugins/errors.js";
import { readRecords } from "../plugins/extension-store.js";
import type { SignalRecord } from "../plugins/protocol.js";
import { bindingsOf } from "../plugins/store.js";
import { clip } from "./excerpts.js";
import type { Signal } from "./signals.js";

/**
 * What stands for a plugin's signal where an event's id stands for one of the log. The plugin's
 * own id for it is text from outside, and these ids go into a commit message, so it is a hash:
 * the same signal given again has the same one.
 */
const idOf = (plugin: string, id: string) =>
  `s-${createHash("sha256")
    .update(JSON.stringify([plugin, id]))
    .digest("hex")
    .slice(0, 16)}`;

/** The kind carries the plugin's id and a slash, which no kind of the log has. */
const kindOf = (plugin: string, kind: string) => `${plugin}/${kind}` as const;

function signalOf(plugin: string, record: SignalRecord, seq: number): Signal {
  const { id, task, time, kind, reason, text, link } = record;
  const signal: Signal = {
    kind: kindOf(plugin, kind),
    taskId: task,
    eventId: idOf(plugin, id),
    seq,
    // A plugin may leave out the fraction of a second; the report compares times as texts.
    time: new Date(time).toISOString(),
    detail: reason,
    target: link.kind === "outside" ? link.url : link.path,
    plugin,
  };
  const excerpt = clip(text);
  if (excerpt !== undefined) signal.excerpt = excerpt;
  return signal;
}

/** The plugins' signals, or none and why. */
interface PluginSignals {
  readonly signals: Signal[];
  readonly problem?: string;
}

/**
 * The signals of the plugins that are enabled for the factory, the oldest first; with why, when
 * they cannot be read. What a plugin keeps must not cost a person the report of the log.
 */
export function pluginSignals(
  factoryId: string,
  env: NodeJS.ProcessEnv,
): PluginSignals {
  try {
    const given = readRecords(factoryId, { record: "signal" }, env).flatMap(
      ({ plugin, record }) =>
        record.record === "signal" ? [{ plugin, record }] : [],
    );
    const enabled = new Set(
      [...new Set(given.map(({ plugin }) => plugin))].filter((plugin) =>
        bindingsOf(plugin, env).some(({ factory }) => factory.id === factoryId),
      ),
    );
    const signals = given
      .filter(({ plugin }) => enabled.has(plugin))
      .toSorted((a, b) => Date.parse(a.record.time) - Date.parse(b.record.time))
      .map(({ plugin, record }, at) => signalOf(plugin, record, at + 1));
    return { signals };
  } catch (error) {
    return {
      signals: [],
      problem: `the signals of plugins cannot be read, so none is counted: ${messageOf(error)}`,
    };
  }
}
