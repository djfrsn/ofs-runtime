/**
 * The documents of a task as files its agents can open: before a stage's turn the newest version of
 * each is in `documents/` of the task's scratch folder, by its name in the task
 * (docs/execution.md, "Documents of a task").
 *
 * They are copies. The task's log says what a document is, and nothing here is read back into it: a
 * copy an agent changed is replaced. The agent can write in that folder, so a link it left at
 * `documents` or at a document's name is taken away and never followed, and a copy is written beside
 * its place and moved there, because writing into a file that is there would also change whatever
 * else is a hard link to it.
 */
import { createHash, randomUUID } from "node:crypto";
import {
  closeSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join } from "node:path";
import { openScratch } from "../exec/scratch.js";
import { newEvent, type EventContext, type NewEvent } from "../exec/events.js";
import type { Store } from "../exec/store.js";
import { describeError } from "../harness/errors.js";
import {
  documentContent,
  storedDocuments,
  type DocumentVersion,
} from "./log.js";
import { sessionDocumentsSection } from "./prompt.js";

/** The folder's name in the task's scratch folder. */
const DOCUMENTS_FOLDER = "documents";

/** What became of the copies of a task's documents. */
interface DocumentCopies {
  /** The path of each document whose copy is there, by the document's name. */
  files: Map<string, string>;
  /** The documents that could not be written, each with the reason. */
  failed: { name: string; reason: string }[];
}

/** Opens `documents/`, as a folder that really is in the scratch folder. */
function openFolder(scratch: string): string {
  const root = openScratch(scratch);
  if (!lstatSync(root).isDirectory())
    throw new Error(`the scratch folder ${root} is a link`);
  const folder = join(root, DOCUMENTS_FOLDER);
  const found = lstatSync(folder, { throwIfNoEntry: false });
  if (found?.isDirectory()) return folder;
  if (found?.isSymbolicLink()) unlinkSync(folder);
  mkdirSync(folder);
  return folder;
}

/** Whether a regular file with the document's own content is at `file`. */
function holds(file: string, document: DocumentVersion): boolean {
  const found = lstatSync(file, { throwIfNoEntry: false });
  if (!found?.isFile() || found.size !== document.size) return false;
  try {
    const digest = createHash("sha256").update(readFileSync(file));
    return digest.digest("hex") === document.sha256;
  } catch {
    // Not readable any more: it is written again.
    return false;
  }
}

/**
 * Puts a file with `content` at `file`, through a draft beside it that is moved there. The draft's
 * name is a new one, so that no file of the agent's is in its way; where it is taken after all this
 * throws, and the file that has it stays. A runner that is killed before the move leaves the draft
 * there, and the next turn writes the copy with another one.
 */
export function replaceFile(
  file: string,
  content: string,
  id: string = randomUUID(),
): void {
  const draft = join(dirname(file), `.${basename(file)}.${id}`);
  const opened = openSync(draft, "wx");
  // From here on the draft is this call's own.
  try {
    try {
      writeFileSync(opened, content);
    } finally {
      closeSync(opened);
    }
    renameSync(draft, file);
  } catch (error) {
    rmSync(draft, { force: true });
    throw error;
  }
}

/** Puts one document's copy in place, unless it is there already, and returns its path. */
function putCopy(
  store: Store,
  scratch: string,
  document: DocumentVersion,
): string {
  const file = join(openFolder(scratch), document.name);
  if (!holds(file, document))
    replaceFile(file, documentContent(store, document));
  return file;
}

/** Writes the newest version of each document of the task into its scratch folder. Never throws for one it cannot write. */
function writeDocumentCopies(
  store: Store,
  taskId: string,
  scratch: string | undefined,
): DocumentCopies {
  const copies: DocumentCopies = { files: new Map(), failed: [] };
  if (scratch === undefined) return copies;
  for (const document of storedDocuments(store, taskId)) {
    const { name } = document;
    try {
      copies.files.set(name, putCopy(store, scratch, document));
    } catch (error) {
      copies.failed.push({ name, reason: describeError(error) });
    }
  }
  return copies;
}

/** What a stage's next turn needs of the task's documents. */
interface TurnDocuments {
  /** The section of its prompt, or "" (`prompt.ts`). */
  section: string;
  /** A `document.not_written` for each document its agent has no copy of. */
  notes: NewEvent[];
}

/** Puts the copies right for a stage's next turn, and writes the section of its prompt, which names them. */
export function documentsForTurn(
  store: Store,
  turn: { taskId: string; sessionKey: string; visit: number },
  scratch: string | undefined,
  context: EventContext,
): TurnDocuments {
  const { taskId, sessionKey, visit } = turn;
  const { files, failed } = writeDocumentCopies(store, taskId, scratch);
  return {
    section: sessionDocumentsSection(store, taskId, sessionKey, files),
    notes: failed.map((one) =>
      newEvent("document.not_written", { visit, ...one }, context),
    ),
  };
}
