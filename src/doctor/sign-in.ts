/**
 * What an agent says of its own sign-in, for `ofs doctor`: asked with the agent's own command, so
 * the runtime opens no file that holds a credential, and with no prompt, so nothing is paid for.
 * Only an agent whose documentation gives such a command is asked (`AgentWays.signIn`); of any
 * other, and of an answer that cannot be read, the sign-in's end is not known (D-first-trouble-2).
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { runProgram } from "../deliver/programs.js";
import type { AdapterConfig } from "../harness/adapters.js";
import { buildAgentEnv, stripFor } from "../harness/env.js";

/** Long enough for an agent that renews its sign-in first: one cut there could lose it. */
const ASK_TIMEOUT_MS = 60_000;

/** The sign-in that has an end. A token or a key of the environment is used in its place. */
const STORED = "claude.ai";

/** `claude auth status --json`. Its other fields say who the person is, and are not read. */
const Answer = z.object({
  loggedIn: z.boolean().optional(),
  authMethod: z.string().optional(),
  loginExpiresAt: z.string().nullish(),
});

export type SignInFact =
  /** The agent cannot be asked, or did not say. */
  | { state: "unknown" }
  /** The agent says that nobody is signed in. */
  | { state: "none" }
  /** The latest time the agent gives for the end of its sign-in, and whether it is over. */
  | { state: "expired" | "lasts"; until: string };

function factOf(stdout: string, now: number): SignInFact {
  let json: unknown;
  try {
    json = JSON.parse(stdout);
  } catch {
    return { state: "unknown" };
  }
  const answer = Answer.safeParse(json);
  if (!answer.success) return { state: "unknown" };
  const { loggedIn, authMethod, loginExpiresAt } = answer.data;
  if (loggedIn === false) return { state: "none" };
  const end = Date.parse(loginExpiresAt ?? "");
  if (authMethod !== STORED || Number.isNaN(end)) return { state: "unknown" };
  return {
    state: end <= now ? "expired" : "lasts",
    until: new Date(end).toISOString(),
  };
}

/** An empty folder that cannot be removed is no reason for doctor to end. */
function removeFolder(dir: string): void {
  try {
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  } catch {
    // It stays in the temp folder of the machine.
  }
}

/** Asks the agent of `adapter`, in the environment a run gives it. */
export async function askSignIn(
  adapter: AdapterConfig,
  env: NodeJS.ProcessEnv,
): Promise<SignInFact> {
  const ask = adapter.ways?.signIn?.ask;
  if (ask === undefined) return { state: "unknown" };
  // A folder of its own: in the shared one, settings another user left there could be read.
  let cwd: string | undefined;
  try {
    cwd = mkdtempSync(join(tmpdir(), "ofs-sign-in-"));
    // The exit code is not looked at: it is 1 for an answer that says nobody is signed in.
    const { stdout } = await runProgram(
      adapter.command,
      [...adapter.args, ...ask],
      {
        cwd,
        env: buildAgentEnv(env, {
          strip: stripFor(adapter, env),
          extra: adapter.env,
        }),
        timeoutMs: ASK_TIMEOUT_MS,
        // Closed at once: a program that does not know the words would wait for a client on it.
        input: "",
      },
    );
    return factOf(stdout, Date.now());
  } catch {
    // No folder could be made, on a disk that is full for one: doctor goes on with its other lines.
    return { state: "unknown" };
  } finally {
    if (cwd !== undefined) removeFolder(cwd);
  }
}
