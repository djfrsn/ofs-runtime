/**
 * Runs before every test file. The suite must give the same result in a person's shell and in the
 * shell of an agent this runtime drives, which carries `OFS_AGENT_SESSION` and, when a coding
 * agent runs the command, that agent's own markers (`CLAUDECODE`, `AI_AGENT`, ...). The human-only
 * commands refuse to run when they see one (`src/runtime/human.ts`), and `assertHuman` reads this
 * process's own environment for `OFS_AGENT_SESSION`, so every test that acts as a person would
 * fail in an agent's shell and pass in a person's.
 *
 * The markers are removed here, once per test file, the way `no-default-home.ts` replaces the home
 * directory: a test process is a person's shell, whatever shell started it. The guard in the
 * runtime is untouched. A test that checks a refusal sets the marker it needs itself
 * (`test/runtime/human.test.ts`); a test that builds an agent's environment passes it in
 * (`test/harness/driver.test.ts`). `test/hermetic-env.test.ts` keeps this list in step with the
 * runtime's own and fails if a test file reads a marker from the environment around it.
 */

/**
 * The variables of the surrounding shell that change what the tests see. A name ending in `*`
 * matches every variable with that prefix, as in `CODING_AGENT_MARKERS`.
 *
 * Written out rather than imported so that this file, loaded before every test file, pulls in no
 * runtime module. `test/hermetic-env.test.ts` checks it against the runtime's own lists:
 * `AGENT_SESSION_MARKER` and `NESTED_SESSION_MARKERS` (`src/harness/env.ts`),
 * `CODING_AGENT_MARKERS` (`src/runtime/human.ts`) and `HUMAN_NON_INTERACTIVE` (`src/cli/human-terminal.ts`).
 */
export const AMBIENT_AGENT_MARKERS: readonly string[] = [
  "OFS_AGENT_SESSION",
  "OFS_HUMAN_NON_INTERACTIVE",
  "CLAUDECODE",
  "CLAUDE_CODE_ENTRYPOINT",
  "AI_AGENT",
  "CODEX_SANDBOX",
  "CODEX_THREAD_ID",
  "OPENCODE",
  "CURSOR_AGENT",
  "GEMINI_CLI",
  "AIDER_*",
  "CLAUDE_AGENT_SDK_VERSION",
  "CLAUDE_CODE_SESSION_ID",
  "CLAUDE_CODE_HOST_SESSION_ID",
  "CLAUDE_CODE_CHILD_SESSION",
  "CLAUDE_CODE_SESSION_ATTENDED",
  "CLAUDE_CODE_MESSAGING_SOCKET",
  "CLAUDE_CODE_MESSAGING_TOKEN",
  "CLAUDE_PID",
];

/** Whether `name` is one of the markers above (a `*` entry matches by prefix). */
export function isAgentMarker(name: string): boolean {
  return AMBIENT_AGENT_MARKERS.some((marker) =>
    marker.endsWith("*")
      ? name.startsWith(marker.slice(0, -1))
      : name === marker,
  );
}

/** Removes every marker from `env`. Returns the names removed. */
export function clearAgentMarkers(env: NodeJS.ProcessEnv): string[] {
  const removed = Object.keys(env).filter((name) => isAgentMarker(name));
  for (const name of removed) delete env[name];
  return removed;
}

clearAgentMarkers(process.env);
