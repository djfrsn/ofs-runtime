/**
 * Runs `factory/walkthrough/record.mjs` as the stage `walkthrough` runs it, with an `ofs` of the
 * test's own on the `PATH` that prints the log a task would have.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

const script = (name: string) =>
  fileURLToPath(new URL(`../../factory/walkthrough/${name}`, import.meta.url));

const Recorded = z.looseObject({
  recorded: z.boolean(),
  missing: z.array(z.string()),
  seconds: z.number(),
  bytes: z.number().optional(),
  commit: z.string().optional(),
});

interface GivenPart {
  role: string;
  name: string;
  text?: string;
}

/** What an implementer ends with, as far as the recording reads it. */
interface Result {
  summary?: string;
  walkthrough?: {
    kind?: "motion";
    steps: {
      caption: string;
      criterion?: string;
      open?: string;
      click?: GivenPart;
      type?: GivenPart;
      wait?: GivenPart;
    }[];
  };
}

interface Run {
  /** The repository the script runs in. */
  cwd: string;
  /** A folder for the log and the outputs. */
  dir: string;
  base: string;
  /** What each visit of the implementer gave as its result, the oldest first. */
  results: readonly Result[];
  env?: NodeJS.ProcessEnv;
}

/** Runs the recording; gives its exit code, what it printed, its outputs and the document. */
export function record({ cwd, dir, base, results, env = {} }: Run) {
  mkdirSync(dir, { recursive: true });
  const log = join(dir, "log.jsonl");
  const events = results.map((outputs) =>
    JSON.stringify({
      type: "output.accepted",
      stage: "implement",
      payload: { outputs },
    }),
  );
  writeFileSync(log, `${events.join("\n")}\n`);
  if (process.platform === "win32")
    writeFileSync(join(dir, "ofs.cmd"), `@type "${log}"\r\n`);
  else
    writeFileSync(join(dir, "ofs"), `#!/bin/sh\ncat '${log}'\n`, {
      mode: 0o755,
    });
  const file = join(dir, "outputs.json");
  const ran = spawnSync(process.execPath, [script("record.mjs")], {
    cwd,
    encoding: "utf8",
    env: {
      ...process.env,
      PATH: `${dir}${delimiter}${process.env["PATH"] ?? ""}`,
      OFS_TASK_ID: "t-walked",
      OFS_TASK_BASE: base,
      OFS_OUTPUTS_FILE: file,
      ...env,
    },
  });
  const document = join(cwd, "test-output/walkthrough.html");
  return {
    code: ran.status,
    said: ran.stdout + ran.stderr,
    outputs: Recorded.parse(JSON.parse(readFileSync(file, "utf8"))),
    document: existsSync(document) ? readFileSync(document, "utf8") : undefined,
  };
}

/** Runs the look at the changed files; gives its exit code and its outputs. */
export function pagesChanged(cwd: string, dir: string, base: string) {
  const file = join(dir, "pages.json");
  const ran = spawnSync(process.execPath, [script("pages.mjs")], {
    cwd,
    encoding: "utf8",
    env: { ...process.env, OFS_TASK_BASE: base, OFS_OUTPUTS_FILE: file },
  });
  const outputs: unknown = JSON.parse(readFileSync(file, "utf8"));
  return { code: ran.status, said: ran.stdout + ran.stderr, outputs };
}
