/**
 * The reviewer catch-rate benchmark's suite: cases (`cases.yaml`) and reviewer configurations
 * (`configs.yaml`) in one directory, and the fixture repository the cases' SHAs come from.
 */
import { execFile } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { z } from "zod";
import { git } from "../../registry/git.js";

const SHA = z
  .string()
  .regex(/^[0-9a-f]{40}$/, "must be a full 40-character commit SHA");
const ID = z
  .string()
  .regex(
    /^[A-Za-z0-9][A-Za-z0-9_.-]*$/,
    "must be letters, digits, dots, dashes or underscores",
  );

/** A range of lines: the first and the last. */
export const LINES = z
  .tuple([z.number().int().min(1), z.number().int().min(1)])
  .refine(([a, b]) => a <= b, "the first line must not be after the last");

const bugSchema = z.strictObject({
  file: z.string().min(1),
  lines: LINES,
  description: z.string().min(1),
});

const caseSchema = z.strictObject({
  id: ID,
  before: SHA,
  after: SHA,
  request: z.string().min(1),
  bug: bugSchema.optional(),
  /** Acceptance criteria given with the request, one statement each (`AC1`, `AC2`, ...). */
  criteria: z.array(z.string().min(1)).min(1).optional(),
  /** A later review: the commit the previous review saw; the repair is the diff from it to `after`. */
  repairFrom: SHA.optional(),
  /** A later review: the results of the earlier reviews, oldest first (`case.ts`). */
  earlier: z.array(z.unknown()).min(1).optional(),
});

const casesFileSchema = z.strictObject({
  repository: z.strictObject({ generator: z.string().min(1), base: SHA }),
  tolerance: z.number().int().min(0).default(3),
  cases: z.array(caseSchema).min(1),
});

const configSchema = z.strictObject({
  name: ID,
  adapter: z.string().min(1),
  model: z.string().min(1),
  reasoningLevel: z.string().min(1).optional(),
});

const configsFileSchema = z.strictObject({
  configs: z.array(configSchema).min(1),
});

export type BenchCase = z.output<typeof caseSchema>;
export type ReviewerConfig = z.output<typeof configSchema>;

export interface ReviewerSuite {
  dir: string;
  /** Absolute path of the script that builds the fixture repository. */
  generator: string;
  base: string;
  /** Lines of slack on each side of a planted bug's range. */
  tolerance: number;
  cases: BenchCase[];
  configs: ReviewerConfig[];
}

/** The suite shipped with the package: `examples/bench/reviewers`. */
export function defaultSuiteDir(): string {
  return fileURLToPath(
    new URL("../../../examples/bench/reviewers", import.meta.url),
  );
}

/** What `file` holds, as the schema reads it; the error names every problem. */
export function checked<S extends z.ZodType>(
  file: string,
  schema: S,
  value: unknown,
): z.output<S> {
  const result = schema.safeParse(value);
  if (!result.success) {
    const issues = result.error.issues
      .map((i) => `  ${i.path.join(".") || "(root)"}: ${i.message}`)
      .join("\n");
    throw new Error(`${file} is invalid:\n${issues}`);
  }
  return result.data;
}

function readYaml<S extends z.ZodType>(file: string, schema: S): z.output<S> {
  if (!existsSync(file)) throw new Error(`${file} does not exist`);
  return checked(file, schema, parse(readFileSync(file, "utf8")));
}

export function unique(ids: string[], what: string, file: string): void {
  const seen = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) throw new Error(`${file}: ${what} ${id} is listed twice`);
    seen.add(id);
  }
}

export function loadReviewerSuite(dir: string): ReviewerSuite {
  const root = resolve(dir);
  const casesFile = join(root, "cases.yaml");
  const configsFile = join(root, "configs.yaml");
  const cases = readYaml(casesFile, casesFileSchema);
  const configs = readYaml(configsFile, configsFileSchema);
  unique(
    cases.cases.map((c) => c.id),
    "case",
    casesFile,
  );
  unique(
    configs.configs.map((c) => c.name),
    "config",
    configsFile,
  );
  return {
    dir: root,
    generator: resolve(dirname(casesFile), cases.repository.generator),
    base: cases.repository.base,
    tolerance: cases.tolerance,
    cases: cases.cases,
    configs: configs.configs,
  };
}

/** Keeps the named items, in the order given; an unknown name is an error. */
export function pick<T>(
  items: readonly T[],
  names: readonly string[],
  key: (t: T) => string,
  what: string,
): T[] {
  if (names.length === 0) return [...items];
  return names.map((name) => {
    const found = items.find((t) => key(t) === name);
    if (!found)
      throw new Error(
        `no ${what} ${name} (known: ${items.map(key).join(", ")})`,
      );
    return found;
  });
}

/**
 * Builds the fixture repository in `dir` (empty or missing) with the suite's generator, and checks
 * that every SHA the suite pins exists in it: a generator that no longer reproduces them fails here.
 */
export async function buildSuiteRepo(
  suite: ReviewerSuite,
  dir: string,
): Promise<void> {
  await new Promise<void>((done, fail) => {
    execFile(
      process.execPath,
      [suite.generator, dir],
      { timeout: 120_000 },
      (error, _stdout, stderr) => {
        if (error)
          fail(
            new Error(
              `the fixture generator failed: ${stderr.trim() || error.message}`,
            ),
          );
        else done();
      },
    );
  });
  await checkSuiteRepo(suite, dir);
}

/** Every pinned SHA is a commit of the repository in `dir`. */
export async function checkSuiteRepo(
  suite: ReviewerSuite,
  dir: string,
): Promise<void> {
  const shas = [
    suite.base,
    ...suite.cases.flatMap((c) => [
      c.before,
      c.after,
      ...(c.repairFrom === undefined ? [] : [c.repairFrom]),
    ]),
  ];
  const missing: string[] = [];
  for (const sha of shas) {
    const r = await git(dir, ["cat-file", "-e", `${sha}^{commit}`]);
    if (r.code !== 0) missing.push(sha);
  }
  if (missing.length > 0)
    throw new Error(
      `the fixture repository does not hold the pinned commits ${missing.map((s) => s.slice(0, 12)).join(", ")}`,
    );
}
