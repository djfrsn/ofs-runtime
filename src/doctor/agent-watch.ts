/** The line `agent watch` of `ofs doctor` on Windows (docs/harness.md, D-agent-children-3). */
import { tryWatch } from "../harness/agent-watch-windows.js";
import type { DoctorCheck } from "./types.js";

/**
 * Tries the watch on this machine. A warning and no failure where there is none: the agents run
 * all the same.
 */
export async function checkAgentWatch(
  env: NodeJS.ProcessEnv,
): Promise<DoctorCheck> {
  const reason = await tryWatch(env);
  if (reason === undefined)
    return {
      status: "ok",
      check: "agent watch",
      detail: "held: what an agent starts ends with its runner",
    };
  return {
    status: "warn",
    check: "agent watch",
    // A compiler answers in several lines, and this is one.
    detail: `nothing watches the agents on this machine, so what they started goes on running when a runner is killed: ${reason.replace(/\s+/g, " ")}`,
  };
}
