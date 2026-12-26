/**
 * What the tests of `ofs start --take-over` share: a scratch home whose agent is the mock ACP agent,
 * held in its turn by a file (`@until`), and runners that are real processes. Each says which build it
 * is, so one is another build than the other. Nothing waits for a time: each test waits for a line a
 * process prints, for a file the agent writes, for what the log says, or for a process to exit.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { beforeEach, expect } from "vitest";
import { stringify } from "yaml";
import { EVENT_SCHEMA_VERSION, type OfsEvent } from "../../src/exec/events.js";
import { SCHEMA_VERSION } from "../../src/exec/store.js";
import type { RunnerBuild } from "../../src/runtime/handover.js";
import type { MachineTiming } from "../../src/runtime/machine.js";
import {
  type MachineStatus,
  readMachineStatus,
} from "../../src/runtime/machine-status.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import { BESIDE_FORMAT } from "../../src/runtime/runtime-tables.js";
import { Terminal } from "../app/act-runner-helpers.js";
import { fileWritten } from "../harness/fixtures/mock-until.js";
import { mockAdapterSetting } from "../harness/helpers.js";
import { useBuiltCli } from "../helpers/built-cli.js";
import {
  cli,
  type FactoryFiles,
  personEnv,
  present,
  taskIdFrom,
  useTemp,
  writeFactory,
} from "./helpers.js";

const built = useBuiltCli("quick");
export const temp = useTemp();
export const FACTORY = "handed-factory";

/** How long a killed runner's task is held for it. */
const LEASE_MS = 1000;

interface EntryOptions {
  /** What else than this build it says it is. */
  build?: Partial<RunnerBuild>;
  /** How soon it calls another runner silent, and how often it reports itself. */
  timing?: MachineTiming;
  /** It throws once it is the runner, as a build that is broken. */
  broken?: boolean;
}

/** An entry of the built CLI that says it is the build `version`. */
export function entryOf(
  version: string,
  { build, timing, broken = false }: EntryOptions = {},
): string {
  const file = join(temp("entry"), "main.mjs");
  const program = pathToFileURL(join(dirname(built.entry()), "cli.mjs")).href;
  const options = {
    build: {
      version,
      store: SCHEMA_VERSION,
      events: EVENT_SCHEMA_VERSION,
      beside: BESIDE_FORMAT,
      ...build,
    },
    runtime: { pollMs: 20, leaseTtlMs: LEASE_MS, timing },
  };
  const io = `{
  stdout: (text) => {
    if (text.startsWith("runner started")) throw new Error("this build is broken");
    process.stdout.write(text);
  },
  stderr: (text) => process.stderr.write(text),
}`;
  writeFileSync(
    file,
    `const { runCli } = await import(${JSON.stringify(program)});
process.exitCode = await runCli(process.argv.slice(2), ${broken ? io : "undefined"}, ${JSON.stringify(options)});
`,
  );
  return file;
}

export let home: string;
export let oldBuild: string;
export let newBuild: string;

/** A check that waits for the file that `change.txt` names, unless it says `none`; `fail` fails it. */
const CHECK = `import { existsSync, readFileSync, writeFileSync } from "node:fs";
const go = readFileSync("change.txt", "utf8").trim();
if (go === "fail") process.exit(1);
if (go !== "none") {
  writeFileSync(go + ".checks", "");
  while (!existsSync(go)) await new Promise((r) => setTimeout(r, 5));
}
`;

interface Limits {
  parallelRuns: number;
  work?: { units: number };
}

interface HomeOptions
  extends Pick<FactoryFiles, "reportXOfs" | "factoryExtra"> {
  /** The folder the factory is written to, such as one in a repository. */
  folder?: string;
}

/** A home whose factory's agent writes `change.txt` and is held where the request says so. */
export async function homeWith(
  limits: Limits,
  { folder = temp("factory"), ...files }: HomeOptions = {},
): Promise<string> {
  home = temp("home");
  oldBuild = entryOf("1.0.0");
  newBuild = entryOf("2.0.0");
  writeFileSync(
    join(home, "config.yaml"),
    stringify({
      adapters: { mock: mockAdapterSetting(temp("mock-state")) },
      roles: { worker: { adapter: "mock", model: "mock-small" } },
      limits,
    }),
  );
  const dir = writeFactory(folder, {
    ...files,
    name: FACTORY,
    repositories: [],
    implementerExtra: "x-role: worker\n",
  });
  const check = join(temp("check"), "check.mjs");
  writeFileSync(check, CHECK);
  const yaml = join(dir, "factory.yaml");
  const result = { status: "done", outputs: { summary: "wrote change.txt" } };
  writeFileSync(
    yaml,
    readFileSync(yaml, "utf8")
      .replace(
        "prompt: Make the change and write change.txt.",
        () =>
          `prompt: ${JSON.stringify(`Make the change.\n@result ${JSON.stringify(result)}\n`)}`,
      )
      .replace(
        "run: test -f change.txt",
        () => `run: ${JSON.stringify(`node ${JSON.stringify(check)}`)}`,
      ),
  );
  const registered = await cli(["register", dir], { home });
  expect(registered.code, registered.err).toBe(0);
  return dir;
}

/** Gives each test of the file such a home. */
export const useHome = (limits: Limits): void =>
  beforeEach(async () => {
    await homeWith(limits);
  });

interface Task {
  id: string;
  /** Lets its turn end. */
  go: () => void;
  /** Its turn is under way. */
  asked: Promise<void>;
}

/** Queues a task whose turn is held until `go`; `check`: the file its check waits for. */
export async function queue(name: string, check = "none"): Promise<Task> {
  const hold = join(temp("hold"), "go");
  const request = `${name}\n@write change.txt ${check}\n@until ${hold}`;
  const queued = await cli(
    ["run", request, "--name", name, "--detach", "--factory", FACTORY],
    { home },
  );
  expect(queued.code, queued.err).toBe(0);
  return {
    id: taskIdFrom(queued.out),
    go: () => writeFileSync(hold, ""),
    asked: fileWritten(`${hold}.asked`),
  };
}

/** The task's events, read by a process that runs nothing. */
export async function eventsOf({ id }: Pick<Task, "id">): Promise<OfsEvent[]> {
  const runtime = openRuntime({ env: personEnv({ OFS_HOME: home }) });
  try {
    const entry = present(runtime.factories()[0], "the factory");
    return runtime.store(entry).events(id);
  } finally {
    await runtime.close();
  }
}

export const count = (events: readonly OfsEvent[], type: OfsEvent["type"]) =>
  events.filter((e) => e.type === type).length;

export const runner = (entry: string, ...args: string[]) =>
  new Terminal(entry, home, ["start", ...args]);
export const status = (timing?: MachineTiming): MachineStatus =>
  readMachineStatus({ OFS_HOME: home }, timing);

/** Reads until `found` gives something. */
export async function until<T>(found: () => T | undefined): Promise<T> {
  for (;;) {
    const value = found();
    if (value !== undefined) return value;
    await new Promise((r) => setTimeout(r, 5));
  }
}

export const atGate = ({ id }: Task) => new RegExp(`${id} waiting_gate`);

/** Every step of the task ran once. */
export function ranOnce(events: readonly OfsEvent[]): void {
  expect(count(events, "turn.started")).toBe(1);
  expect(count(events, "turn.completed")).toBe(1);
  expect(count(events, "check.ran")).toBe(1);
}
