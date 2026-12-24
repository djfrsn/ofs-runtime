/**
 * `x-ofs.documents`: the documents a leaf stage attaches to its task when it completes.
 *
 * The stage lists files of the folder it works in. After its checks pass and its work is
 * committed, the runtime reads each one and attaches it (docs/execution.md). A listed file that
 * is not there is not an error — the stage may have had nothing to write — and is logged as not
 * found. A file that breaks a rule fails the stage's attempt with a message the agent can act on,
 * the way a failed check does. A command stage (`x-ofs.run`) has nobody to ask again: there the
 * file is left out, `document.refused` says which and why, and the task goes on
 * (D-run-documents-1).
 *
 * Only files of that folder are read: the path is checked as written **and** with every symlink
 * resolved, so a stage cannot point the runtime at a file outside its workspace
 * (decision 268).
 */
import { readFileSync, realpathSync, statSync } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";
import { newEvent, type EventContext, type NewEvent } from "../exec/events.js";
import type { Store } from "../exec/store.js";
import { isObject, isString } from "../load/json.js";
import type { Json, Stage } from "../model/types.js";
import {
  documentEvents,
  documentsProblem,
  type DocumentCandidate,
} from "./attach.js";
import { attachedBytes } from "./log.js";
import { fileName, MAX_DOCUMENT_BYTES } from "./types.js";

/** One entry of `x-ofs.documents`: a file of the stage's folder, under its own name or the file's. */
export interface StageDocumentRef {
  path: string;
  name?: string;
}

function refOf(value: Json): StageDocumentRef | undefined {
  if (!isObject(value)) return undefined;
  const path = value["path"];
  const name = value["name"];
  if (!isString(path)) return undefined;
  const ref: StageDocumentRef = { path };
  if (isString(name) && name !== "") ref.name = name;
  return ref;
}

/** The stage's `x-ofs.documents`, empty when it declares none. */
export function stageDocumentRefs(stage: Stage): StageDocumentRef[] {
  const x = stage.ext["x-ofs"];
  const list = isObject(x) ? x["documents"] : undefined;
  if (!Array.isArray(list)) return [];
  const out: StageDocumentRef[] = [];
  for (const entry of list) {
    const ref = refOf(entry);
    if (ref !== undefined) out.push(ref);
  }
  return out;
}

/** What reading one listed file gave: its text, nothing at all, or why the stage cannot have it. */
type FileRead =
  | { kind: "read"; content: string }
  | { kind: "missing" }
  | { kind: "failed"; reason: string };

/** True when `target` is `dir` itself or is not inside it. */
function leaves(dir: string, target: string): boolean {
  const rel = relative(dir, target);
  return rel === "" || rel.startsWith("..") || isAbsolute(rel);
}

/** The segments of a path as it was written, with either separator. */
const segments = (path: string): string[] => path.split(/[/\\]/);

/** A listed path the runtime will not read, with the rule it breaks. */
function refused(path: string, why: string): FileRead {
  return {
    kind: "failed",
    reason: `x-ofs.documents lists ${JSON.stringify(path)}, which ${why}: a path names a file inside the folder the stage works in, written without \`..\` and not absolute`,
  };
}

/**
 * Reads one listed file of the stage's folder, refusing a path that leaves it — as written and
 * as it really is: no `..` segment and not absolute, and no symlink the stage made inside its own
 * folder may reach a file outside it (decision 268). A path that resolves to nothing is
 * missing, which is no error.
 */
function readListed(cwd: string, path: string): FileRead {
  if (isAbsolute(path)) return refused(path, "is an absolute path");
  if (segments(path).includes(".."))
    return refused(path, "holds a `..` segment");
  const outside = refused(path, "reaches a file outside that folder");
  if (leaves(cwd, resolve(cwd, path))) return outside;
  let file: string;
  let size: number;
  try {
    // The real path, with every link resolved, against the real folder (a workspace folder can
    // itself be reached through a link).
    file = realpathSync(resolve(cwd, path));
    if (leaves(realpathSync(cwd), file)) return outside;
    const stat = statSync(file);
    if (!stat.isFile())
      return {
        kind: "failed",
        reason: `${path} is not a regular file, so it cannot be attached as a document`,
      };
    size = stat.size;
  } catch {
    return { kind: "missing" };
  }
  if (size > MAX_DOCUMENT_BYTES) {
    return {
      kind: "failed",
      reason: `${path} is ${size} bytes, and a document is at most ${MAX_DOCUMENT_BYTES} bytes. Write a shorter one.`,
    };
  }
  return { kind: "read", content: readFileSync(file, "utf8") };
}

/** Whether the stage's work is a command (`x-ofs.run`), which cannot be asked for a better file. */
function runsCommand(stage: Stage): boolean {
  const x = stage.ext["x-ofs"];
  return isObject(x) && isObject(x["run"]);
}

/**
 * The same for a command stage, where nothing about a file may stop the task: one that is there
 * and cannot be read (no right to, or gone since it was looked at) is left out like any other.
 */
function readLeniently(cwd: string, path: string): FileRead {
  try {
    return readListed(cwd, path);
  } catch {
    return { kind: "failed", reason: `${path} is there and cannot be read` };
  }
}

/** The listed files of one stage, by what became of each. */
interface Listed {
  candidates: DocumentCandidate[];
  notFound: string[];
  /** The files of a command stage that broke a rule. */
  refused: { path: string; reason: string }[];
  /** Why the attempt of an agent's stage failed. */
  failed?: string;
}

const candidateOf = (
  ref: StageDocumentRef,
  content: string,
): DocumentCandidate => ({
  name: ref.name ?? fileName(ref.path),
  content,
  source: ref.path,
  file: fileName(ref.path),
});

/** An agent's stage: the first file that breaks a rule ends the reading, and the attempt. */
function readForAgent(
  refs: readonly StageDocumentRef[],
  cwd: string,
  already: number,
): Listed {
  const out: Listed = { candidates: [], notFound: [], refused: [] };
  for (const ref of refs) {
    const read = readListed(cwd, ref.path);
    if (read.kind === "failed") return { ...out, failed: read.reason };
    if (read.kind === "missing") out.notFound.push(ref.path);
    else out.candidates.push(candidateOf(ref, read.content));
  }
  if (out.candidates.length === 0) return out;
  const problem = documentsProblem(out.candidates, already);
  return problem === undefined ? out : { ...out, failed: problem };
}

/** A command stage: each file is judged by itself, in the order listed, and the rest go on. */
function readForCommand(
  refs: readonly StageDocumentRef[],
  cwd: string,
  already: number,
): Listed {
  const out: Listed = { candidates: [], notFound: [], refused: [] };
  for (const ref of refs) {
    const read = readLeniently(cwd, ref.path);
    if (read.kind === "missing") {
      out.notFound.push(ref.path);
      continue;
    }
    if (read.kind === "failed") {
      out.refused.push({ path: ref.path, reason: read.reason });
      continue;
    }
    const candidate = candidateOf(ref, read.content);
    const reason = documentsProblem([...out.candidates, candidate], already);
    if (reason === undefined) out.candidates.push(candidate);
    else out.refused.push({ path: ref.path, reason });
  }
  return out;
}

/** The events to log for a stage's documents, or why the attempt is sent back. */
export interface StageDocumentsResult {
  events: NewEvent[];
  /** The stage's attempt failed: this is what the agent is told, as a failed check is. */
  failed?: string;
}

/**
 * Reads every file of the stage's `x-ofs.documents` and attaches it. Returns no events for a
 * stage that declares none, so a factory without documents runs exactly as before.
 */
export function collectStageDocuments(input: {
  store: Store;
  taskId: string;
  stage: Stage;
  visit: number;
  /** The folder the stage works in (the task's workspace). */
  cwd: string;
  context?: Partial<EventContext> | undefined;
}): StageDocumentsResult {
  const refs = stageDocumentRefs(input.stage);
  if (refs.length === 0) return { events: [] };
  const { store, visit, context } = input;
  const attached = store.eventsOf(input.taskId, ["document.attached"]);
  const readAll = runsCommand(input.stage) ? readForCommand : readForAgent;
  const read = readAll(refs, input.cwd, attachedBytes(attached));
  const events: NewEvent[] = [];
  if (read.notFound.length > 0) {
    events.push(
      newEvent("document.not_found", { visit, paths: read.notFound }, context),
    );
  }
  if (read.failed !== undefined) return { events, failed: read.failed };
  for (const one of read.refused)
    events.push(newEvent("document.refused", { visit, ...one }, context));
  events.push(
    ...documentEvents({
      store,
      candidates: read.candidates,
      by: { kind: "stage", stage: input.stage.name, visit },
      events: attached,
      context,
    }),
  );
  return { events };
}
