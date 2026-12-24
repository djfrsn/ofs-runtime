/**
 * One line per delivery event for the text log (`ofs log`), kept out of `src/exec/log.ts` so
 * that file stays small. Nothing here prints a URL of a remote: a pull request's own URL is
 * public, a remote's may carry a credential.
 */
import type { OfsEvent } from "../exec/events.js";
import { describeSync } from "./sync-log.js";

/** The remote as a line names it: `owner/name` and, when it is known, its host. */
function where(payload: { repository: string; host?: string }): string {
  return payload.host === undefined
    ? payload.repository
    : `${payload.repository} on ${payload.host}`;
}

/** The identity `gh` acted as, when it was not the machine's own sign-in. The name only. */
function as(payload: { identity?: string }): string {
  return payload.identity === undefined ? "" : ` as ${payload.identity}`;
}

const drafted = (payload: { draft: boolean }): string =>
  payload.draft ? " as a draft" : "";

/** The push, the pull request and the stack of a delivery. */
export function describeDeliverEvent(e: OfsEvent): string | undefined {
  switch (e.type) {
    case "deliver.started":
      return `delivery started${as(e.payload)}: branch ${e.payload.branch} of ${where(e.payload)} onto ${e.payload.base}${e.payload.again ? " (again: the last delivery has no end in the log)" : ""}`;
    case "deliver.pushed":
      return `pushed ${e.payload.branch} (${e.payload.commit.slice(0, 12)}) to ${where(e.payload)}`;
    case "deliver.pull_request":
      return `pull request #${e.payload.number} ${e.payload.action}${drafted(e.payload)}${as(e.payload)}: ${e.payload.head} into ${e.payload.base} (${e.payload.url})`;
    case "deliver.failed":
      return `delivery failed (${e.payload.cause}): ${e.payload.reason}`;
    case "deliver.nothing":
      return `nothing to deliver: ${e.payload.base} (${e.payload.commit.slice(0, 12)}) holds every commit of ${e.payload.branch}`;
    case "deliver.stack_linked":
      return `stack ${e.payload.result} with ${e.payload.urls.length} pull requests, bottom to top: ${e.payload.urls.join(" ")}${e.payload.stack === undefined ? "" : ` (stack ${e.payload.stack})`}`;
    case "deliver.stack_skipped":
      return `no stack (on top of task ${e.payload.onto}): ${e.payload.reason}`;
    case "deliver.stack_failed":
      return `stack failed (${e.payload.cause}): ${e.payload.reason}`;
    case "deliver.artifact_published":
      return `artifact ${e.payload.name} ${e.payload.result === "unknown" ? "published" : e.payload.result} (${e.payload.type}, ${e.payload.bytes} bytes, commit ${e.payload.commit.slice(0, 12)})${as(e.payload)}`;
    case "deliver.synced":
      return describeSync(e.payload);
    case "deliver.artifact_skipped":
      return `artifact ${e.payload.name} not published (${e.payload.cause}): ${e.payload.reason}`;
    default:
      return undefined;
  }
}
