import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { isSeq, parseDocument, stringify, type Document } from "yaml";
import type { JsonObject } from "../model/types.js";
import type { Candidate } from "./candidate.js";
import { MeasureError } from "./scorers.js";
import { git } from "./trial-git.js";

/** Writes a candidate into a suite's folder: the exam's files, the task's file, its line in the suite. */

const MANIFEST = "suite.yaml";
/**
 * In the suite's folder: what a write is about to put in place. The loader reads no name that
 * starts with a dot.
 */
const PREPARED = ".adding";
/** Among the prepared files: the manifest as it was, while it is away. */
const BEFORE = "before.yaml";

function foldersIn(benchmarks: string): string[] {
  if (!existsSync(benchmarks)) return [];
  return readdirSync(benchmarks, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .toSorted();
}

interface SuiteFile {
  dir: string;
  /** The manifest as it is written, comments and all. */
  doc: Document;
}

/** The suite's manifest in the factory's folder. Throws for a suite that is not there. */
function suiteFile(root: string, suite: string): SuiteFile {
  const benchmarks = join(root, "benchmarks");
  const folders = foldersIn(benchmarks);
  for (const name of folders) takeBack(join(benchmarks, name));
  const known = folders.filter((name) =>
    existsSync(join(benchmarks, name, MANIFEST)),
  );
  if (!known.includes(suite))
    throw new MeasureError(
      `no benchmark suite ${JSON.stringify(suite)}${known.length === 0 ? "; the factory has none: write benchmarks/<suite>/suite.yaml first" : `; suites: ${known.join(", ")}`}`,
    );
  const dir = join(benchmarks, suite);
  const doc = parseDocument(readFileSync(join(dir, MANIFEST), "utf8"));
  if (doc.errors.length > 0)
    throw new MeasureError(`benchmarks/${suite}/suite.yaml cannot be read`);
  return { dir, doc };
}

/** The suite's manifest with the task in its list. Throws when it is there already. */
function withTask(root: string, suite: string, slug: string): SuiteFile {
  const { dir, doc } = suiteFile(root, suite);
  const listed = doc.get("tasks");
  const slugs = isSeq(listed) ? listed.toJSON() : [];
  if (Array.isArray(slugs) && slugs.includes(slug))
    throw new MeasureError(
      `task ${slug} is in suite ${suite} already: edit benchmarks/${suite}/tasks/${slug}.yaml, or take it out of the suite first`,
    );
  if (isSeq(listed)) listed.add(doc.createNode(slug));
  else doc.set("tasks", [slug]);
  return { dir, doc };
}

/** Writes the exam's files out of git, through an index of its own. */
async function writeExam(
  { checkout, commit, exam }: Pick<Candidate, "checkout" | "commit" | "exam">,
  folder: string,
): Promise<void> {
  const holder = mkdtempSync(`${folder}.`);
  try {
    const env = { GIT_INDEX_FILE: join(holder, "index") };
    const plain = ["-c", "core.autocrlf=false", "-c", "core.splitIndex=false"];
    await git(checkout, [...plain, "read-tree", commit], { env });
    await git(
      checkout,
      [
        ...plain,
        "checkout-index",
        "--quiet",
        `--prefix=${join(holder, "files")}/`,
        "-z",
        "--stdin",
      ],
      { env, input: `${exam.join("\0")}\0` },
    );
    rmSync(folder, { recursive: true, force: true });
    renameSync(join(holder, "files"), folder);
  } finally {
    rmSync(holder, { recursive: true, force: true });
  }
}

const yaml = (data: JsonObject): string => stringify(data, { lineWidth: 0 });

/**
 * The steps that put the task's file and the manifest that names it in place. One without the other
 * is an error that stops every task of the factory, and no single step writes both. So the manifest
 * is away in between: a suite without one is ignored with a warning, and the factory stays valid
 * after each step.
 */
export function placingSteps(
  dir: string,
  slug: string,
  { task, manifest }: { task: string; manifest: string },
): (() => void)[] {
  const prepared = join(dir, PREPARED);
  const file = join("tasks", `${slug}.yaml`);
  return [
    () => mkdirSync(join(dir, "tasks"), { recursive: true }),
    () => mkdirSync(join(prepared, "tasks"), { recursive: true }),
    () => writeFileSync(join(prepared, file), task),
    () => writeFileSync(join(prepared, MANIFEST), manifest),
    () => renameSync(join(dir, MANIFEST), join(prepared, BEFORE)),
    // Copied, not moved: `takeBack` knows by the prepared file which one to take out again.
    () => copyFileSync(join(prepared, file), join(dir, file)),
    () => renameSync(join(prepared, MANIFEST), join(dir, MANIFEST)),
    () => rmSync(prepared, { recursive: true, force: true }),
  ];
}

/** Takes back what stopped `placingSteps` left: with the manifest still away, the suite is as before. */
function takeBack(dir: string): void {
  const prepared = join(dir, PREPARED);
  const before = join(prepared, BEFORE);
  if (!existsSync(join(dir, MANIFEST)) && existsSync(before)) {
    for (const name of readdirSync(join(prepared, "tasks")))
      rmSync(join(dir, "tasks", name), { force: true });
    renameSync(before, join(dir, MANIFEST));
  }
  rmSync(prepared, { recursive: true, force: true });
}

/**
 * Writes the candidate and gives the path of its file, from the factory's folder. `finish` adds what
 * is only known once the exam's files are written. The task's file and its line in the suite come
 * last. Stopped at any point, a write leaves the factory valid; the next one takes back what is
 * there of it and starts anew.
 */
export async function writeCandidate(
  root: string,
  suite: string,
  candidate: Candidate,
  finish: (examFolder: string) => Promise<JsonObject>,
): Promise<string> {
  const { slug } = candidate;
  const { dir } = withTask(root, suite, slug);
  mkdirSync(join(dir, "exams"), { recursive: true });
  const folder = join(dir, "exams", slug);
  await writeExam(candidate, folder);
  const task = yaml(await finish(folder));
  // Read again: another candidate may have come into the suite meanwhile.
  const { doc } = withTask(root, suite, slug);
  const manifest = doc.toString({ lineWidth: 0 });
  for (const step of placingSteps(dir, slug, { task, manifest })) step();
  return `benchmarks/${suite}/tasks/${slug}.yaml`;
}
