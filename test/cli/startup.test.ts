/**
 * The startup check: how many modules each command loads (docs/quality.md).
 *
 * A wall-clock limit would fail on a loaded CI machine and pass on an idle one, so what is pinned
 * here is a **count of modules**, which is the same on both: `scripts/count-modules.mjs` registers
 * a loader hook and counts every module the process loads that is not one of Node's built-ins.
 * `scripts/startup-time.mjs` (`npm run startup`) reports times, and no time fails it (374).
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
  taskIdFrom,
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
  factory: string;
  task: string;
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
  const first = ofs(["run", "startup task 1", "--detach"], repo);
  expect(first.status).toBe(0);
  const task = taskIdFrom(first.stdout);
  expect(ofs(["run", "startup task 2", "--detach"], repo).status).toBe(0);
  return { home, repo, factory, task };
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

  it("read commands load their own dependencies within the module ceilings", () => {
    const { home, repo, factory, task } = homeWithTasks();
    // Each pair pins the built modules and the bundle respectively.
    // The work pool (D-work-pool-13) raised the built side by two: the file that declares
    // `ofs exec` and `ofs pool`, and `registry/limits-config.ts`, where `limits.work` is read
    // (`config.ts` had no room). `doctor`, which assembles a factory, loads the executor's side
    // of the pool as well (`exec/work.ts`): three built, two bundled. `tasks` loads one more
    // file of the bundle: it can read the pool when a task runs, and the bundler cuts what that
    // shares with the rest into a file of its own.
    // What was done from outside (D-intervention-3) raised the built side by three: the files
    // that declare `ofs take` and `ofs note`, and `exec/intervened.ts`, with which every reader
    // of a task or of its log puts `task.intervened` into words; the bundle by that last one. The
    // commands that read neither load the two declarations more.
    // Tasks that go first (D-goes-first-3) raised both sides by one for the commands that open
    // `runtime.db`: `runtime/slots.ts`, who may take a run slot, for which `machine.ts` had no room.
    // The findings of a task (D-guarantee-stage-2) raised both sides by one for each command that
    // loads the task's detail or the words of its log: `exec/findings.ts`, which reads the event.
    // What the runtime notices of a push and a merge (D-noticed-1) raised `doctor`, which loads the
    // executor and the delivery, by the three files that hold it: `exec/intervention-noticed.ts`,
    // `exec/intervention-landing.ts` and `deliver/pushed.ts`.
    // Why a request was refused (D-refusal-reasons-1) raised both sides by one for each command
    // that loads the task's detail or the words of its log: `exec/refusals.ts`, which reads the
    // event. `doctor`, which loads the agent driver, loads the six files that decide and answer a
    // request: `harness/permissions-decide.ts`, `-paths`, `-text`, `-line`, `-saved`, `-answer`.
    // A command that only checks the machine config loads none of the six.
    // The rounds the target caused (D-target-round-1) raised both sides of `doctor`, which loads
    // the executor, by two: `exec/visit-entry.ts`, whether a stage may be entered once more, and
    // `exec/target-round.ts`, which entries the limit does not count.
    // The model of past turns (D-model-version-2) raised the built side by one: the file that
    // declares `ofs correct-models`. `doctor`, which loads the agent driver, loads one more on
    // both sides: `model/session-total.ts`, a turn's own share of its session's cost, which the
    // driver and the spend report read alike.
    // How long a task's agents worked (D-agent-hours-5) raised both sides by one for each command
    // that loads the task's detail: `model/agent-time.ts`, the sum the numbers read alike.
    // The line `agent watch` (D-agent-children-3) raised both sides of `doctor` by two, on Windows
    // only, where it is listed: `doctor/agent-watch.ts` and `harness/agent-watch-windows.ts`.
    const agentWatch = process.platform === "win32" ? 2 : 0;
    const commands = [
      {
        args: ["verify", task],
        output: ": consistent (2 events)",
        ceilings: [284, 234],
      },
      { args: ["list"], output: "2 queued", ceilings: [283, 233] },
      { args: ["inbox"], output: "no open gates", ceilings: [283, 233] },
      { args: ["tasks"], output: "startup task 1", ceilings: [299, 250] },
      {
        args: ["log", task],
        output: "task created",
        ceilings: [295, 245],
      },
      {
        args: ["evidence", task, "--no-open"],
        output: "no proof plan, so there is no evidence sheet",
        ceilings: [269, 219],
      },
      {
        args: ["show", task],
        output: "startup task 1",
        ceilings: [289, 239],
      },
      {
        args: ["validate", factory, "--json"],
        output: '"valid": true',
        ceilings: [437, 387],
      },
      {
        args: ["resolve", factory],
        output: "startup-factory",
        ceilings: [433, 383],
      },
      {
        args: ["doctor", "--offline"],
        output: "not checked (--offline)",
        ceilings: [598 + agentWatch, 549 + agentWatch],
        statuses: [0, 1],
      },
    ] as const;
    for (const { args, output, ceilings, ...command } of commands) {
      const [modulesCeiling, bundleCeiling] = ceilings;
      const label = `ofs ${args.join(" ")}`;
      const built = run(unbundled(), [...args], home, repo);
      const bundled = run(bundle(), [...args], home, repo);
      // Offline doctor checks whether the adapters are installed, which varies by machine.
      expect("statuses" in command ? command.statuses : [0], label).toContain(
        built.status,
      );
      expect(bundled.status, `bundled ${label}`).toBe(built.status);
      expect(built.stdout, label).toContain(output);
      expect(bundled.stdout, `bundled ${label}`).toBe(built.stdout);
      expect(built.modules, label).toBeLessThanOrEqual(modulesCeiling);
      expect(bundled.modules, `bundled ${label}`).toBeLessThanOrEqual(
        bundleCeiling,
      );
    }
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
