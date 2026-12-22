/**
 * The task's base in the environment of a command stage (`OFS_TASK_BASE`,
 * docs/execution.md): the commit the repository the command runs in was prepared at, as the
 * task's log holds it, and absent when the log holds none. The names the stage itself asks for
 * cannot replace it.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { taskWorkspacePath } from "../../src/exec/home.js";
import { TASK_BASE_ENV } from "../../src/exec/task-base.js";
import type { WorkspaceProvider } from "../../src/exec/workspace.js";
import { commandOutputs, runCommandStage } from "./command-run.js";
import { useTempHome } from "./helpers.js";

const ctx = useTempHome();

/** A commit id the stage's own `env` tries to pass off as the task's base. */
const FORGED = "9f1c0b6d3a5e47c18f2b90d4e6a7c3b812f5d904";

/** The same name in the case a machine or a stage might spell it in instead. */
const LOWER = TASK_BASE_ENV.toLowerCase();

/**
 * The command: it writes what `OFS_TASK_BASE` holds, and what the same name in lower case holds,
 * to its outputs file. The second is how a test says the runtime left no other spelling behind:
 * Windows would resolve `%OFS_TASK_BASE%` to it.
 */
const PRINTS_BASE = {
  shell: "sh",
  command: `printf '{"base": "%s", "lower": "%s"}' "${"$" + TASK_BASE_ENV}" "${"$" + LOWER}" > "$OFS_OUTPUTS_FILE"`,
};

/** Runs git in `cwd` as a test identity and returns its trimmed output. */
function gitIn(cwd: string, ...args: string[]): string {
  return execFileSync(
    "git",
    [
      "-c",
      "user.name=ofs-test",
      "-c",
      "user.email=ofs-test@example.invalid",
      "-c",
      "commit.gpgsign=false",
      ...args,
    ],
    { cwd, encoding: "utf8" },
  ).trim();
}

describe("the task's base in a command stage", () => {
  // The default workspace of this factory is a plain folder, so the task's log holds no base.
  it("is absent without one in the log, and the stage's env cannot invent one", async () => {
    const result = await runCommandStage(ctx.home, {
      ...PRINTS_BASE,
      // `ofs validate` refuses the first name (`x-ofs/run-reserved-env-name`); the second it
      // accepts, and the runtime takes it away all the same.
      env: { [TASK_BASE_ENV]: FORGED, [LOWER]: FORGED },
    });
    expect(result.failureReason).toBeUndefined();
    expect(commandOutputs(result.events)).toEqual({ base: "", lower: "" });
    result.store.close();
  });

  // A workspace that is a git work tree: the command is given the commit the task's log says it
  // was prepared at, in the folder its `cwd` names under the workspace.
  it("is the base of the repository the command runs in", async () => {
    let base = "";
    const workspaces: WorkspaceProvider = {
      async prepare(request) {
        const cwd = taskWorkspacePath(request.paths, request.taskId);
        mkdirSync(join(cwd, "inner"), { recursive: true });
        if (!base) {
          gitIn(cwd, "init", "-q");
          gitIn(cwd, "commit", "-q", "--allow-empty", "-m", "base");
          base = gitIn(cwd, "rev-parse", "HEAD");
        }
        return { cwd, git: true, baseCommit: base, branch: "ofs/t" };
      },
    };
    const result = await runCommandStage(
      ctx.home,
      {
        ...PRINTS_BASE,
        cwd: "inner",
        env: { [TASK_BASE_ENV]: FORGED, [LOWER]: FORGED },
      },
      {},
      workspaces,
    );
    expect(result.failureReason).toBeUndefined();
    expect(commandOutputs(result.events)).toEqual({ base, lower: "" });
    result.store.close();
  });
});
