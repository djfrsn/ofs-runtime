/**
 * The startup check: how many modules each command loads (docs/quality.md).
 *
 * A wall-clock limit would fail on a loaded CI machine and pass on an idle one, so what is pinned
 * here is a **count of modules**, which is the same on both: `scripts/count-modules.mjs` registers
 * a loader hook and counts every module the process loads that is not one of Node's built-ins.
 * `scripts/startup-time.mjs` (`npm run startup`) reports times and fails nothing (374).
 *
 * Two builds of the same source are measured, because they answer two different questions:
 *
 * - the **built modules** as `tsc` writes them: registering a command must
 *   import nothing of its implementation, so `--version` and `--help` load the entry, the program
 *   and the 30 command files and no more. This is the count that catches the regression: a
 *   command file that imports its own implementation again pulls the whole runtime back in, and
 *   the last case here shows exactly that failing.
 * - the **bundle** a person runs (`dist/cli/main.js`, what `bin` points at): one file, so
 *   `--version` and `--help` load one module. A static import added at registration would be
 *   bundled into that one file and the count would not move, which is why both are checked.
 */
import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import { readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { useBuiltCli } from "../helpers/built-cli.js";
import {
  makeRepo,
  personEnv,
  useTemp,
  writeFactory,
} from "../runtime/helpers.js";

const REPO = fileURLToPath(new URL("../..", import.meta.url));
/** `--import` takes a module specifier, so the hook is named as a file URL (Windows: `C:\…`). */
const COUNTER = pathToFileURL(join(REPO, "scripts", "count-modules.mjs")).href;
const { entry: bundle, modules: unbundled } = useBuiltCli("bundle", 180_000);

/**
 * The ceilings. They are not a measurement of this machine: they are the number of modules the
 * code loads, with a little room. A count over one of them means a command's implementation is
 * being loaded before it runs; find out which with
 * `COUNT_MODULES_LIST=1 node --import ./scripts/count-modules.mjs dist/cli/main.js --version`.
 */
const CEILING = {
  /**
   * `ofs --version` and `ofs --help` on the built modules: one module per file in
   * `src/cli/commands/` (each is a command's name, arguments, options and help text, and no more)
   * and this much besides — the entry, the program, commander, and the few leaf modules a
   * declaration reads. A command added by another change raises both sides by one.
   */
  besidesCommands: 20,
  /** `ofs tasks` on the built modules: the machine config, the state stores, the read path. */
  tasks: 333,
  /** `ofs tasks` on the bundle: the same, without the command files. */
  bundleTasks: 292,
  /** `ofs --version` and `ofs --help` on the bundle: the one file `bin` points at. */
  bundle: 2,
} as const;

/** How many files declare a command (`index.ts` included: it lists them). */
function commandFiles(): number {
  return readdirSync(join(REPO, "src", "cli", "commands")).filter((f) =>
    f.endsWith(".ts"),
  ).length;
}

const temp = useTemp();

interface Run {
  status: number | null;
  stdout: string;
  stderr: string;
  /** Modules loaded that are not Node's built-ins. */
  modules: number;
}

/**
 * Runs `node <args>` once, and once more when the system killed it by a signal: a loaded machine
 * kills a process while it starts, which measures nothing and says nothing about the code (the
 * counts below are the same on every machine). A second kill is reported as what it is.
 */
function spawnNode(
  args: string[],
  options: { cwd: string; env: NodeJS.ProcessEnv },
): SpawnSyncReturns<string> {
  const once = () =>
    spawnSync(process.execPath, args, { ...options, encoding: "utf8" });
  const first = once();
  return first.signal === null ? first : once();
}

/** Runs an entry of the test build under the counting hook, in `home`. */
function run(entry: string, args: string[], home: string, cwd = REPO): Run {
  const r = spawnNode(["--import", COUNTER, entry, ...args], {
    cwd,
    env: personEnv({ OFS_HOME: home, OFS_HUMAN_NON_INTERACTIVE: "1" }),
  });
  const found = /count-modules: (\d+)/.exec(r.stderr);
  expect(
    found,
    `no module count${r.signal === null ? "" : ` (killed by ${r.signal})`} in: ${r.stderr}`,
  ).not.toBeNull();
  return {
    status: r.status,
    stdout: r.stdout,
    stderr: r.stderr,
    modules: Number(found?.[1]),
  };
}

/** A scratch home with a factory, and the checkout a command is run from. */
interface TaskHome {
  home: string;
  repo: string;
}

/** A home with one registered factory, its checkout and two queued tasks. */
function homeWithTasks(): TaskHome {
  const home = temp("home");
  const factory = writeFactory(temp("factory"), {
    name: "startup-factory",
    repositories: [{ owner: "acme-test", name: "startup" }],
  });
  const repo = makeRepo(
    join(temp("repo"), "startup"),
    "git@github.com:acme-test/startup.git",
  );
  const env = personEnv({ OFS_HOME: home });
  const ofs = (args: string[], cwd = REPO) =>
    spawnNode([bundle(), ...args], { cwd, env });
  expect(ofs(["register", factory]).status).toBe(0);
  expect(ofs(["checkout", "acme-test/startup", repo]).status).toBe(0);
  for (const n of [1, 2])
    expect(ofs(["run", `startup task ${n}`, "--detach"], repo).status).toBe(0);
  return { home, repo };
}

describe("startup: the modules a command loads", () => {
  it("registering every command imports no implementation", () => {
    const home = temp("home");
    const ceiling = commandFiles() + CEILING.besidesCommands;
    for (const args of [["--version"], ["--help"], ["tasks", "--help"]]) {
      const r = run(unbundled(), args, home);
      expect([args.join(" "), r.status]).toEqual([args.join(" "), 0]);
      expect(
        r.modules,
        `ofs ${args.join(" ")} loaded ${r.modules} modules, over ${ceiling}`,
      ).toBeLessThanOrEqual(ceiling);
    }
  });

  it("the check fails when a command's implementation is imported at registration", () => {
    const home = temp("home");
    // What a command file that imported its own work at registration would cost: the ceiling
    // above is not met, and the count says by how much.
    const entry = join(temp("eager"), "eager-main.mjs");
    const base = pathToFileURL(unbundled());
    const action = new URL("./actions/tasks.js", base);
    writeFileSync(
      entry,
      `import ${JSON.stringify(action.href)};
import ${JSON.stringify(base.href)};
`,
    );
    const eager = run(entry, ["--version"], home);
    expect(eager.status).toBe(0);
    expect(eager.modules).toBeGreaterThan(
      commandFiles() + CEILING.besidesCommands,
    );
  });

  it("a read command loads the read path and not the rest", () => {
    const { home, repo } = homeWithTasks();
    const tasks = run(unbundled(), ["tasks"], home, repo);
    expect(tasks.status).toBe(0);
    expect(tasks.stdout).toContain("startup task 1");
    expect(
      tasks.modules,
      `ofs tasks loaded ${tasks.modules} modules, over ${CEILING.tasks}`,
    ).toBeLessThanOrEqual(CEILING.tasks);
    const bundled = run(bundle(), ["tasks"], home, repo);
    expect(bundled.stdout).toBe(tasks.stdout);
    expect(
      bundled.modules,
      `the bundled ofs tasks loaded ${bundled.modules} modules, over ${CEILING.bundleTasks}`,
    ).toBeLessThanOrEqual(CEILING.bundleTasks);
  });

  it("the bundle is one file and prints the same version and help", () => {
    const home = temp("home");
    for (const args of [["--version"], ["--help"]]) {
      const bundled = run(bundle(), args, home);
      const built = run(unbundled(), args, home);
      expect(bundled.status).toBe(0);
      expect(bundled.stdout).toBe(built.stdout);
      expect(
        bundled.modules,
        `the bundled ${args.join(" ")} loaded ${bundled.modules} modules`,
      ).toBeLessThanOrEqual(CEILING.bundle);
    }
  });
});
