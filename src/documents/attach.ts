/**
 * Attaching documents to a task: the rules every attacher obeys (the kinds, the sizes, the
 * names), and the `document.attached` events that record one batch. The text itself goes to a
 * blob of the factory's store; the event holds only what the list needs.
 *
 * Both ways in use this module: the person who starts the task (`ofs run --attach`, the MCP tool
 * `start_task`) and a stage that declares `x-ofs.documents` (`stage.ts`).
 */
import { noteActor, type Actor } from "../exec/actor.js";
import { newEvent, type NewEvent, type OfsEvent } from "../exec/events.js";
import type { EventContext } from "../exec/events.js";
import type { Store } from "../exec/store.js";
import { decodeEntities } from "./html-text.js";
import { nextVersion } from "./log.js";
import {
  DOCUMENT_EXTENSIONS,
  DOCUMENT_NAME,
  documentKind,
  documentTitle,
  MAX_DOCUMENT_BYTES,
  MAX_TASK_DOCUMENT_BYTES,
  type DocumentAttachedPayload,
  type DocumentSource,
} from "./types.js";

/** One document about to be attached. */
export interface DocumentCandidate {
  /** Its name in the task. */
  name: string;
  /** Its whole text. */
  content: string;
  /** What a message calls it: the path or the name the attacher gave. */
  source: string;
  /**
   * The file the text was read from, when it is not the name: a stage may list `design.html`
   * under another name, and what the document is follows the file, not the name it is given.
   */
  file?: string;
}

/** What the document is: by the file it was read from, else by its name. */
const kindOf = (candidate: DocumentCandidate) =>
  documentKind(candidate.file ?? candidate.name);

const mib = (bytes: number): string =>
  `${Math.round(bytes / (1024 * 1024))} MiB`;

/** Why this one document cannot be attached, naming the file and the rule, or undefined. */
export function documentProblem(
  candidate: DocumentCandidate,
): string | undefined {
  const { name, source } = candidate;
  if (!DOCUMENT_NAME.test(name)) {
    return `${source}: a document name is a plain file name of letters, digits, \`.\`, \`_\` and \`-\`, at most 120 characters, and ${JSON.stringify(name)} is not one`;
  }
  if (kindOf(candidate) === undefined) {
    return `${source}: a document is ${DOCUMENT_EXTENSIONS}, and ${JSON.stringify(candidate.file ?? name)} is none of them`;
  }
  const size = Buffer.byteLength(candidate.content, "utf8");
  if (size > MAX_DOCUMENT_BYTES) {
    return `${source}: a document is at most ${mib(MAX_DOCUMENT_BYTES)}, and this one is ${size} bytes`;
  }
  return undefined;
}

/**
 * Why this batch cannot be attached: a problem of one document, the same name twice in one
 * batch, or more than `MAX_TASK_DOCUMENT_BYTES` for the task with `already` bytes in it.
 */
export function documentsProblem(
  candidates: readonly DocumentCandidate[],
  already = 0,
): string | undefined {
  const seen = new Set<string>();
  let total = already;
  for (const candidate of candidates) {
    const problem = documentProblem(candidate);
    if (problem !== undefined) return problem;
    if (seen.has(candidate.name))
      return `${candidate.source}: the document name ${JSON.stringify(candidate.name)} is given twice in one attachment`;
    seen.add(candidate.name);
    total += Buffer.byteLength(candidate.content, "utf8");
  }
  if (total > MAX_TASK_DOCUMENT_BYTES) {
    return `the documents of one task are at most ${mib(MAX_TASK_DOCUMENT_BYTES)} together, and these would make ${total} bytes`;
  }
  return undefined;
}

/**
 * The events of one batch, with every text written to a blob first. The caller has already
 * checked the batch with `documentsProblem`; `events` is the task's log so far, which decides
 * each version number.
 */
export function documentEvents(input: {
  store: Store;
  candidates: readonly DocumentCandidate[];
  by: DocumentSource;
  events: readonly OfsEvent[];
  context?: Partial<EventContext> | undefined;
  actor?: Actor | undefined;
}): NewEvent[] {
  const { store, candidates, by } = input;
  const versions = new Map<string, number>();
  const out: NewEvent[] = [];
  for (const candidate of candidates) {
    const kind = kindOf(candidate);
    if (kind === undefined) continue;
    const ref = store.putText(candidate.content, { blob: true });
    const version =
      versions.get(candidate.name) ?? nextVersion(input.events, candidate.name);
    versions.set(candidate.name, version + 1);
    const payload: DocumentAttachedPayload = {
      name: candidate.name,
      title: documentTitle(
        kind,
        candidate.content,
        candidate.name,
        decodeEntities,
      ),
      kind,
      size: ref.size,
      sha256: ref.sha256,
      version,
      by,
    };
    noteActor(payload, input.actor);
    out.push(newEvent("document.attached", payload, input.context));
  }
  return out;
}
