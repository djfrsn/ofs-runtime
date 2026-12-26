/** The documents of a queued task: the rules of `ofs run --attach`, with the texts in the store's blobs. */
import {
  type DocumentCandidate,
  documentsProblem,
} from "../documents/attach.js";
import { decodeEntities } from "../documents/html-text.js";
import { documentKind, documentTitle } from "../documents/types.js";
import type { Store } from "../exec/store.js";
import { type QueueDocument, QueueError, type QueueTask } from "./model.js";

/** Why these cannot be attached beside the ones the task has. */
export function documentsRefusal(
  given: readonly DocumentCandidate[],
  has: readonly QueueDocument[] = [],
): string | undefined {
  const kept = has.filter(({ name }) =>
    given.every((one) => one.name !== name),
  );
  return documentsProblem(
    given,
    kept.reduce((sum, { size }) => sum + size, 0),
  );
}

/**
 * Keeps the texts and gives the documents, each new one in the place of one of the same name. A
 * text no document names is left when the change it is for is refused; the next write of it uses it.
 */
export function withDocuments(
  store: Store,
  given: readonly DocumentCandidate[],
  has: readonly QueueDocument[] = [],
): QueueDocument[] {
  const problem = documentsRefusal(given, has);
  if (problem !== undefined) throw new QueueError(problem);
  const made = given.flatMap(({ name, content }) => {
    const kind = documentKind(name);
    if (kind === undefined) return [];
    const { sha256, size } = store.putText(content, { blob: true });
    const title = documentTitle(kind, content, name, decodeEntities);
    return [{ name, title, kind, size, sha256 }];
  });
  const kept = has.map(
    (one) => made.find(({ name }) => name === one.name) ?? one,
  );
  return [...kept, ...made.filter((one) => !kept.includes(one))];
}

export function withoutDocument(
  key: string,
  { documents }: QueueTask,
  name: string,
): QueueDocument[] {
  if (documents.every((one) => one.name !== name))
    throw new QueueError(`${key} has no document ${name}`);
  return documents.filter((one) => one.name !== name);
}

export const documentText = (store: Store, { sha256, size }: QueueDocument) =>
  store.readText({ sha256, size, blob: `blobs/${sha256}` });
