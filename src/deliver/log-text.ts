/**
 * One line per delivery event for the text log (`ofs log`), kept out of `src/exec/log.ts` so
 * that file stays small. Nothing here prints a URL of a remote: a pull request's own URL is
 * public, a remote's may carry a credential.
 */
import type { OfsEvent } from "../exec/events.js";

/** The remote as a line names it: `owner/name` and, when it is known, its host. */
function where(payload: { repository: string; host?: string }): string {
  return payload.host === undefined
    ? payload.repository
    : `${payload.repository} on ${payload.host}`;
}

/** The push and the pull request of a delivery. */
export function describeDeliverEvent(e: OfsEvent): string | undefined {
  switch (e.type) {
    case "deliver.started":
      return `delivery started: branch ${e.payload.branch} of ${where(e.payload)} onto ${e.payload.base}${e.payload.again ? " (again: the last delivery has no end in the log)" : ""}`;
    case "deliver.pushed":
      return `pushed ${e.payload.branch} (${e.payload.commit.slice(0, 12)}) to ${where(e.payload)}`;
    case "deliver.pull_request":
      return `pull request #${e.payload.number} ${e.payload.action}${e.payload.draft ? " as a draft" : ""}: ${e.payload.head} into ${e.payload.base} (${e.payload.url})`;
    case "deliver.failed":
      return `delivery failed (${e.payload.cause}): ${e.payload.reason}`;
    default:
      return undefined;
  }
}
