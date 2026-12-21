/**
 * When a session the driver loaded is given up for a fresh one (`AcpAgentDriver.openSession`).
 */
import type { AcpAgentProcess } from "./acp-client.js";
import { HarnessError } from "./errors.js";

/**
 * Whether a failure of `session/load`, or of configuring the session it loaded, is one a **new**
 * session on this process may answer:
 *
 * - `protocol`: the agent answered with an error, so the recorded session is not there any more;
 * - `config`: the loaded session does not offer a setting the turn asks for. ACP lets a load
 *   report fewer config options than `session/new` did, so a model or a reasoning level the agent
 *   cannot select here may still be selectable on a fresh session, and a task that asked for a
 *   level (`ofs run --effort`) must not fail on being resumed when it can be continued in a new
 *   conversation (decision D-run-5).
 *
 * Anything else — the agent exited, a timeout, nobody signed in — is reported as it is: another
 * session would not answer it. So is any failure at all once the process has exited, because
 * asking a dead process for a session replaces the real cause with a closed connection (D-run-6).
 */
export function freshAnswers(
  error: unknown,
  proc: Pick<AcpAgentProcess, "exited">,
): boolean {
  if (proc.exited) return false;
  if (!(error instanceof HarnessError)) return true;
  return error.code === "protocol" || error.code === "config";
}
