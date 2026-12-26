/**
 * Whether the browser tests of a factory's repositories can start their browser here.
 *
 * Which browser that is, only the repository knows, so nothing is guessed from its packages: one
 * with browser tests says so with the script `check:browser` in its `package.json`, which starts
 * the browser its tests would use once and closes it. The script prints one line: the browser, or,
 * with a non-zero exit, why there is none and `; run: <the command that mends it>`. It gets the
 * environment of a check, so a variable `commands.env.pass` does not list is missing here too.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { tail } from "../deliver/programs.js";
import { buildCommandEnv } from "../exec/command-env.js";
import { runCommand } from "../exec/commands.js";
import type { MachineConfig } from "../registry/config.js";
import { findCheckout } from "../registry/registry.js";
import { repoLabel } from "../registry/remote.js";
import type { AddCheck } from "./checks.js";
import type { MachineHost, UsableFactory } from "./types.js";

const SCRIPT = "check:browser";

/** How long the script may take, in seconds. It is ended after that, with what it started. */
const LIMIT = 30;

const packageFile = z.object({
  scripts: z.object({ [SCRIPT]: z.string().min(1) }),
});

/** Whether the repository says that it has browser tests. */
function hasBrowserTests(checkout: string): boolean {
  try {
    const text = readFileSync(join(checkout, "package.json"), "utf8");
    return packageFile.safeParse(JSON.parse(text)).success;
  } catch {
    // No such file, or none npm could read a script from.
    return false;
  }
}

/** One line for each repository of the factory that has the script; none for any other. */
export async function checkBrowsers(
  host: MachineHost,
  config: MachineConfig,
  at: { name: string; prepared: UsableFactory; offline: boolean },
  add: AddCheck,
): Promise<void> {
  for (const repo of at.prepared.effective.repositories) {
    const checkout = repo.deferred ? undefined : findCheckout(config, repo);
    if (checkout === undefined || !hasBrowserTests(checkout)) continue;
    const label = `${at.name} browser of ${repoLabel(repo)}`;
    if (at.offline) {
      add("ok", label, `not checked (--offline): npm run ${SCRIPT}`);
      continue;
    }
    const run = await runCommand(`npm run -s ${SCRIPT}`, {
      cwd: checkout,
      timeoutMs: LIMIT * 1000,
      env: buildCommandEnv({
        parent: host.env,
        pass: config.commands.env.pass,
      }),
    });
    if (run.exitCode === 0) {
      const browser = tail(run.output, 1) || "a browser it did not name";
      add("ok", label, `${browser}, started once to prove it`);
      continue;
    }
    const why = run.timedOut
      ? `no answer within ${LIMIT} seconds`
      : tail(run.output) || `exit code ${run.exitCode ?? "none"}`;
    const said = (where: string) =>
      `no browser could be started for the browser tests (npm run ${SCRIPT}${where}): ${why}`;
    add("fail", label, said(` in ${checkout}`), said(""));
  }
}
