/**
 * What the host and a plugin agree on (docs/plugins.md): the version of the interface, the
 * permissions, the event types and the shape of what a plugin declares. The SDK bundles this
 * module into plugins, so it imports types only.
 */
import type { Json } from "../model/types.js";
import type { PublishedType } from "../published/events.js";

/** The version of the interface this runtime speaks. While it is 0 it may change at any time. */
export const API_VERSION = 0;

/** Every permission a manifest may ask for. */
export const PERMISSIONS = [
  "tasks:delivery",
  "storage:own",
  "jobs:sync",
  "metrics:contribute",
  "improve:contribute",
  "ui:contribute",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

/** An event type a plugin may subscribe to: any of the published set (docs/published-events.md). */
export type EventType = PublishedType;

/** The factory a plugin is started for. */
export interface FactoryIdentity {
  readonly id: string;
  readonly name: string;
}

/** The value of a setting: a text or one of a list, a whole number, or yes or no. */
export type SettingValue = string | number | boolean;

/** A job as declared: `interval` is a whole number of minutes, hours or days (`15m`, `6h`, `1d`). */
export interface JobDeclaration {
  readonly id: string;
  readonly interval: string;
}

/** A view as declared: what it is and where it attaches. Its body is data, which comes later. */
export interface ViewDeclaration {
  /** `<plugin id>/<name>`. */
  readonly id: string;
  readonly attach: "task" | "factory" | "page";
  readonly title: string;
  /** The version of the set of components the view is written for. */
  readonly components: number;
}

/**
 * What a measure counts in: things, tasks out of tasks, milliseconds, or US dollars. The control
 * room writes each as it writes its own.
 */
export const MEASURE_UNITS = ["count", "share", "duration", "money"] as const;

/** How the host makes one number of the values of tasks. `share` goes with the unit `share`. */
export const MEASURE_AGGREGATES = ["sum", "median", "share"] as const;

/** What a measure may be split by: the worker, the model or the adapter of the task's last turn. */
export const MEASURE_SPLITS = ["worker", "model", "adapter"] as const;

/**
 * A measure as declared (docs/plugins.md, "Measures"). The plugin supplies a value for each task,
 * as a `MeasureRecord`; the host makes every number of them.
 */
export interface MeasureDeclaration {
  /** `<plugin id>/<name>`. */
  readonly id: string;
  readonly label: string;
  /** One sentence that says what it means. */
  readonly about: string;
  readonly unit: (typeof MEASURE_UNITS)[number];
  readonly aggregate: (typeof MEASURE_AGGREGATES)[number];
  /** Which way is good; without it a change is neither. */
  readonly better?: "up" | "down";
  /** The tab of Metrics it is on, by its name. */
  readonly group: string;
  /** What it may be split by; nothing without it. */
  readonly splits?: readonly (typeof MEASURE_SPLITS)[number][];
  /**
   * For a sum: the title of the chart in which it is one part of each day's bar. Those of a group
   * that name the same chart are stacked in it, so they are parts of one whole.
   */
  readonly stack?: string;
}

/** The parameters of `register`: everything a plugin declares. */
export interface Declarations {
  readonly events: readonly EventType[];
  readonly jobs: readonly JobDeclaration[];
  readonly views: readonly ViewDeclaration[];
  /** Left out by a plugin that has none, so that it works with a host from before measures. */
  readonly measures?: readonly MeasureDeclaration[];
}

/**
 * A row on a task's timeline, placed by its own time and marked with the plugin that supplied it
 * (docs/design/contributions.md, "Records"). `id` is the plugin's own name for it: the same id
 * again replaces the row, which is what makes a delivery that is repeated harmless.
 */
export interface Observation {
  readonly record: "observation";
  readonly id: string;
  /**
   * The task's id. In the answer to a delivery it has to be the task of an event of that delivery,
   * in the answer to a job a task of the factory.
   */
  readonly task: string;
  /** When it happened at its source, ISO 8601 in UTC. */
  readonly time: string;
  /** What kind of thing it is, as a name in lower case: `qa.returned`. */
  readonly kind: string;
  readonly status: "neutral" | "good" | "warning" | "bad" | "pending";
  /** Plain text, drawn as written. */
  readonly text: string;
  readonly link?: RecordLink;
}

/** An address of the web, or a page of the control room. */
type RecordLink =
  | { readonly kind: "outside"; readonly url: string }
  | { readonly kind: "inside"; readonly path: string };

/**
 * A view with its body: what the control room draws where the view attaches
 * (docs/design/contributions.md, "A view"). The view is one the plugin declared with `register`.
 * The same view again, for the same task, replaces what was kept; so the newest body is the one
 * shown, and a repeated delivery is harmless.
 */
export interface ViewRecord {
  readonly record: "view";
  /** The view as data: `id`, `attach`, `title`, `components`, `body` and, if any, `summary`. */
  readonly view: ViewBody;
  /** For a view that attaches to a task: the task it is of, held to what an observation's is. */
  readonly task?: string;
  /** When the data it shows was right, ISO 8601 in UTC. */
  readonly time: string;
}

/** What `checkView` of `src/app/view.ts` accepts. Its components are checked there, not typed here. */
interface ViewBody extends ViewDeclaration {
  readonly summary?: unknown;
  readonly body: readonly unknown[];
}

/**
 * The value of a measure for one task, or that it is not known yet. The same measure again for the
 * same task replaces it. A task without one is left out of the number, and never counts as zero.
 */
export interface MeasureRecord {
  readonly record: "measure";
  /** The id of a measure the plugin declared with `register`. */
  readonly measure: string;
  /** The task it is of, held to what an observation's is. */
  readonly task: string;
  /** The time it is counted at, ISO 8601 in UTC: it is in the range and on the day this is in. */
  readonly time: string;
  /** At least 0; for a share 1 when the task counts and 0 when it does not. */
  readonly value?: number;
  /** In place of a value: why there is none yet. */
  readonly unknown?: string;
}

/**
 * Something the plugin saw that says the factory's work was not good enough
 * (docs/plugins.md, "Signals"): evidence in a pattern of `ofs improve --report`. `id` is the
 * plugin's own name for it: the same id again is the same signal, and replaces it.
 */
export interface SignalRecord {
  readonly record: "signal";
  readonly id: string;
  /** The task it is about, held to what an observation's is. */
  readonly task: string;
  /** When it happened at its source, ISO 8601 in UTC. */
  readonly time: string;
  /** What kind of thing it is about, as a name in lower case: `pull-request`. */
  readonly kind: string;
  /** Why it is a signal, as a name in lower case: `abandoned`. The report groups by it. */
  readonly reason: string;
  /** What happened, in plain text; a proposal session is given it as the plugin's words. */
  readonly text: string;
  /** Where the evidence is. */
  readonly link: RecordLink;
}

/** What a plugin may hand the host to keep. A new kind is a new member. */
export type PluginRecord =
  | Observation
  | ViewRecord
  | MeasureRecord
  | SignalRecord;

/** The most records of one answer to `records.read`. */
export const RECORDS_PER_PAGE = 100;

/**
 * The parameters of `records.read`, with which a plugin asks for the records it handed the host
 * itself, for the factory it was started for. Each field narrows the answer.
 */
export interface RecordQuery {
  /**
   * The plugin's own name for it: the `id` of an observation or a signal, of the view in a view
   * record, or of the measure in a measure record.
   */
  readonly id?: string;
  /** The id of the task it is about. */
  readonly task?: string;
  /** The `kind` of an observation or a signal. A view and a measure have none, so none is returned. */
  readonly kind?: string;
  /** The `next` of the page before. */
  readonly cursor?: string;
  /** At most this many: 1 to `RECORDS_PER_PAGE`, which is also the default. */
  readonly limit?: number;
}

/** The answer to `records.read`. A record keeps its place among the pages when it is replaced. */
export interface RecordPage {
  readonly records: readonly PluginRecord[];
  /** The cursor of the next page; absent when this is the last. */
  readonly next?: string;
}

/**
 * The answer to `events.deliver`, whose one parameter is `events`: published events of one
 * factory, in the order of its log. An answer changes nothing of a task: there is no veto.
 */
export interface DeliveryAnswer {
  readonly records?: readonly PluginRecord[];
}

/** The most bytes of a checkpoint, as JSON in UTF-8. */
export const CHECKPOINT_BYTES = 16 * 1024;

/**
 * The answer to `jobs.run`, whose parameters are `job`, the id of one the plugin registered, and
 * `checkpoint`, what the job answered last and `null` before that. The host keeps both fields in
 * one step, or neither.
 */
export interface JobAnswer {
  readonly records: readonly PluginRecord[];
  /**
   * Where the next run goes on: any JSON value of at most `CHECKPOINT_BYTES`. The host hands it back
   * as it is and never reads into it.
   */
  readonly checkpoint: Json;
}
