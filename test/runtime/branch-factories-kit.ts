/**
 * `examples/branch-factory` and `examples/pick-factory` as a team has them: both folders in one
 * repository, with the two landing scripts copied beside the first, a local bare repository as the
 * remote, the long-lived branch `epic`, the scripted agent and a fake `gh`.
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect } from "vitest";
import type { OfsEvent } from "../../src/exec/events.js";
import { reply, type FakeRule } from "../../src/exec/fake-agent.js";
import { readTaskLog } from "../../src/exec/log.js";
import { Store } from "../../src/exec/store.js";
import { git, makeDeliveryRepos, setupGh } from "../helpers/delivery.js";
import { createsPr, NO_OPEN_PR } from "../helpers/fake-gh.js";
import { cli, fakeDrivers, present, type useTemp } from "./helpers.js";

export type ExampleName = "branch-factory" | "pick-factory";
/** The text of each file, by its path in the team's repository. */
type TeamFiles = Record<string, string>;

const REPO = fileURLToPath(new URL("../..", import.meta.url));
const PR_URL = "https://github.com/example/demo-app/pull/7";

/** The files of an example, by their path in the team's repository. */
export function filesOf(name: ExampleName) {
  const root = join(REPO, "examples", name);
  return Object.fromEntries(
    readdirSync(root, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => {
        const path = join(entry.parentPath, entry.name);
        const inside = path.slice(root.length + 1).replaceAll("\\", "/");
        return [`${name}/${inside}`, readFileSync(path, "utf8")];
      }),
  );
}

/** What the README says to copy, and an application whose tests and page tests pass. */
function seed() {
  const landing = (name: string) =>
    readFileSync(join(REPO, "factory", "land", name), "utf8");
  const app = { name: "demo-app", version: "1.0.0" };
  return {
    ...filesOf("branch-factory"),
    ...filesOf("pick-factory"),
    "branch-factory/land/direct.mjs": landing("direct.mjs"),
    "branch-factory/land/waiting.mjs": landing("waiting.mjs"),
    "package.json": JSON.stringify({
      ...app,
      scripts: { test: "git --version", "test:pages": "git --version" },
    }),
    "package-lock.json": JSON.stringify({
      ...app,
      lockfileVersion: 3,
      packages: { "": app },
    }),
    ".gitignore": "node_modules/\n",
    "greeting.txt": "Hello\n",
  };
}

/** Each line of the prompt that names a change, as `pick.mjs` writes it. */
const namedLines = (prompt: string): string =>
  [...new Set(prompt.match(/^- [0-9a-f]{9} .*$/gm))].join("\n");

const RULES: FakeRule[] = [
  {
    kind: "stage",
    stage: "implement",
    // A file of its own for each task, named in its request.
    reply: (turn) => {
      const file = /Add file (\w+)/.exec(turn.prompt)?.[1] ?? "none";
      return reply.done(
        { title: `Add file ${file}`, summary: `It adds ${file}.txt.` },
        { files: { [`${file}.txt`]: `${file}\n` } },
      );
    },
  },
  {
    kind: "stage",
    stage: "review",
    reply: reply.done({
      verdict: "approved",
      criteria: [{ id: "request", met: true, evidence: "scripted" }],
      findings: [],
    }),
  },
  {
    kind: "stage",
    stage: "deliver",
    // The first answer names nothing: the check has to ask for the lines, and says which.
    reply: (turn) =>
      reply.done({
        title: "Take changes from epic",
        summary: "Takes changes from epic.",
        approach:
          turn.meta.attempt === 1
            ? "A few changes."
            : namedLines(turn.prompt) || "none",
        keyFunctions: [],
      }),
  },
];

/** The environment with this build's `ofs` first on the path, as a built runner gives a command. */
function withOfs(
  bin: string,
  entry: string,
  env: NodeJS.ProcessEnv,
): NodeJS.ProcessEnv {
  const run = `"${process.execPath}" "${entry}"`;
  writeFileSync(join(bin, "ofs"), `#!/bin/sh\nexec ${run} "$@"\n`, {
    mode: 0o755,
  });
  writeFileSync(join(bin, "ofs.cmd"), `@${run} %*\r\n`);
  const path = `${bin}${delimiter}${env["PATH"] ?? ""}`;
  return { ...env, PATH: path, Path: path };
}

/** A clock that jumps over the pauses of a command that looks again later. */
export function movingClock() {
  let now = 1_700_000_000_000;
  const timer = setInterval(() => {
    now += 30_000;
  }, 100);
  timer.unref();
  return { now: () => now, stop: () => clearInterval(timer) };
}

export async function branchFactories(
  temp: ReturnType<typeof useTemp>,
  entry: string,
  options: {
    rules?: FakeRule[];
    /** What the team changed in the files. */
    edit?: (files: TeamFiles) => void;
  } = {},
) {
  const home = temp("home");
  const files = seed();
  options.edit?.(files);
  const { remote, checkout } = makeDeliveryRepos(
    temp("remote"),
    temp("checkout"),
    files,
  );
  git(checkout, "config", "user.useConfigOnly", "true");
  git(checkout, "config", "user.name", "ofs-test");
  git(checkout, "config", "user.email", "ofs-test@example.invalid");
  for (const name of ["branch-factory", "pick-factory"]) {
    const at = ["--checkout", `example/demo-app=${checkout}`];
    const done = await cli(["register", join(checkout, name), ...at], { home });
    expect(done.code, done.out + done.err).toBe(0);
  }
  const other = join(temp("other"), "work");
  git(remote, "clone", "-q", remote, other);
  /** A person's commit on a branch of the remote; its id. */
  const push = (
    branch: string,
    change: Record<string, string>,
    message: string,
  ): string => {
    git(other, "fetch", "-q", "origin");
    const there = git(other, "branch", "-r", "--list", `origin/${branch}`);
    const start = there === "" ? "origin/main" : `origin/${branch}`;
    git(other, "checkout", "-q", "-B", branch, start);
    for (const [path, text] of Object.entries(change))
      writeFileSync(join(other, path), text);
    git(other, "add", "-A");
    const author = "--author=Ada <ada@example.invalid>";
    git(other, "commit", "-q", author, "-m", message);
    git(other, "push", "-q", "origin", branch);
    return git(other, "rev-parse", "HEAD");
  };
  git(remote, "branch", "epic", "main");
  const gh = setupGh(temp("gh"), home, [NO_OPEN_PR, createsPr(PR_URL)]);
  const bin = temp("bin");
  const drivers = fakeDrivers([...(options.rules ?? []), ...RULES]);
  const env = withOfs(bin, entry, gh.env);
  const run = (
    name: ExampleName,
    args: string[],
    runtime: { now?: () => number } = {},
  ) =>
    cli(["run", ...args, "--factory", name], {
      home,
      cwd: checkout,
      driverFactory: drivers.factory,
      env,
      runtime,
    });
  const events = (name: ExampleName, task: string): OfsEvent[] => {
    const store = Store.open(
      { name, root: join(checkout, name) },
      { env: { OFS_HOME: home } },
    );
    try {
      return readTaskLog(store, task);
    } finally {
      store.close();
    }
  };
  return {
    bin,
    checkout,
    remote,
    gh,
    push,
    run,
    events,
    turns: () => drivers.calls().map((turn) => turn.meta.stage),
    /** The outputs a stage ended with, one for each time it did. */
    outputs: (name: ExampleName, task: string, stage: string) =>
      events(name, task).flatMap((e) =>
        e.type === "output.accepted" && e.stage === stage
          ? [e.payload.outputs]
          : [],
      ),
    /** The commits of `branch` on the remote that `main` lacks, the oldest first. */
    commits: (branch: string): string[] =>
      git(remote, "rev-list", "--reverse", `main..${branch}`)
        .split("\n")
        .filter(Boolean),
    changed: (from: string, to: string): string[] =>
      git(remote, "diff", "--name-only", from, to).split("\n"),
    /** The one pull request that was opened: its arguments and its description. */
    pullRequest: () => {
      const made = gh.calls().filter(({ args }) => args[1] === "create");
      expect(made).toHaveLength(1);
      const { args } = present(made[0], "the call that opened it");
      const valueOf = (name: string) =>
        present(args[args.indexOf(name) + 1], name);
      return {
        base: valueOf("--base"),
        head: valueOf("--head"),
        body: readFileSync(valueOf("--body-file"), "utf8"),
      };
    },
  };
}
