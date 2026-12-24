/**
 * What a delivery publishes as pull request artifacts and what each one is called
 * (docs/delivery.md): the evidence sheet of the task, its reviews as one HTML document, and the
 * documents attached to it, every one or those the stage names.
 *
 * Built from the task's event log and the factory's blobs by the runtime alone, with no model
 * call. Each kind has **one fixed name per task**, so publishing again replaces what is there
 * instead of adding a second copy (346).
 */
import { z } from "zod";
import { readBlob } from "../proof/blobs.js";
import { proofSummary } from "../proof/summary.js";
import { renderSheet } from "../proof/sheet.js";
import type { ArtifactKind, ArtifactType } from "./artifact-types.js";
import { reviewDocument } from "./review-html.js";
import type { ArtifactsSpec } from "./settings.js";
import type { LogEvent } from "./test-plan.js";

/** One document a delivery is about to publish. */
export interface PlannedArtifact {
  /** The name it has on the pull request. No extension is needed or checked for. */
  name: string;
  kind: ArtifactKind;
  type: ArtifactType;
  /** The whole text to send; undefined when it could not be read any more. */
  body?: string;
  /** Bytes of that text (UTF-8); for a text that is gone, what the log recorded. */
  bytes: number;
}

/** The fields of a `document.attached` payload this module reads (docs/events.md). */
const Attached = z.object({
  name: z.string(),
  kind: z.enum(["html", "markdown", "text"]),
  size: z.number(),
  sha256: z.string(),
  version: z.number(),
});

type AttachedDocument = z.infer<typeof Attached>;

/**
 * The name each kind has on the pull request. The task's id is part of every one of them, which
 * is what makes the name fixed and says which task the document belongs to, and the `ofs-` prefix
 * says the runtime wrote it (346).
 */
const evidenceArtifactName = (taskId: string): string =>
  `ofs-evidence-${taskId}.html`;
const reviewArtifactName = (taskId: string): string =>
  `ofs-review-${taskId}.html`;
const documentArtifactName = (taskId: string, name: string): string =>
  `ofs-document-${taskId}-${name}`;

/** An HTML document is HTML; Markdown and plain text are what GitHub calls generic (347). */
function documentType(kind: AttachedDocument["kind"]): ArtifactType {
  return kind === "html" ? "embedded_html" : "generic";
}

/** The newest version of each document of the task, in the order the names were first attached. */
function latestAttached(events: readonly LogEvent[]): AttachedDocument[] {
  const byName = new Map<string, AttachedDocument>();
  for (const event of events) {
    if (event.type !== "document.attached") continue;
    const parsed = Attached.safeParse(event.payload);
    if (!parsed.success) continue;
    const seen = byName.get(parsed.data.name);
    if (seen === undefined || parsed.data.version >= seen.version)
      byName.set(parsed.data.name, parsed.data);
  }
  return [...byName.values()];
}

/** A text that was written to a blob of the factory's store, or undefined when it is gone. */
function blobText(factoryDir: string, sha256: string): string | undefined {
  return readBlob(factoryDir, `blobs/${sha256}`)?.toString("utf8");
}

/** One planned artifact of a text the runtime built itself, which is always HTML. */
function htmlArtifact(
  name: string,
  kind: ArtifactKind,
  body: string,
): PlannedArtifact {
  return {
    name,
    kind,
    type: "embedded_html",
    body,
    bytes: Buffer.byteLength(body, "utf8"),
  };
}

/** The evidence sheet of the task, when the factory makes one (its log holds a proof plan). */
function evidenceArtifact(input: {
  taskId: string;
  events: readonly LogEvent[];
  factoryDir: string;
}): PlannedArtifact | undefined {
  if (proofSummary(input.events).plan === null) return undefined;
  const sheet = renderSheet(input.events, {
    readBlob: (ref) => readBlob(input.factoryDir, ref),
  });
  return htmlArtifact(evidenceArtifactName(input.taskId), "evidence", sheet);
}

/** One attached document, with its text read back from the blob it was written to. */
function documentArtifact(
  taskId: string,
  factoryDir: string,
  doc: AttachedDocument,
): PlannedArtifact {
  const body = blobText(factoryDir, doc.sha256);
  const planned: PlannedArtifact = {
    name: documentArtifactName(taskId, doc.name),
    kind: "document",
    type: documentType(doc.kind),
    bytes: body === undefined ? doc.size : Buffer.byteLength(body, "utf8"),
  };
  if (body !== undefined) planned.body = body;
  return planned;
}

/**
 * The documents this delivery publishes, in the order they are sent: the evidence sheet, the
 * reviews, then the attached documents. A kind the stage turned on that has nothing to publish —
 * no proof plan, no review round (a review the policy skipped is none), no document — adds nothing
 * and is recorded as nothing (349). So does a name the task has no document for, and a document
 * the stage's list does not name (D-named-documents-1).
 */
export function planArtifacts(input: {
  spec: ArtifactsSpec;
  taskId: string;
  /** The task's log and the events of the step that is not stored yet. */
  events: readonly LogEvent[];
  /** The factory's own folder, which holds the blobs of the documents and of the evidence. */
  factoryDir: string;
}): PlannedArtifact[] {
  const { spec, taskId, events, factoryDir } = input;
  const out: PlannedArtifact[] = [];
  if (spec.evidence) {
    const sheet = evidenceArtifact({ taskId, events, factoryDir });
    if (sheet !== undefined) out.push(sheet);
  }
  if (spec.review) {
    const reviews = reviewDocument(events, taskId);
    if (reviews !== undefined)
      out.push(htmlArtifact(reviewArtifactName(taskId), "review", reviews));
  }
  const { documents } = spec;
  if (documents !== false) {
    for (const doc of latestAttached(events))
      if (documents === true || documents.includes(doc.name))
        out.push(documentArtifact(taskId, factoryDir, doc));
  }
  return out;
}
