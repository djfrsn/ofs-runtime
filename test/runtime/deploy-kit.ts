/**
 * A machine whose factory puts releases of the runtime itself to work, for `own-factory-deploys*.test.ts`:
 * a scratch home, a bare repository with the releases as tags, a checkout that holds the deploy stages, the
 * automation and the scripts of this repository's own factory, and `keep.mjs` as a real process. A release is
 * this build with another version number. What `npm ci` would install and build is put there by a stand-in
 * for `npm`, which reads from the release's own `package.json` in what it differs. Work is one turn of the
 * mock agent, held by a file where the request says so.
 */
import { execFileSync, spawn, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect } from "vitest";
import { stringify } from "yaml";
import { z } from "zod";
import { fileWritten } from "../harness/fixtures/mock-until.js";
import { mockAdapterSetting } from "../harness/helpers.js";
import { useBuiltCli } from "../helpers/built-cli.js";
import { git, makeDeliveryRepos } from "../helpers/delivery.js";
import { freePort } from "../helpers/free-port.js";
import {
  closeBeforeRemoval,
  parseJson,
  personEnv,
  present,
  taskIdFrom,
  useTemp,
} from "./helpers.js";
import { FACTORY, readFactoryYaml } from "./own-factory-yaml.js";

const built = useBuiltCli("modules");
const temp = useTemp("file");
const REPO = fileURLToPath(new URL("../..", import.meta.url));

/**
 * In what a release differs from this build. `broken`: its runner ends as it starts. `ill`: it runs, and its
 * health check fails; `used`: a task named "New" is queued before it does. `data`: it has one more migration
 * of the state store. `slow`: its runner comes up only once this file is gone, and makes `<file>.asked`.
 * `swaps`: a file of its repository became a folder, and a folder a file, and there is a new folder `new`.
 */
interface Differs {
  broken?: boolean;
  ill?: boolean;
  used?: boolean;
  data?: boolean;
  slow?: string;
  swaps?: boolean;
}

/** Stands in for `npm`: `npm ci` in the release's folder puts the build there. */
const NPM = (modules: string) => `#!/usr/bin/env node
import { cpSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const SLOW = 'import { existsSync, writeFileSync } from "node:fs";\\n';
if (process.argv.includes("--prefix")) process.exit(0);
const { differs } = JSON.parse(readFileSync("package.json", "utf8"));
cpSync(join(${JSON.stringify(modules)}, "dist"), "dist", { recursive: true, filter: (f) => !f.endsWith(".map") });
for (const name of ["schemas", "defaults", "node_modules"]) symlinkSync(join(${JSON.stringify(REPO)}, name), name);
if (differs.data) {
  const store = "dist/exec/store.js";
  const at = "export const SCHEMA_VERSION";
  const text = readFileSync(store, "utf8");
  if (!text.includes(at)) throw new Error("the store has no " + at);
  writeFileSync(store, text.replace(at, 'MIGRATIONS.push("CREATE TABLE added (id INTEGER) STRICT;");\\n' + at));
}
writeFileSync("dist/cli/main.js", \`\${SLOW}import { runCli } from "./program.js";
const [command] = process.argv.slice(2);
if (command === "start" || command === "control-room")
  writeFileSync(process.env.OFS_HOME + "/given-" + command, JSON.stringify(Object.keys(process.env)));
const slow = \${JSON.stringify(differs.slow ?? "")};
if (slow && command === "start" && existsSync(slow)) {
  writeFileSync(slow + ".asked", "");
  while (existsSync(slow)) await new Promise((r) => setTimeout(r, 50));
}
if (\${differs.broken === true} && command === "start") throw new Error("this release is broken");
if (\${differs.ill === true} && command === "status" && process.env.OFS_STAGE === "deploy_health") {
  const { OFS_TASK_ID, ...env } = process.env;
  if (\${differs.used === true})
    await runCli(["run", "New", "--name", "New", "--detach", "--factory", "ofs-runtime"], undefined, { env });
  throw new Error("this release is ill");
}
process.exitCode = await runCli(process.argv.slice(2), undefined, { runtime: { pollMs: 20, leaseTtlMs: 1000 } });
\`);
`;

/** Stands in for `git`: a checkout of files waits for as long as the file \`hold\` is there. */
const GIT = (real: string, hold: string) => `#!/bin/sh
case " $* " in *" checkout "*) if [ -e "${hold}" ]; then
  touch "${hold}.asked"
  while [ -e "${hold}" ]; do sleep 0.05; done
fi;; esac
exec "${real}" "$@"
`;

const read = (name: string) => readFileSync(join(FACTORY, name), "utf8");
const worker = (role: string) =>
  `---\nworkerRole: ${role}\nx-role: implementer\n---\nYou work.\n`;

/** The deploy stages, the automation and the scripts as this repository has them, and one stage of work. */
function factoryFiles() {
  const own = readFactoryYaml(join(FACTORY, "factory.yaml"));
  const stages = Object.entries(own.blueprint.stages).filter(([name]) =>
    name.startsWith("deploy"),
  );
  // The runner looks sooner whether the process outside it has answered.
  for (const [, stage] of stages) {
    const retry = stage["x-ofs"]?.run?.["retry"];
    if (retry) Object.assign(retry, { intervalSeconds: 1 });
  }
  const result = { status: "done", outputs: { summary: "wrote change.txt" } };
  const yaml = {
    schemaVersion: "0.2.0",
    name: "ofs-runtime",
    repositories: own["repositories"],
    workerDefaults: { model: "test-model" },
    blueprint: {
      worker: "foreman",
      start: { to: "implement" },
      stages: {
        implement: {
          worker: "implementer",
          prompt: `Make the change.\n@result ${JSON.stringify(result)}\n`,
          outputs: "A summary of the change.",
          to: "end",
        },
        ...Object.fromEntries(stages),
      },
    },
  };
  const automation = "automations/deploys/automation.md";
  return {
    "factory/factory.yaml": stringify(yaml),
    [`factory/${automation}`]: read(automation),
    ...Object.fromEntries(
      readdirSync(join(FACTORY, "deploy")).map((name) => [
        `factory/deploy/${name}`,
        read(`deploy/${name}`),
      ]),
    ),
    "factory/workers/foreman/worker.md": worker("foreman"),
    "factory/workers/implementer/worker.md": worker("implement"),
    "factory/workers/reporter/worker.md": worker("implement"),
    ".gitignore": "test-output/\n",
    one: "a file",
    "two/in": "in a folder",
  };
}

/** Reads until `found` gives something. */
async function until<T>(
  found: () => Promise<T | undefined> | T | undefined,
): Promise<T> {
  for (;;) {
    const value = await found();
    if (value !== undefined) return value;
    await new Promise((r) => setTimeout(r, 50));
  }
}

const Tasks = z.array(
  z.looseObject({
    id: z.string(),
    name: z.string().nullish(),
    ticket: z.string().nullish(),
    status: z.string(),
  }),
);

const ENDED = ["completed", "failed", "cancelled"];

const packageOf = (version: string, differs: Differs = {}) =>
  `${JSON.stringify({ name: "ofs", version, type: "module", differs })}\n`;

/** The folders of a machine: its home with the mock agent, and the stand-ins before the programs. */
function foldersOf(root: string) {
  const home = join(root, "home");
  const bin = join(root, "bin");
  const hold = join(root, "hold-git");
  mkdirSync(home);
  mkdirSync(bin);
  writeFileSync(
    join(home, "config.yaml"),
    stringify({
      adapters: { mock: mockAdapterSetting(temp("mock-state")) },
      roles: { implementer: { adapter: "mock", model: "mock-small" } },
      limits: { parallelRuns: 4 },
    }),
  );
  const modules = dirname(dirname(dirname(built.modules())));
  const real = execFileSync("which", ["git"], { encoding: "utf8" }).trim();
  writeFileSync(join(bin, "npm"), NPM(modules), { mode: 0o755 });
  writeFileSync(join(bin, "package.json"), '{ "type": "module" }\n');
  writeFileSync(join(bin, "git"), GIT(real, hold), { mode: 0o755 });
  return { home, bin, hold };
}

/** As the machine stopping: every process that has `root` in its arguments is gone at once. */
async function stopAll(root: string): Promise<void> {
  const ours = () =>
    execFileSync("ps", ["-A", "-o", "pid=,args="], { encoding: "utf8" })
      .split("\n")
      .filter((line) => line.includes(root))
      .map((line) => Number.parseInt(line, 10));
  for (const pid of ours())
    try {
      process.kill(pid, "SIGKILL");
    } catch {
      // Gone between the look and the signal.
    }
  await until(() => (ours().length === 0 ? true : undefined));
}

/** Interrupts the runner of a release that is coming up. */
function interrupt(folder: string): void {
  const found = execFileSync("ps", ["-A", "-o", "pid=,args="], {
    encoding: "utf8",
  })
    .split("\n")
    .filter((line) => line.includes(folder) && line.includes(" start "));
  for (const line of found) process.kill(Number.parseInt(line, 10), "SIGINT");
}

/** The process outside the runner, started in a checkout. */
function keeperIn(cwd: string, args: string[], env: NodeJS.ProcessEnv) {
  const script = join(cwd, "factory", "deploy", "keep.mjs");
  const child = spawn(process.execPath, [script, ...args], {
    cwd,
    env,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let out = "";
  let ended = false;
  for (const stream of [child.stdout, child.stderr])
    stream.on("data", (text: Buffer) => (out += text.toString()));
  const exited = new Promise<number | null>((done) =>
    child.once("close", (code) => {
      ended = true;
      done(code);
    }),
  );
  const said = (text: RegExp) =>
    until(() => {
      if (text.test(out)) return true;
      if (ended) throw new Error(`it ended without saying ${text}:\n${out}`);
      return undefined;
    });
  return {
    said,
    /** A whole version runs. */
    up: () => said(/^keep: v\S+ runs$/m),
    out: () => out,
    exited,
    end: () => child.kill("SIGINT"),
  };
}

/** The machine, with v0.1.0 released and no keeper yet. `env`: what the keeper is given beside the usual. */
export async function machine(env: Record<string, string> = {}) {
  const root = temp("deploys");
  const { home, bin, hold } = foldersOf(root);
  const port = await freePort();
  const { checkout } = makeDeliveryRepos(
    join(root, "remote"),
    join(root, "checkout"),
    { ...factoryFiles(), "package.json": packageOf("0.1.0") },
    "ofs-runtime",
  );
  const tag = (name: string) => {
    git(checkout, "tag", name);
    git(checkout, "push", "-q", "origin", name);
  };
  tag("v0.1.0");

  const releases = join(home, "releases");
  const person = personEnv({
    OFS_HOME: home,
    OFS_HUMAN_NON_INTERACTIVE: "1",
    PATH: [bin, process.env["PATH"]].join(delimiter),
    ...env,
  });
  /** `ofs` as the person has it: a link to the release that runs. */
  const ofs = (...args: string[]) => {
    const program = join(releases, "current", "dist", "cli", "main.js");
    const ran = spawnSync(process.execPath, [program, ...args], {
      cwd: checkout,
      env: person,
      encoding: "utf8",
    });
    return { code: ran.status, out: ran.stdout, err: ran.stderr };
  };
  const ok = (...args: string[]) => {
    const ran = ofs(...args);
    expect(ran.code, `ofs ${args.join(" ")}: ${ran.out}${ran.err}`).toBe(0);
    return ran.out;
  };
  closeBeforeRemoval(() => stopAll(root));

  const tasks = () => parseJson(Tasks, ok("tasks", "--json"));
  return {
    home,
    checkout,
    port,
    ok,
    tasks,
    until,
    stopAll: () => stopAll(root),
    interrupt: (release: string) => interrupt(join(releases, release)),
    /** While this is there, no files of a checkout are moved. */
    hold: {
      put: () => writeFileSync(hold, ""),
      asked: () => fileWritten(`${hold}.asked`),
      away: () => rmSync(hold),
    },
    runs: () => readlinkSync(join(releases, "current")),
    /** The variables the keeper has that the last start of a program of a release was not given. */
    withheld: (command: "start" | "control-room") => {
      const given = parseJson(
        z.array(z.string()),
        readFileSync(join(home, `given-${command}`), "utf8"),
      );
      return Object.keys(person).filter(
        (name) => person[name] !== undefined && !given.includes(name),
      );
    },
    /** The copies of the saved data, but for the one the very first start makes; or of the checkout's files. */
    saved: (what: "data" | "checkout" = "data") => {
      const folder = join(releases, "saved");
      const names = existsSync(folder) ? readdirSync(folder) : [];
      return names
        .filter((name) => !name.startsWith("first-"))
        .filter((name) => name.startsWith("checkout-") === (what !== "data"))
        .map((name) => join(folder, name));
    },
    head: () => git(checkout, "describe", "--tags", "--exact-match"),
    /** Makes a release on main, from wherever the checkout is. */
    release: (name: string, differs: Differs = {}) => {
      const at = git(checkout, "rev-parse", "--abbrev-ref", "HEAD");
      const was = at === "HEAD" ? git(checkout, "rev-parse", "HEAD") : at;
      git(checkout, "checkout", "-q", "main");
      writeFileSync(
        join(checkout, "package.json"),
        packageOf(name.slice(1), differs),
      );
      if (differs.swaps) {
        for (const each of ["one", "two"])
          rmSync(join(checkout, each), { recursive: true });
        for (const each of ["one", "new"]) {
          mkdirSync(join(checkout, each));
          writeFileSync(join(checkout, each, "in"), "in a folder");
        }
        writeFileSync(join(checkout, "two"), "a file");
        git(checkout, "add", "-A", "one", "two", "new");
      }
      git(checkout, "commit", "-q", "-a", "-m", name);
      git(checkout, "push", "-q", "origin", "main");
      tag(name);
      git(checkout, "checkout", "-q", was);
    },
    keep: (...args: string[]) =>
      keeperIn(checkout, [...args, "--port", String(port)], person),
    /** Queues a task of one turn, held until `go` when `held`. */
    work: (name: string, held = false) => {
      const file = join(temp("hold"), "go");
      const request = `${name}\n@write change.txt done${held ? `\n@until ${file}` : ""}`;
      const id = taskIdFrom(ok("run", request, "--name", name, "--detach"));
      return {
        id,
        go: () => writeFileSync(file, ""),
        asked: fileWritten.bind(undefined, `${file}.asked`),
      };
    },
    /** The runner's next look polls the automation, and the task it starts for the release. */
    deploy: (release: string): Promise<string> => {
      ok("triggers", "run", "deploys");
      return until(
        () => tasks().find(({ name }) => name === `Deploy ${release}`)?.id,
      );
    },
    /** Waits until a task has a status: by default until it has ended. */
    has: async (id: string, ...status: string[]) => {
      const wanted = status.length > 0 ? status : ENDED;
      const task = await until(() => {
        // While the saved data is moved, no version may open it.
        const ran = ofs("tasks", "--json");
        if (ran.code !== 0) return undefined;
        const now = parseJson(Tasks, ran.out).find((t) => t.id === id);
        return now && wanted.includes(now.status) ? now : undefined;
      });
      return task.status;
    },
    /** What the ended deploy says for a person. */
    page: (id: string) => ok("document", id, "deploy.md"),
    /** The task's events, in order. */
    log: (id: string) =>
      ok("log", id, "--json")
        .trim()
        .split("\n")
        .map((line) => parseJson(z.looseObject({ type: z.string() }), line)),
    gate: (id: string) =>
      present(/g-[a-z0-9]+/.exec(ok("show", id)), "a gate of the task")[0],
  };
}
