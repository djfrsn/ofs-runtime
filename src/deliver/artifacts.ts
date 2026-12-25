/**
 * The pull request artifacts of a delivery (docs/delivery.md): after the runtime has opened or
 * updated the pull request, it publishes the documents it already makes — the evidence sheet, the
 * reviews and the documents attached to the task — on that pull request, with one `gh api` call
 * each and no model call.
 *
 * ```sh
 * gh api --method PUT repos/<owner>/<name>/pulls/<number>/artifacts/<name> --include --input <file>
 * ```
 *
 * The body never reaches a command line: `type`, `body` and `commit_oid` are written to a JSON
 * file under the factory's own `deliver/<task>/` folder, which only the runtime and `gh` read, and
 * `gh` is given its path. The calls run with the runner of the delivery, so they act as the
 * identity the stage names and their output is scrubbed of its token first.
 *
 * **A failed publish never fails the delivery or the task**: the pull request is the delivery, and
 * the preview may be off for the repository or the account (350). Every publish and every
 * document left out is recorded instead.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { slugify } from "../exec/home.js";
import { heldIn, logTextOf, publicEvents } from "../exec/log-evidence.js";
import { parseCheckoutKey } from "../registry/remote.js";
import { planArtifacts, type PlannedArtifact } from "./artifact-plan.js";
import type {
  ArtifactCause,
  DeliverArtifactPublishedPayload,
  DeliverArtifactSkippedPayload,
} from "./artifact-types.js";
import { tail } from "./programs.js";
import type { ArtifactsSpec } from "./settings.js";
import type { DeliveryTarget, RunTool } from "./target.js";
import type { LogEvent } from "./test-plan.js";

/**
 * Largest body the runtime sends. GitHub accepted 4 MiB and refused 16 MiB when it was tried by
 * hand, so this keeps a margin under what was accepted (348).
 */
export const MAX_ARTIFACT_BYTES = 3 * 1024 * 1024;

/** What the artifact step of one delivery produced: one event per document, either way. */
export interface ArtifactsOutcome {
  published: DeliverArtifactPublishedPayload[];
  skipped: DeliverArtifactSkippedPayload[];
}

/** What one delivery needs to publish its documents. */
export interface ArtifactsAsk {
  /** The kinds the stage turned on (`x-ofs.deliver.artifacts`); absent: nothing is published. */
  spec?: ArtifactsSpec | undefined;
  taskId: string;
  /** The task's log and the events of the step that is not stored yet. */
  events: readonly LogEvent[];
  /** The factory's own folder: the blobs of the documents and the evidence. */
  factoryDir: string;
  /** Where the request of one publish is written (`deliver/<task>/` of that folder). */
  dir: string;
  at: { visit: number; attempt: number };
  /** The delivered commit; every artifact is tied to it (`commit_oid`). */
  commit: string;
  /** The pull request the delivery opened or updated. */
  number: number;
  gh: string;
  target: DeliveryTarget;
  run: RunTool;
  /** The identity the `gh` commands act as, when it is not `default` (docs/events.md). */
  identity: { identity?: string };
}

/** The empty outcome: a stage that publishes nothing makes no call at all. */
const nothing = (): ArtifactsOutcome => ({ published: [], skipped: [] });

/** `owner/name` of the repository the task's log names, for the route of the call. */
function repositoryPath(target: DeliveryTarget): string | undefined {
  const key = parseCheckoutKey(target.repository);
  return key === undefined ? undefined : `${key.owner}/${key.name}`;
}

/** The status GitHub answered with, from the header block `--include` prints. */
function resultOf(
  output: string,
): DeliverArtifactPublishedPayload["result"] | undefined {
  const codes = [...output.matchAll(/^HTTP\/[\d.]+\s+(\d{3})/gim)].map(
    (m) => m[1],
  );
  const last = codes.at(-1);
  if (last === undefined) return undefined;
  if (last === "201") return "created";
  return last.startsWith("2") ? "replaced" : undefined;
}

/** What both events of one document say about it. */
function factsOf(
  ask: ArtifactsAsk,
  planned: PlannedArtifact,
): Omit<DeliverArtifactSkippedPayload, "cause" | "reason"> {
  return {
    ...ask.at,
    name: planned.name,
    kind: planned.kind,
    type: planned.type,
    bytes: planned.bytes,
    commit: ask.commit,
    ...ask.identity,
  };
}

/** One document that was not published, with the reason a person reads. */
function skip(
  ask: ArtifactsAsk,
  planned: PlannedArtifact,
  cause: ArtifactCause,
  reason: string,
): DeliverArtifactSkippedPayload {
  return { ...factsOf(ask, planned), cause, reason };
}

/** The request of one publish, written where only the runtime and `gh` read it. */
function writeRequest(
  ask: ArtifactsAsk,
  planned: PlannedArtifact,
  index: number,
  body: string,
): string {
  // One file per document and per attempt of the stage, as the description's own file is: a
  // delivery that runs again keeps what the one before it sent.
  const file = join(
    ask.dir,
    `artifact-${ask.at.visit}-${ask.at.attempt}-${index}-${slugify(planned.name)}.json`,
  );
  writeFileSync(
    file,
    JSON.stringify({
      type: planned.type,
      body,
      // Always sent: without it the artifact is tied to no commit (docs/delivery.md).
      commit_oid: ask.commit,
    }),
  );
  return file;
}

/** The arguments of the one `gh` call that publishes a document. */
function publishArgs(
  ask: ArtifactsAsk,
  repository: string,
  name: string,
  file: string,
): string[] {
  return [
    "api",
    "--method",
    "PUT",
    `repos/${repository}/pulls/${ask.number}/artifacts/${name}`,
    // The host of the remote, when its URL is a forge URL: `gh api` takes no `--repo`.
    ...(ask.target.host === undefined ? [] : ["--hostname", ask.target.host]),
    // The status line says whether GitHub created the artifact or replaced the one of that name.
    "--include",
    "--input",
    file,
  ];
}

/** Publishes one document, or says why it was left out. Never throws. */
async function publishOne(
  ask: ArtifactsAsk,
  repository: string,
  planned: PlannedArtifact,
  index: number,
): Promise<DeliverArtifactPublishedPayload | DeliverArtifactSkippedPayload> {
  const { body } = planned;
  if (body === undefined) {
    return skip(
      ask,
      planned,
      "content-missing",
      `the text of ${planned.name} is not in this factory's blobs any more, so there was nothing to publish`,
    );
  }
  const log = logTextOf(ask.events);
  if (log !== undefined && heldIn(log, body) !== undefined) {
    return skip(
      ask,
      planned,
      "log-text",
      `${planned.name} holds text of another task's log, which stays on this machine, so it was not sent; it can be read with ofs show and in the control room`,
    );
  }
  if (planned.bytes > MAX_ARTIFACT_BYTES) {
    return skip(
      ask,
      planned,
      "too-large",
      `${planned.name} is ${planned.bytes} bytes and a pull request artifact the runtime publishes is at most ${MAX_ARTIFACT_BYTES} bytes, so it was not sent`,
    );
  }
  const file = writeRequest(ask, planned, index, body);
  const result = await ask.run(
    ask.gh,
    publishArgs(ask, repository, planned.name, file),
    ask.target.dir,
  );
  const output = `${result.stdout}\n${result.stderr}`;
  const answered = result.code === 0 ? resultOf(output) : undefined;
  if (result.code !== 0 || answered === undefined) {
    return skip(
      ask,
      planned,
      "publish-failed",
      `gh api could not publish ${planned.name} on pull request #${ask.number}: ${tail(output)}. The pull request itself is the delivery and is open; a preview that is off for the repository or the account, a missing permission and a server that does not know the route all look like this`,
    );
  }
  return { ...factsOf(ask, planned), result: answered };
}

/**
 * Publishes the documents of the task on its pull request, one `gh api` call each, and returns one
 * event payload per document. A stage that turned nothing on makes no call and produces no event.
 */
export async function publishArtifacts(
  ask: ArtifactsAsk,
): Promise<ArtifactsOutcome> {
  const { spec } = ask;
  if (spec === undefined) return nothing();
  const plan = planArtifacts({
    spec,
    taskId: ask.taskId,
    // Without the lines of other tasks' logs in the request a loop wrote (docs/improve.md).
    events: publicEvents(ask.events),
    factoryDir: ask.factoryDir,
  });
  if (plan.length === 0) return nothing();
  const repository = repositoryPath(ask.target);
  const out = nothing();
  for (const [index, planned] of plan.entries()) {
    const done =
      repository === undefined
        ? skip(
            ask,
            planned,
            "publish-failed",
            `${planned.name} was not published: the task's log names its repository as ${ask.target.repository}, and the runtime builds the route of the call from an owner and a name`,
          )
        : await publishOne(ask, repository, planned, index);
    if ("result" in done) out.published.push(done);
    else out.skipped.push(done);
  }
  return out;
}
