/**
 * What the host and a plugin agree on (docs/plugins.md): the version of the interface, the
 * permissions, the event types and the shape of what a plugin declares. The SDK bundles this
 * module into plugins, so it imports nothing.
 */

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

/**
 * The event types a plugin may subscribe to. Only the names, and only until the published set of
 * events exists: that set will own this list and the shape of each type.
 */
export const EVENT_TYPES = [
  "task.created",
  "task.delivered",
  "task.ended",
  "gate.answered",
] as const;

export type EventType = (typeof EVENT_TYPES)[number];

/** The factory a plugin is started for. */
export interface FactoryIdentity {
  readonly id: string;
  readonly name: string;
}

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

/** The parameters of `register`: everything a plugin declares. */
export interface Declarations {
  readonly events: readonly EventType[];
  readonly jobs: readonly JobDeclaration[];
  readonly views: readonly ViewDeclaration[];
}
