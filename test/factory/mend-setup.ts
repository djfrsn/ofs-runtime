/**
 * The setup of the tests of `factory/land/mend.mjs`: a bare origin whose `main` a test breaks, a
 * task's worktree cut before that, a fake `gh` and a fake `ofs`. The scripts are copied, with a
 * stand-in for the question which group a test is in, and run as the programs the stages run.
 */
import { spawn } from "node:child_process";
import { once } from "node:events";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "vitest";
import { z } from "zod";
import { type FakeGh, fakeGh } from "../helpers/fake-gh.js";
import {
  commitAgain,
  pushAgain,
  refOf,
  worktreeAgain,
} from "../helpers/repo-again.js";
import { type Landing, makeLanding } from "./direct-repos.js";

const LAND = fileURLToPath(new URL("../../factory/land", import.meta.url));
export const TASK = "t-mend01";
/** The run of main every test here is about. */
export const RUN = 50;

const Outputs = z.looseObject({
  result: z.string().optional(),
  reason: z.string().default(""),
  waiting: z.string().optional(),
  commit: z.string().optional(),
  start: z.string().optional(),
  flaky: z.array(z.string()).default([]),
  waited: z.array(z.object({ task: z.string(), how: z.string() })).optional(),
  suspects: z
    .array(z.looseObject({ sha: z.string(), title: z.string() }))
    .optional(),
  facts: z
    .looseObject({
      landing: z
        .looseObject({ sha: z.string(), task: z.string().optional() })
        .nullish(),
      failures: z.array(
        z.looseObject({ system: z.string(), name: z.string() }),
      ),
      found: z.string().optional(),
    })
    .optional(),
});

type Ran = z.infer<typeof Outputs> & { code: number | null; err: string };

/** One run of a mode of the script in a task's worktree. */
type Run = (
  red: string,
  mode?: string[],
  env?: NodeJS.ProcessEnv,
) => Promise<Ran>;

export interface Mending {
  dir: string;
  at: Landing;
  gh: FakeGh;
  /** The task's worktree. */
  tree: string;
  /** The commit `main` started with, which is tested. */
  green: string;
  /** A commit on the origin's `main`. */
  land: (message: string, files: Record<string, string>) => string;
  /** One run of a mode of the script about the run `RUN` on `red`. */
  run: Run;
  /** Another task's worktree, and the script there about the run `id`. */
  beside: (task: string, id: number) => { tree: string; run: Run };
  /** What `ofs tasks` lists, oldest first: the status of each task by its id. */
  tasks: (statuses: Readonly<Record<string, string>>) => void;
  /** What `ofs log` prints for the task. */
  logged: (events: readonly object[]) => void;
  /** The words of the calls that started something on the forge. */
  asked: () => string[];
}

/** The text of a test file of this group. In two parts: Vitest reads the tag anywhere in a file. */
export const tagged = (group: string): string =>
  `// @module${"-tag"} ${group}\n`;

function makeMending(): Mending & { cleanUp: () => void } {
  const dir = mkdtempSync(join(tmpdir(), "ofs-test-mending-"));
  const at = makeLanding(dir);
  const gh = fakeGh(dir, []);
  const tree = join(dir, "task");
  worktreeAgain(at.work, tree, "task");
  const land = join(dir, "scripts", "land");
  cpSync(LAND, land, { recursive: true });

  const bin = join(dir, "ofs-bin");
  mkdirSync(bin);
  const log = join(bin, "log.jsonl");
  writeFileSync(log, "");
  const list = join(bin, "tasks.json");
  writeFileSync(list, "[]");
  const program = join(bin, "ofs.mjs");
  writeFileSync(
    program,
    `process.stdout.write(require("node:fs").readFileSync(process.argv[2] === "tasks" ? ${JSON.stringify(list)} : ${JSON.stringify(log)}, "utf8"));`.replace(
      /^/,
      'import { createRequire } from "node:module";\nconst require = createRequire(import.meta.url);\n',
    ),
  );
  const run = `"${process.execPath}" "${program}"`;
  writeFileSync(join(bin, "ofs"), `#!/bin/sh\nexec ${run} "$@"\n`, {
    mode: 0o755,
  });
  writeFileSync(join(bin, "ofs.cmd"), `@${run} %*\r\n`);
  const path = `${bin}${delimiter}${gh.env["PATH"] ?? ""}`;

  let runs = 0;
  const runIn =
    (cwd: string, task: string, id: number): Run =>
    async (red, mode = [], env = {}) => {
      runs += 1;
      const file = join(dir, `outputs-${runs}.json`);
      writeFileSync(file, "");
      const child = spawn(process.execPath, [join(land, "mend.mjs"), ...mode], {
        cwd,
        env: {
          ...process.env,
          ...gh.env,
          PATH: path,
          Path: path,
          OFS_HOME: join(dir, "home"),
          OFS_TASK_ID: task,
          OFS_OUTPUTS_FILE: file,
          // Not the limit of a stage that runs this suite, nor its way of landing.
          OFS_STAGE_TIMEOUT_SECONDS: "",
          LAND_BY: "",
          LAND_CHECK: "",
          MEND_KEY: `${red}:${id}`,
          ...env,
        },
        stdio: ["ignore", "ignore", "pipe"],
      });
      let err = "";
      child.stderr.setEncoding("utf8").on("data", (text: string) => {
        err += text;
      });
      const [code] = z
        .tuple([z.number().nullable()])
        .rest(z.unknown())
        .parse(await once(child, "close"));
      const text = readFileSync(file, "utf8");
      return {
        code,
        err,
        ...Outputs.parse(text === "" ? {} : JSON.parse(text)),
      };
    };

  return {
    dir,
    at,
    gh,
    tree,
    green: at.tip(),
    land: (message, files) => {
      commitAgain(at.work, files, message);
      return pushAgain(at.origin, at.work);
    },
    logged: (events) =>
      writeFileSync(
        log,
        events.map((event) => `${JSON.stringify(event)}\n`).join(""),
      ),
    asked: () =>
      gh
        .calls()
        .map(({ args }) => args.slice(0, 3).join(" "))
        .filter((words) => /^(?:run rerun|workflow run)/.test(words)),
    run: runIn(tree, TASK, RUN),
    beside: (task, id) => {
      const other = join(dir, task);
      worktreeAgain(at.work, other, task);
      return { tree: other, run: runIn(other, task, id) };
    },
    tasks: (statuses) =>
      writeFileSync(
        list,
        JSON.stringify(
          Object.entries(statuses).map(([id, status], i) => ({
            id,
            status,
            factory: { id: "own" },
            createdAt: new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString(),
          })),
        ),
      ),
    cleanUp: () => {
      at.cleanUp();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

/** The commit of the task's branch. */
export const headOf = ({ tree }: Mending) => refOf(tree);

/**
 * A test with a mending of its own, so that tests can run beside each other: each mostly waits for
 * the script, and the script for `git` and `gh`.
 */
export const it = test.extend<{ m: Mending }>({
  m: async ({ onTestFinished }, use) => {
    const m = makeMending();
    onTestFinished(m.cleanUp);
    await use(m);
  },
});
