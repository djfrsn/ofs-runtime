/** One line per gate decision and step for the text log (`ofs log`), kept out of `log.ts` so that file stays small. */
import type { EventOf, OfsEvent } from "./events.js";
import { quote } from "./finally-log.js";

/** What decided that the gate opens or stays closed. */
function evaluatedHow(
  payload: EventOf<"gate.evaluated">["payload"],
  worker: string,
): string {
  switch (payload.how) {
    case "openIf":
      return `openIf exit ${payload.exitCode ?? "none"}`;
    case "model":
      return `decided by ${worker}`;
    case "autonomy":
      return "with an autonomy policy";
    case "unconditional":
      return "unconditional";
  }
}

/** Gate decisions and steps. */
export function describeGateEvent(
  e: OfsEvent,
  labels: { worker: string },
): string | undefined {
  switch (e.type) {
    case "gate.evaluated":
      return `gate ${e.payload.gate} ${e.payload.open ? "opens" : "stays closed"} (${evaluatedHow(e.payload, labels.worker)})`;
    case "gate.rejected":
      return `gate decision rejected (attempt ${e.payload.attempt}): ${e.payload.reason}`;
    case "gate.opened":
      return `gate ${e.payload.gate} opened (${e.payload.mode})${e.payload.question ? `: ${quote(e.payload.question)}` : ""}${e.payload.answers ? ` [answers: ${e.payload.answers.join(", ")}]` : ""}`;
    case "gate.resumed":
      return `gate ${e.payload.gate} resumed`;
    case "step.committed":
      return `step ${e.payload.step} committed (${e.payload.status})`;
    default:
      return undefined;
  }
}
