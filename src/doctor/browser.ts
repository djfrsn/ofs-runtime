/**
 * Whether the browser tests of a factory's repositories can start their browser here.
 *
 * Which browser that is, only the repository knows, so nothing is guessed from its packages: one
 * with browser tests says so with the script `check:browser` in its `package.json`, which starts
 * the browser its tests would use once and closes it. The script prints one line: the browser, or,
 * with a non-zero exit, why there is none and `; run: <the command that mends it>`. It gets the
 * environment of a check, so a variable `commands.env.pass` does not list is missing here too.
 *
 * It runs with the packages of the checkout, and a task installs its own by the lock file. So the
 * two are compared first, by reading files alone, and a script that would prove nothing about the
 * tasks is not run (D-browser-packages-1).
 */
import { existsSync, readFileSync } from "node:fs";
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

const LOCK = "package-lock.json";

/** Lock files that are not read. One of them beside npm's leaves open which of the two is used. */
const OTHER_LOCKS = [
  "npm-shrinkwrap.json",
  "pnpm-lock.yaml",
  "yarn.lock",
  "bun.lock",
  "bun.lockb",
];

/** The packages whose version decides which browser build is started. */
const DRIVERS = [
  "playwright",
  "playwright-core",
  "@playwright/test",
  "puppeteer",
  "puppeteer-core",
];

const lockFile = z.object({
  packages: z.record(
    z.string(),
    z.object({
      version: z.string().optional(),
      optional: z.boolean().optional(),
    }),
  ),
});

const installedPackage = z.object({ version: z.string() });

/** What the file holds, or undefined when it is not there or holds something else. */
function readAs<T>(schema: z.ZodType<T>, file: string): T | undefined {
  try {
    return schema.safeParse(JSON.parse(readFileSync(file, "utf8"))).data;
  } catch {
    return undefined;
  }
}

/** How the packages installed in a checkout stand to its lock file. */
type Packages =
  | { state: "match" }
  | { state: "not-checked"; lock: string }
  | { state: "missing"; driver?: string }
  | { state: "differ"; name: string; installed: string; locked: string };

function comparePackages(checkout: string): Packages {
  const other = OTHER_LOCKS.find((name) => existsSync(join(checkout, name)));
  if (other !== undefined) return { state: "not-checked", lock: other };
  // Without a lock file there is no version a task is bound to.
  if (!existsSync(join(checkout, LOCK))) return { state: "match" };
  const lock = readAs(lockFile, join(checkout, LOCK));
  if (lock === undefined) return { state: "not-checked", lock: LOCK };
  const modules = join(checkout, "node_modules");
  for (const name of DRIVERS) {
    const entry = lock.packages[`node_modules/${name}`];
    if (entry?.version === undefined) continue;
    const locked = entry.version;
    const file = join(modules, name, "package.json");
    const installed = readAs(installedPackage, file)?.version;
    if (installed === undefined) {
      // npm may leave an optional package out, and the install is whole all the same.
      if (entry.optional === true) continue;
      return { state: "missing", driver: `${name} ${locked}` };
    }
    if (installed !== locked)
      return { state: "differ", name, installed, locked };
  }
  const needed = Object.entries(lock.packages).some(
    ([path, { optional }]) =>
      path.startsWith("node_modules/") && optional !== true,
  );
  return needed && !existsSync(modules)
    ? { state: "missing" }
    : { state: "match" };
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
    const packages = comparePackages(checkout);
    if (packages.state === "missing") {
      const driver =
        packages.driver === undefined ? "" : ` (${packages.driver} is missing)`;
      const missing = (where: string) =>
        `the packages of ${LOCK} are not installed${where}${driver}, so npm run ${SCRIPT} was not run; run: npm ci`;
      add("fail", label, missing(` in ${checkout}`), missing(""));
      continue;
    }
    if (packages.state === "differ") {
      const { name, installed, locked } = packages;
      const differ = (where: string) =>
        `${name} ${installed} is installed${where}, and ${LOCK} has ${locked}: tasks use ${locked}, the lock file's, so npm run ${SCRIPT} was not run with the other; run: npm ci`;
      add("warn", label, differ(` in ${checkout}`), differ(""));
      continue;
    }
    const note =
      packages.state === "not-checked"
        ? `; whether the installed packages match ${packages.lock}: not checked`
        : "";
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
      add("ok", label, `${browser}, started once to prove it${note}`);
      continue;
    }
    const why = run.timedOut
      ? `no answer within ${LIMIT} seconds`
      : tail(run.output) || `exit code ${run.exitCode ?? "none"}`;
    const said = (where: string) =>
      `no browser could be started for the browser tests (npm run ${SCRIPT}${where}${note}): ${why}`;
    add("fail", label, said(` in ${checkout}`), said(""));
  }
}
