/**
 * How a command knows that an agent runs it. Apart from `human.ts`, which refuses agents: a
 * command an agent may run too records who ran it (`actor.ts`) and must not load that module.
 */
import type { Actor } from "../exec/actor.js";
import { AGENT_SESSION_MARKER } from "../harness/env.js";

/**
 * Environment variables that mark a command as run by a coding agent. A name ending in `*`
 * matches every variable with that prefix.
 *
 * Seen in a Claude Code shell: `CLAUDECODE`, `CLAUDE_CODE_ENTRYPOINT`, `AI_AGENT`. Found in the
 * Codex binary as variables it sets for the commands it runs: `CODEX_THREAD_ID`, and
 * `CODEX_SANDBOX` inside its sandbox. Not verified: `OPENCODE`, `CURSOR_AGENT`, `GEMINI_CLI`.
 * `AIDER_*` are aider's configuration variables: a person who exports one in their own shell
 * profile is refused too, and the message names the variable to unset.
 */
export const CODING_AGENT_MARKERS: readonly string[] = [
  "CLAUDECODE",
  "CLAUDE_CODE_ENTRYPOINT",
  "AI_AGENT",
  "CODEX_SANDBOX",
  "CODEX_THREAD_ID",
  "OPENCODE",
  "CURSOR_AGENT",
  "GEMINI_CLI",
  "AIDER_*",
];

/** The first agent marker set (non-empty) in `env`: `OFS_AGENT_SESSION`, then the coding agents' markers. */
export function agentMarker(env: NodeJS.ProcessEnv): string | undefined {
  const isSet = (name: string) => {
    const value = env[name];
    return value !== undefined && value !== "";
  };
  if (isSet(AGENT_SESSION_MARKER)) return AGENT_SESSION_MARKER;
  for (const marker of CODING_AGENT_MARKERS) {
    if (marker.endsWith("*")) {
      const prefix = marker.slice(0, -1);
      const found = Object.keys(env).find(
        (name) => name.startsWith(prefix) && isSet(name),
      );
      if (found !== undefined) return found;
    } else if (isSet(marker)) {
      return marker;
    }
  }
  return undefined;
}

/**
 * The marker that says an agent runs this process: the runtime's own, in this process's
 * environment or in `env`, before a coding agent's. What `assertHuman` refuses by, and what the
 * control room's server reads once to know whether a person started it.
 */
export function sessionMarker(env: NodeJS.ProcessEnv): string | undefined {
  const own = process.env[AGENT_SESSION_MARKER];
  return own !== undefined && own !== ""
    ? AGENT_SESSION_MARKER
    : agentMarker(env);
}

/**
 * Whether the runtime started this process for a task: as the shell of an agent's turn, or as a
 * command of the task (a command stage, a check, a step after its end), which is given the task's
 * id and not the marker of a session.
 */
export const startedForTask = (env: NodeJS.ProcessEnv): boolean =>
  sessionMarker(env) === AGENT_SESSION_MARKER ||
  (env["OFS_TASK_ID"] ?? "") !== "";

/** An agent as the actor of what it does here, marked when the runtime started it for a task. */
export function agentActor(
  via: Actor["via"],
  env: NodeJS.ProcessEnv = process.env,
): Actor {
  const actor: Actor = { kind: "agent", name: "agent", via };
  if (startedForTask(env)) actor.ofTask = true;
  return actor;
}

/** The variables in which a coding agent names its session, as seen in its shell. */
const SESSION_IDS = [
  "CLAUDE_CODE_SESSION_ID",
  "CODEX_THREAD_ID",
  "OFS_TASK_ID",
];

/**
 * The session of the agent that runs this command; undefined when a person does. Agents that give
 * no name of theirs count as one session.
 */
export function agentSession(env: NodeJS.ProcessEnv): string | undefined {
  if (sessionMarker(env) === undefined) return undefined;
  const id = SESSION_IDS.map((name) => env[name]).find(Boolean);
  return id ?? "agent";
}
