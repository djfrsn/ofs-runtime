/**
 * The pull request artifacts of a delivery (docs/delivery.md): the documents the runtime publishes
 * on the pull request after it opened or updated it. Kept apart from `types.ts` and from
 * `src/exec/events.ts` so each file stays small; every event type here is documented in
 * `docs/events.md`.
 *
 * Nothing here holds a body, a remote URL or a token: an event says which document was published,
 * what it was called, how large it was and which commit it belongs to.
 */

/** Which document of the task an artifact is. */
export type ArtifactKind =
  /** The evidence sheet of the task (docs/proof.md). */
  | "evidence"
  /** The reviews of the task, as one self-contained HTML document. */
  | "review"
  /** One document attached to the task (docs/execution.md). */
  | "document";

/** What GitHub is told the artifact is: HTML it shows, or anything else (Markdown, text). */
export type ArtifactType = "embedded_html" | "generic";

/** Why a document was not published. The delivery never fails because of one (docs/delivery.md). */
export type ArtifactCause =
  /** The body is over the size the runtime sends, so it was not sent at all. */
  | "too-large"
  /** `gh api` refused or failed: the preview is off, a permission is missing, no such route. */
  | "publish-failed"
  /** The text of an attached document is not in the factory's blobs any more. */
  | "content-missing"
  /** It holds text of another task's log, which stays on this machine (docs/improve.md, "Loops that start tasks"). */
  | "log-text";

/** The stage visit and attempt an artifact event belongs to. */
interface ArtifactAt {
  visit: number;
  attempt: number;
}

/** What both events of an artifact say about the document itself. */
interface ArtifactFacts extends ArtifactAt {
  /** The name the artifact has on the pull request: one fixed name per task and kind. */
  name: string;
  kind: ArtifactKind;
  type: ArtifactType;
  /** Size of the body in bytes (UTF-8), whether it was sent or not. */
  bytes: number;
  /** The delivered commit the artifact is tied to (`commit_oid`). */
  commit: string;
  /** The identity the `gh` command acted as, when it is not the reserved `default`. */
  identity?: string;
}

/** One document was published on the pull request. */
export interface DeliverArtifactPublishedPayload extends ArtifactFacts {
  /**
   * What GitHub answered: `created` for the first publish of that name (201), `replaced` for a
   * later one (200), `unknown` when the answer carried no status line.
   */
  result: "created" | "replaced" | "unknown";
}

/** One document was not published; the pull request is the delivery and stays as it is. */
export interface DeliverArtifactSkippedPayload extends ArtifactFacts {
  cause: ArtifactCause;
  /** One sentence for a person: what happened and what to do. Never a credential. */
  reason: string;
}

/** The payloads of the artifact events (part of `PayloadMap`). */
export interface ArtifactPayloadMap {
  "deliver.artifact_published": DeliverArtifactPublishedPayload;
  "deliver.artifact_skipped": DeliverArtifactSkippedPayload;
}

/**
 * One artifact of the task's last delivery, read from its log. What `ofs show`, the MCP task
 * record and the control room's API carry.
 */
export interface TaskArtifact {
  name: string;
  kind: ArtifactKind;
  type: ArtifactType;
  bytes: number;
  /** Set when it was published; absent when it was skipped or failed. */
  result?: "created" | "replaced" | "unknown";
  /** Set when it was not published. */
  cause?: ArtifactCause;
  reason?: string;
}
