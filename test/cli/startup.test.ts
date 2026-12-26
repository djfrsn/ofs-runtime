/**
 * The startup check: which modules each command loads (docs/quality.md).
 *
 * A wall-clock limit would fail on a loaded CI machine and pass on an idle one, so what is held
 * here is the **modules**, which are the same on both: `scripts/count-modules.mjs` registers
 * a loader hook and lists every module the process loads that is not one of Node's built-ins.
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
 *
 * For a command that does its work, `LOADS` names the areas it may load. A new file of an area the
 * command loads already changes nothing here; an area or a package it did not load fails, by name.
 */
import { execFile } from "node:child_process";
import {
  existsSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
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
 * The ceilings of what loads before a command runs. They are not a measurement of this machine:
 * they are the number of modules the code loads, with a little room. A count over one of them means
 * a command's implementation is being loaded before it runs; find out which with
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

/**
 * Files that are named beside their area when they load. Most commands load a few files of an area,
 * for the shape of the machine config or the words of an event, so the folder alone says little.
 * These are the files that do an area's work, and those that load only when a task or a command
 * needs them. `exec/config` is one because much of what acts on a task imports it, and of the
 * commands below only those that check a factory's files load it (`CHECKS`).
 */
const WORK = [
  "autonomy/gate",
  "deliver/deliver",
  "documents/attach",
  "exec/config",
  "exec/decisions",
  "exec/executor",
  "exec/gates",
  "harness/acp-client",
  "harness/permissions-decide",
  "identity/tokens",
  "load/schemas",
  "numbers/index",
  "registry/git",
  "registry/worktrees",
  "review/select",
  "runtime/assembly",
  "runtime/control-room-state",
  "runtime/factory-runtime",
  "runtime/work-status",
];

/** What a command that reads the machine's state loads. */
const STATE =
  "cli deliver exec harness identity model registry registry/git review runtime yaml zod";
/** What a command that checks a factory's files loads. */
const CHECKS =
  "ajv app autonomy cli deliver exec exec/config fast-deep-equal fast-uri harness identity improve json-schema-traverse load load/schemas measure model numbers proof registry resolve review semver yaml zod";
/**
 * What `show` loads to resolve the present files of an open task's factory: their digest says
 * whether the task runs on older ones. Files that are the same are resolved and not validated.
 */
const RESOLVES =
  "ajv app exec/config fast-deep-equal fast-uri improve json-schema-traverse load load/schemas resolve semver";
/** What `doctor` loads besides: it puts each factory together as the runner does. */
const RUNNER =
  "@agentclientprotocol/sdk autonomy/gate deliver/deliver doctor documents documents/attach exec/executor harness/acp-client harness/permissions-decide identity/tokens registry/git registry/worktrees review/select runtime runtime/assembly runtime/factory-runtime telemetry";

/**
 * What each command may load: the areas (folders of `src/`), the files of `WORK` and the packages.
 * A new file needs no change here. A name is added only when the command cannot do without it.
 */
const LOADS = {
  verify: `${STATE} documents`,
  list: `${STATE} documents`,
  inbox: `${STATE} documents`,
  tasks: `${STATE} documents load`,
  log: `${STATE} documents autonomy`,
  evidence: `${STATE} proof`,
  show: `${STATE} documents autonomy ${RESOLVES}`,
  validate: CHECKS,
  resolve: CHECKS,
  doctor: `${CHECKS} ${RUNNER}`,
};
type Command = keyof typeof LOADS;

/** How many files `src/` has: a command's total is held to a share of it. */
const SOURCES = readdirSync(join(REPO, "src"), {
  recursive: true,
  encoding: "utf8",
}).filter((file) => file.endsWith(".ts")).length;

const temp = useTemp();

interface Ended {
  /** Its exit code, or null when a signal killed it. */
  status: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
}

interface Run extends Omit<Ended, "signal"> {
  /** Modules loaded that are not Node's built-ins. */
  modules: number;
  /** What those modules are of, in the names `LOADS` uses. */
  areas: string[];
}

/** The folder of the built CLI an entry is in, as Node names it: every symbolic link followed. */
const distOf = (entry: string) =>
  new URL("../", pathToFileURL(realpathSync(entry))).href;

/** The areas, the files of `WORK` and the packages that modules are of. */
function areasOf(modules: readonly string[]): string[] {
  const dists = [distOf(unbundled()), distOf(bundle())];
  const names = modules.flatMap((module) => {
    const dist = dists.find((folder) => module.startsWith(folder));
    if (dist !== undefined) {
      const file = module.slice(dist.length).replace(/\.js$/, "");
      const area = file.replace(/\/.*$/, "");
      return WORK.includes(file) ? [area, file] : [area];
    }
    const inPackage = /^.*\/node_modules\/((?:@[^/]+\/)?[^/]+)\//.exec(module);
    return [inPackage?.[1] ?? module];
  });
  return [...new Set(names)].toSorted();
}

/**
 * One line for each area that a run of a command loaded and the command may not load. `declared` is
 * what the declarations of all commands load by themselves, which the first case below holds down;
 * in the bundle that is one file, so there a command answers for everything else.
 */
function notAllowed(
  command: Command,
  areas: readonly string[],
  declared: readonly string[] = [],
): string[] {
  const allowed = new Set([...LOADS[command].split(" "), ...declared]);
  return areas
    .filter((area) => !allowed.has(area))
    .map((area) => `ofs ${command} loads ${area}, which it did not before`);
}

/**
 * Runs `node <args>` once, and once more when the system killed it by a signal: a loaded machine
 * kills a process while it starts, which measures nothing and says nothing about the code (the
 * counts below are the same on every machine). A second kill is reported as what it is.
 */
async function spawnNode(
  args: string[],
  options: { cwd: string; env: NodeJS.ProcessEnv },
): Promise<Ended> {
  const once = () =>
    new Promise<Ended>((resolve) => {
      const child = execFile(
        process.execPath,
        args,
        options,
        (_, stdout, stderr) => {
          const { exitCode: status, signalCode: signal } = child;
          resolve({ status, signal, stdout, stderr });
        },
      );
    });
  const first = await once();
  return first.signal === null ? first : once();
}

/** What `ofs --version` and `ofs --help` did on each entry: they read no home, so one run does. */
const declaring = new Map<string, Promise<Run>>();

/** `run` of an entry with arguments for which it only declares its commands. */
function runDeclaring(entry: string, args: string[]): Promise<Run> {
  const key = [entry, ...args].join(" ");
  const ran = declaring.get(key) ?? run(entry, args, temp("home"));
  declaring.set(key, ran);
  return ran;
}

/** Runs an entry of the test build under the counting hook, in `home`. */
async function run(
  entry: string,
  args: string[],
  home: string,
  cwd = REPO,
): Promise<Run> {
  const list = join(temp("modules"), "modules.txt");
  const r = await spawnNode(["--import", COUNTER, entry, ...args], {
    cwd,
    env: personEnv({
      OFS_HOME: home,
      OFS_HUMAN_NON_INTERACTIVE: "1",
      COUNT_MODULES_FILE: list,
    }),
  });
  expect(
    existsSync(list),
    `no list of modules${r.signal === null ? "" : ` (killed by ${r.signal})`} in: ${r.stderr}`,
  ).toBe(true);
  const modules = readFileSync(list, "utf8").trimEnd().split("\n");
  return {
    status: r.status,
    stdout: r.stdout,
    stderr: r.stderr,
    modules: modules.length,
    areas: areasOf(modules),
  };
}

/** What a run printed, without the folder of the package it ran from: each build is in its own. */
const withoutPackage = ({ stdout }: Run, entry: string): string =>
  stdout.replaceAll(fileURLToPath(new URL("..", distOf(entry))), "<package>/");

/** A scratch home with a factory, and the checkout a command is run from. */
interface TaskHome {
  home: string;
  repo: string;
  factory: string;
  task: string;
}

/** A home with one registered factory, its checkout and two queued tasks. */
async function homeWithTasks(): Promise<TaskHome> {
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
  const checkout = `acme-test/startup=${repo}`;
  const registered = await ofs(["register", factory, "--checkout", checkout]);
  expect(registered.status, registered.stderr).toBe(0);
  const first = await ofs(["run", "startup task 1", "--detach"], repo);
  expect(first.status).toBe(0);
  const task = taskIdFrom(first.stdout);
  const second = await ofs(["run", "startup task 2", "--detach"], repo);
  expect(second.status).toBe(0);
  return { home, repo, factory, task };
}

/** An entry that imports a file of the built CLI (`exec/executor`) and then runs the CLI. */
function eagerEntry(file: string): string {
  const entry = join(temp("eager"), "eager-main.mjs");
  const imports = [new URL(`${file}.js`, distOf(unbundled())).href];
  imports.push(pathToFileURL(unbundled()).href);
  writeFileSync(
    entry,
    imports.map((href) => `import ${JSON.stringify(href)};\n`).join(""),
  );
  return entry;
}

describe("startup: the modules a command loads", () => {
  it("registering every command imports no implementation", async () => {
    const ceiling = commandFiles() + CEILING.besidesCommands;
    for (const args of [["--version"], ["--help"], ["tasks", "--help"]]) {
      const r = await runDeclaring(unbundled(), args);
      expect([args.join(" "), r.status]).toEqual([args.join(" "), 0]);
      expect(
        r.modules,
        `ofs ${args.join(" ")} loaded ${r.modules} modules, over ${ceiling}`,
      ).toBeLessThanOrEqual(ceiling);
    }
  });

  it("the check fails when a command's implementation is imported at registration", async () => {
    const home = temp("home");
    // What a command file that imported its own work at registration would cost: the ceiling
    // above is not met, and the count says by how much.
    const entry = eagerEntry("cli/actions/tasks");
    const eager = await run(entry, ["--version"], home);
    expect(eager.status).toBe(0);
    expect(eager.modules).toBeGreaterThan(
      commandFiles() + CEILING.besidesCommands,
    );
  });

  it("each command loads its own areas and packages and no other", async () => {
    const { home, repo, factory, task } = await homeWithTasks();
    // `share` is the generous ceiling on the total: so many modules, packages included, for each
    // file of `src/`. It grows with the runtime, so a new file needs no change here either.
    const commands: {
      command: Command;
      args?: string[];
      output: string;
      share: number;
      statuses?: number[];
    }[] = [
      {
        command: "verify",
        args: [task],
        output: ": consistent (2 events)",
        share: 1 / 2,
      },
      { command: "list", output: "2 queued", share: 1 / 2 },
      { command: "inbox", output: "no open gates", share: 1 / 2 },
      { command: "tasks", output: "startup task 1", share: 1 / 2 },
      { command: "log", args: [task], output: "task created", share: 1 / 2 },
      {
        command: "evidence",
        args: [task, "--no-open"],
        output: "no proof plan, so there is no evidence sheet",
        share: 1 / 2,
      },
      { command: "show", args: [task], output: "startup task 1", share: 1 / 2 },
      {
        command: "validate",
        args: [factory, "--json"],
        output: '"valid": true',
        share: 3 / 4,
      },
      {
        command: "resolve",
        args: [factory],
        output: "startup-factory",
        share: 3 / 4,
      },
      {
        command: "doctor",
        args: ["--offline"],
        output: "not checked (--offline)",
        share: 1,
        // Offline doctor checks whether the adapters are installed, which varies by machine.
        statuses: [0, 1],
      },
    ];
    const declared = (await runDeclaring(unbundled(), ["--version"])).areas;
    for (const { command, args = [], output, share, statuses } of commands) {
      const label = `ofs ${[command, ...args].join(" ")}`;
      const [built, bundled] = await Promise.all([
        run(unbundled(), [command, ...args], home, repo),
        run(bundle(), [command, ...args], home, repo),
      ]);
      expect(statuses ?? [0], label).toContain(built.status);
      expect(bundled.status, `bundled ${label}`).toBe(built.status);
      expect(built.stdout, label).toContain(output);
      expect(withoutPackage(bundled, bundle()), `bundled ${label}`).toBe(
        withoutPackage(built, unbundled()),
      );
      expect(notAllowed(command, built.areas, declared), label).toEqual([]);
      expect(notAllowed(command, bundled.areas), `bundled ${label}`).toEqual(
        [],
      );
      expect(built.modules, label).toBeLessThanOrEqual(SOURCES * share);
      // The files that declare the commands are all in the bundle's one file.
      expect(bundled.modules, `bundled ${label}`).toBeLessThan(built.modules);
    }
    expect(commands.map(({ command }) => command).toSorted()).toEqual(
      Object.keys(LOADS).toSorted(),
    );
  });

  it("a command that starts to load another area fails, and the command and the area are named", async () => {
    const home = temp("home");
    const declared = (await runDeclaring(unbundled(), ["--version"])).areas;
    const tasksWith = async (file: string) => {
      const { areas } = await run(eagerEntry(file), ["tasks"], home);
      return notAllowed("tasks", areas, declared);
    };
    // An area it loaded nothing of.
    expect(await tasksWith("measure/scorers")).toContain(
      "ofs tasks loads measure, which it did not before",
    );
    // The harness, of which it loads the settings only: the file that does its work, and its package.
    expect(await tasksWith("harness/acp-client")).toEqual(
      expect.arrayContaining([
        "ofs tasks loads @agentclientprotocol/sdk, which it did not before",
        "ofs tasks loads harness/acp-client, which it did not before",
      ]),
    );
  });

  it("each file that is named beside its area is there", () => {
    const gone = WORK.filter(
      (file) => !existsSync(join(REPO, "src", `${file}.ts`)),
    );
    expect(gone).toEqual([]);
  });

  it("a new file of the areas a command loads already is no matter", () => {
    const dist = distOf(unbundled());
    const added = ["cli", "exec", "harness", "runtime"].map(
      (area) => `${dist}${area}/added-by-a-change.js`,
    );
    expect(notAllowed("show", areasOf(added))).toEqual([]);
  });

  it("the bundle is one file and prints the same version and help", async () => {
    for (const args of [["--version"], ["--help"]]) {
      const bundled = await runDeclaring(bundle(), args);
      const built = await runDeclaring(unbundled(), args);
      expect(bundled.status).toBe(0);
      expect(bundled.stdout).toBe(built.stdout);
      expect(
        bundled.modules,
        `the bundled ${args.join(" ")} loaded ${bundled.modules} modules`,
      ).toBeLessThanOrEqual(CEILING.bundle);
    }
  });
});
