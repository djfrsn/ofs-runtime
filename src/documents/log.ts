/**
 * The documents of a task, read from its log alone. Nothing caches them: the `document.attached`
 * events are the list, so `rebuildTaskState` and `ofs verify` have nothing more to compare
 * (decision 262).
 */
import type { OfsEvent } from "../exec/events.js";
import type { Store } from "../exec/store.js";
import type { DocumentAttachedPayload } from "./types.js";

/** One attachment of one name, as the log holds it. */
export interface DocumentVersion extends DocumentAttachedPayload {
  /** The event that attached it: its id, its position in the factory's log and its time. */
  eventId: string;
  seq: number;
  at: string;
}

/** Every attachment of the task, oldest first. */
function documentVersions(events: readonly OfsEvent[]): DocumentVersion[] {
  const out: DocumentVersion[] = [];
  for (const event of events) {
    if (event.type !== "document.attached") continue;
    out.push({
      ...event.payload,
      eventId: event.id,
      seq: event.seq,
      at: event.time,
    });
  }
  return out;
}

/** The newest version of each name, in the order the names were first attached. */
export function latestDocuments(
  events: readonly OfsEvent[],
): DocumentVersion[] {
  const byName = new Map<string, DocumentVersion>();
  for (const version of documentVersions(events)) {
    const seen = byName.get(version.name);
    if (seen === undefined || version.version >= seen.version)
      byName.set(version.name, version);
  }
  return [...byName.values()];
}

/** One version of one name: the newest when `version` is undefined, else exactly that one. */
export function findDocument(
  events: readonly OfsEvent[],
  name: string,
  version?: number,
): DocumentVersion | undefined {
  const versions = documentVersions(events).filter((v) => v.name === name);
  if (version === undefined) return versions.at(-1);
  return versions.find((v) => v.version === version);
}

/** The version number the next attachment of `name` gets. */
export function nextVersion(events: readonly OfsEvent[], name: string): number {
  return (findDocument(events, name)?.version ?? 0) + 1;
}

/** The bytes every version of every document of the task holds together. */
export function attachedBytes(events: readonly OfsEvent[]): number {
  return documentVersions(events).reduce((sum, v) => sum + v.size, 0);
}

/** The newest version of each document of a task, read from the store by type. */
export function storedDocuments(
  store: Store,
  taskId: string,
): DocumentVersion[] {
  return latestDocuments(store.eventsOf(taskId, ["document.attached"]));
}

/** A document a command stage listed and could not attach, and why. */
export interface DocumentLeftOut {
  stage: string;
  visit: number;
  /** The path of `x-ofs.documents`, as the stage wrote it. */
  path: string;
  reason: string;
}

/**
 * What the newest finished visit of each command stage listed and could not attach: a file that
 * was not there, or that broke a rule. The missing files of an agent's stage are not in it: its
 * agent may have had nothing to write (decision 263).
 */
export function documentsLeftOut(
  store: Store,
  taskId: string,
): DocumentLeftOut[] {
  const events = store.eventsOf(taskId, [
    "document.refused",
    "document.not_found",
  ]);
  if (events.length === 0) return [];
  const newest = new Map<string, number>();
  for (const { stage, payload } of store.eventsOf(taskId, ["command.ended"])) {
    if (stage !== undefined && payload.result === "success")
      newest.set(stage, payload.visit);
  }
  const out: DocumentLeftOut[] = [];
  for (const event of events) {
    const { stage } = event;
    const { visit } = event.payload;
    if (stage === undefined || newest.get(stage) !== visit) continue;
    if (event.type === "document.refused") {
      const { path, reason } = event.payload;
      out.push({ stage, visit, path, reason });
      continue;
    }
    const reason = "no such file was there when the command ended";
    for (const path of event.payload.paths)
      out.push({ stage, visit, path, reason });
  }
  return out;
}

/** One version of one document of a task, read from the store by type. */
export function storedDocument(
  store: Store,
  taskId: string,
  name: string,
  version?: number,
): DocumentVersion | undefined {
  return findDocument(
    store.eventsOf(taskId, ["document.attached"]),
    name,
    version,
  );
}

/** The whole text of one attached document, from the blob it was written to. */
export function documentContent(
  store: Store,
  version: DocumentVersion,
): string {
  return store.readText({
    sha256: version.sha256,
    size: version.size,
    blob: `blobs/${version.sha256}`,
  });
}

/**
 * The documents to put in the next prompt of one conversation: every name's newest version that
 * was attached after the conversation's last completed turn, or all of them when it has had
 * none. So a stage's first prompt in a session carries them all, a re-ask carries none again, and
 * one attached while the session was open is carried once, in the next prompt (docs/execution.md).
 */
export function documentsForSession(
  events: readonly OfsEvent[],
  sessionKey: string,
): DocumentVersion[] {
  let lastTurn = 0;
  for (const event of events) {
    if (
      event.type === "turn.completed" &&
      event.payload.sessionKey === sessionKey
    )
      lastTurn = event.seq;
  }
  return latestDocuments(events).filter((v) => v.seq > lastTurn);
}

/**
 * The same, read from the store by type: the two kinds of event it needs, in log order, so a
 * prompt of a task with thousands of events costs only its attachments and its turns.
 */
export function sessionDocuments(
  store: Store,
  taskId: string,
  sessionKey: string,
): DocumentVersion[] {
  const events: OfsEvent[] = [
    ...store.eventsOf(taskId, ["document.attached"]),
    ...store.eventsOf(taskId, ["turn.completed"]),
  ];
  return documentsForSession(
    events.toSorted((a, b) => a.seq - b.seq),
    sessionKey,
  );
}
