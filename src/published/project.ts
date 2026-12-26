/**
 * The projection: a task's private events to its published ones (docs/published-events.md). It is
 * pure, and it is the one place that knows both shapes: a change of a private payload read here
 * fails the typecheck or `test/published/`, never a plugin.
 */
import {
  EVENT_SCHEMA_VERSION,
  type EventOf,
  type EventType,
  type OfsEvent,
} from "../exec/events.js";
import {
  publishedEventSchema,
  versionOf,
  type PublishedEvent,
  type PublishedOf,
  type PublishedType,
} from "./events.js";

/** The private event types each published type comes from: one published event for each of them. */
export const PUBLISHED_FROM = {
  "task.created": ["task.created"],
  "task.delivered": ["deliver.pull_request"],
  "task.ended": [
    "task.completed",
    "task.failed",
    "task.cancelled",
    "task.resolved",
  ],
  "gate.answered": ["gate.answered"],
  // Also what tells the projection the answers a gate declares.
  "gate.opened": ["gate.opened"],
  "task.paused": ["task.paused"],
  "task.resumed": ["task.resumed"],
} as const satisfies Record<PublishedType, readonly EventType[]>;

/** Every private type the projection reads: the sources above, and one it only learns from. */
export const PROJECTION_READS: readonly EventType[] = [
  ...Object.values(PUBLISHED_FROM).flat(),
  // The repository a delivery goes to.
  "deliver.started",
];

/**
 * A stored event of a known type that cannot be published: written by a newer runtime, or without
 * what the published event needs. It is an error and not a gap, so no reader passes it unaware.
 */
export class UnpublishableEventError extends Error {
  readonly event: OfsEvent;
  /** The reason alone; the message also names the event. */
  readonly why: string;

  constructor(event: OfsEvent, why: string) {
    super(
      `event ${event.id} (${event.type}, number ${event.seq} of the log) of task ${event.taskId} cannot be published: ${why}`,
    );
    this.event = event;
    this.why = why;
  }
}

/** A published event and the private event it comes from. */
export interface Projected {
  source: OfsEvent;
  event: PublishedEvent;
}

/** What the events read so far say, for the later ones that need it. */
interface SoFar {
  factory: PublishedEvent["factory"];
  task?: PublishedEvent["task"];
  repository?: string;
  /** The last delivery of each pull request, by its URL. */
  deliveries: Map<string, PublishedOf<"task.delivered">["delivery"]>;
  /** The declared answers of each opened gate, by gate id. */
  answers: Map<string, readonly string[]>;
  outcome?: PublishedOf<"task.ended">["outcome"];
}

/** `value`, or the error that says what the log lacks. */
function need<T>(value: T | undefined, event: OfsEvent, what: string): T {
  if (value === undefined)
    throw new UnpublishableEventError(event, `the log does not hold ${what}`);
  return value;
}

/** Stable, because the private event is never changed, and one per type and version. */
const publishedId = (type: PublishedType, event: OfsEvent) =>
  `${type}/${versionOf(type)}/${event.id}`;

function envelope<T extends PublishedType>(
  type: T,
  event: OfsEvent,
  soFar: SoFar,
) {
  return {
    id: publishedId(type, event),
    type,
    version: versionOf(type),
    time: event.time,
    factory: soFar.factory,
    task: need(soFar.task, event, "the task's creation before it"),
  };
}

function created(
  event: EventOf<"task.created">,
  soFar: SoFar,
): PublishedOf<"task.created"> {
  const { ticket, name, nameFrom, actor, trigger } = event.payload;
  const task: PublishedEvent["task"] = { id: event.taskId };
  if (ticket !== undefined) task.ticket = ticket;
  // A derived name is text of the request, which is not published (1133).
  if (name !== undefined && nameFrom !== "derived") task.name = name;
  soFar.task = task;
  const started: PublishedOf<"task.created">["started"] = {};
  // A log from before the actor was recorded still names the poll that started a task.
  const via = actor?.via ?? (trigger === undefined ? undefined : "poll");
  if (via !== undefined) started.via = via;
  if (trigger !== undefined) started.automation = trigger.automation;
  return { ...envelope("task.created", event, soFar), started };
}

function delivered(
  event: EventOf<"deliver.pull_request">,
  soFar: SoFar,
): PublishedOf<"task.delivered"> {
  const { url, number, commit, base } = event.payload;
  const before = soFar.deliveries.get(url);
  const delivery = {
    id: before?.id ?? publishedId("task.delivered", event),
    revision: (before?.revision ?? 0) + 1,
  };
  soFar.deliveries.set(url, delivery);
  return {
    ...envelope("task.delivered", event, soFar),
    delivery,
    pullRequest: { url, number },
    repository: need(soFar.repository, event, "the delivery's start"),
    headCommit: commit,
    targetBranch: base,
  };
}

function ended(
  event: EventOf<
    "task.completed" | "task.failed" | "task.cancelled" | "task.resolved"
  >,
  soFar: SoFar,
): PublishedOf<"task.ended"> {
  if (event.type === "task.completed") soFar.outcome = "completed";
  else if (event.type === "task.failed") soFar.outcome = "failed";
  else if (event.type === "task.cancelled") soFar.outcome = "cancelled";
  return {
    ...envelope("task.ended", event, soFar),
    outcome: need(soFar.outcome, event, "the end that was resolved"),
    resolved: event.type === "task.resolved",
  };
}

/** Who answered; a log from before the actor was recorded has only `by` and the delegate's name. */
function answerer(
  payload: EventOf<"gate.answered">["payload"],
): PublishedOf<"gate.answered">["answeredBy"] {
  const { actor, by, delegate } = payload;
  if (actor !== undefined) return { kind: actor.kind, name: actor.name };
  if (by === "delegate")
    return delegate === undefined
      ? { kind: "delegate" }
      : { kind: "delegate", name: delegate };
  return by === "human" ? { kind: "person" } : { kind: "person", name: by };
}

function answered(
  event: EventOf<"gate.answered">,
  soFar: SoFar,
): PublishedOf<"gate.answered"> {
  const { gateId, gate, choice } = event.payload;
  const out: PublishedOf<"gate.answered"> = {
    ...envelope("gate.answered", event, soFar),
    gate,
    stage: need(event.stage, event, "the gate's stage"),
    answeredBy: answerer(event.payload),
  };
  // A gate that declares no answers takes any words as its choice, and those stay private.
  if (choice !== undefined && soFar.answers.get(gateId)?.includes(choice))
    out.choice = choice;
  return out;
}

/**
 * Experimental, so it may never stand in the way of a stable type: an opening whose log does not
 * say the stage publishes nothing, where a stable type would be an error.
 */
function opened(
  event: EventOf<"gate.opened">,
  soFar: SoFar,
): PublishedOf<"gate.opened"> | undefined {
  soFar.answers.set(event.payload.gateId, event.payload.answers ?? []);
  if (event.stage === undefined) return undefined;
  return {
    ...envelope("gate.opened", event, soFar),
    gate: event.payload.gate,
    stage: event.stage,
  };
}

/** What one private event publishes; undefined for one the projection only learns from. */
function publish(event: OfsEvent, soFar: SoFar): PublishedEvent | undefined {
  switch (event.type) {
    case "task.created":
      return created(event, soFar);
    case "deliver.pull_request":
      return delivered(event, soFar);
    case "task.completed":
    case "task.failed":
    case "task.cancelled":
    case "task.resolved":
      return ended(event, soFar);
    case "gate.answered":
      return answered(event, soFar);
    case "deliver.started":
      soFar.repository = event.payload.repository;
      return undefined;
    case "gate.opened":
      return opened(event, soFar);
    case "task.paused": {
      const { how } = event.payload;
      return { ...envelope("task.paused", event, soFar), how };
    }
    case "task.resumed":
      return envelope("task.resumed", event, soFar);
    default:
      return undefined;
  }
}

/** What one stored event publishes, checked; throws an `UnpublishableEventError` when it cannot. */
function project(source: OfsEvent, soFar: SoFar): PublishedEvent | undefined {
  if (source.schemaVersion > EVENT_SCHEMA_VERSION)
    throw new UnpublishableEventError(
      source,
      "a newer runtime wrote it; upgrade ofs-runtime to read it",
    );
  const event = publish(source, soFar);
  if (event === undefined) return undefined;
  const checked = publishedEventSchema.safeParse(event);
  if (!checked.success)
    throw new UnpublishableEventError(
      source,
      checked.error.issues
        .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
        .join("; "),
    );
  return checked.data;
}

/**
 * After an event that was passed over: the repository or the outcome it would have replaced is no
 * longer known, so a later event that needs it cannot be published either, and never carries the
 * value from before.
 */
function forget({ type }: OfsEvent, soFar: SoFar): void {
  if (type === "deliver.started") delete soFar.repository;
  if (PUBLISHED_FROM["task.ended"].some((end) => end === type))
    delete soFar.outcome;
}

/**
 * The published events of one task, in log order. `events` is the task's log from its first event,
 * whole or cut anywhere; a type the projection does not read publishes nothing. An event that
 * cannot be published is thrown, unless `passOver` takes it: the events after it then follow.
 */
export function projectTask(
  factory: PublishedEvent["factory"],
  events: readonly OfsEvent[],
  passOver?: (error: UnpublishableEventError) => void,
): Projected[] {
  const soFar: SoFar = { factory, deliveries: new Map(), answers: new Map() };
  const out: Projected[] = [];
  for (const source of events) {
    if (!PROJECTION_READS.includes(source.type)) continue;
    try {
      const event = project(source, soFar);
      if (event !== undefined) out.push({ source, event });
    } catch (error) {
      if (passOver === undefined || !(error instanceof UnpublishableEventError))
        throw error;
      forget(source, soFar);
      passOver(error);
    }
  }
  return out;
}
