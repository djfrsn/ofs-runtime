/**
 * The plans a person keeps as files: `plans/*.yaml` on the branch `plans` of the factory's
 * repository, read from the checkout's copy of the remote's branch. Nothing is fetched and nothing is
 * checked out.
 */
import { z } from "zod";
import { parseYamlMapping } from "../../../load/yaml.js";
import type { Diagnostic } from "../../../model/types.js";
import { git } from "../../../registry/git.js";
import { readRef } from "../../../registry/git-files.js";
import { setIf } from "../api/lenient-fields.js";

const PLANS_REF = "refs/remotes/origin/plans";
/** The remote's default branch: what the checkout says it is, else the two usual names. */
const DEFAULT_REFS = [
  "refs/remotes/origin/HEAD",
  "refs/remotes/origin/main",
  "refs/remotes/origin/master",
];

/** An object that is missing is not fetched: a fetch starts programs. */
export const OFFLINE = {
  GIT_NO_LAZY_FETCH: "1",
  GIT_OPTIONAL_LOCKS: "0",
};
const TIMEOUT_MS = 15_000;
/** The most characters of one file. */
const MOST = 256 * 1024;

/** The commits a plan and the state of its tasks are read at. */
interface Tips {
  plans: string;
  /** The tip of the default branch; absent when the checkout has no copy of it. */
  landed?: string;
}

/** What the refs name, by git's files; undefined when only git can read them. */
function inFiles(folder: string): Map<string, string> | undefined {
  const ids = new Map<string, string>();
  for (const ref of [PLANS_REF, ...DEFAULT_REFS]) {
    const known = readRef(folder, ref);
    if (known === undefined) return undefined;
    if (known.id !== undefined) ids.set(ref, known.id);
    else if (ref === PLANS_REF) break;
  }
  return ids;
}

async function byGit(folder: string): Promise<Map<string, string>> {
  const format = "--format=%(refname) %(objectname)";
  const args = ["for-each-ref", format, PLANS_REF, ...DEFAULT_REFS];
  const { code, stdout } = await git(folder, args, TIMEOUT_MS, OFFLINE);
  // 128: the folder is in no repository.
  if (code !== 0 && code !== 128)
    throw new Error("git could not list the branches");
  const ids = new Map<string, string>();
  for (const line of stdout.split("\n")) {
    const [ref = "", id] = line.split(" ");
    if (id !== undefined) ids.set(ref, id);
  }
  return ids;
}

/**
 * `tips` is absent when the repository has no branch `plans`, or there is no repository. `asked`:
 * git had to be started for it.
 */
export async function readTips(
  folder: string,
): Promise<{ tips?: Tips; asked: boolean }> {
  const known = inFiles(folder);
  const ids = known ?? (await byGit(folder));
  const asked = known === undefined;
  const plans = ids.get(PLANS_REF);
  if (plans === undefined) return { asked };
  const tips: Tips = { plans };
  const landed = DEFAULT_REFS.find((ref) => ids.has(ref));
  if (landed !== undefined) setIf(tips, "landed", ids.get(landed));
  return { tips, asked };
}

/** A list that a person may have left empty, or out. */
const list = <T extends z.ZodType>(item: T) =>
  z
    .array(item)
    .nullish()
    .transform((found) => found ?? []);
const text = z.string().nullish();
const mark = z
  .boolean()
  .nullish()
  .transform((found) => found === true);

const PlanFile = z.object({
  plan: z.string(),
  goal: z.string(),
  paused: z.union([z.string(), z.boolean()]).nullish(),
  groups: list(
    z.object({
      group: z.string(),
      title: text,
      tasks: list(
        z.object({
          key: z.string(),
          title: z.string(),
          after: list(z.string()),
          landed: list(z.int().positive()),
          by: text,
          done: mark,
          dropped: mark,
          note: text,
        }),
      ),
    }),
  ),
  releases: list(
    z.object({
      needs: list(z.string()),
      when: text,
      raises: text,
      released: text,
    }),
  ),
});

export type Plan = z.infer<typeof PlanFile> & { file: string };
export type PlannedTask = Plan["groups"][number]["tasks"][number];

export interface PlanFiles {
  plans: Plan[];
  unread: { file: string; reason: string }[];
}

type Found = { plan: Plan } | { reason: string };

function planIn(file: string, content: string): Found {
  if (content.length > MOST) return { reason: "it is too large" };
  const problems: Diagnostic[] = [];
  const options = { file, emptyIsObject: false };
  const data = parseYamlMapping(content, options, problems);
  if (data === undefined)
    return {
      reason:
        problems.find(({ severity }) => severity === "error")?.message ??
        "it is not a YAML mapping",
    };
  const found = PlanFile.safeParse(data);
  if (found.success) return { plan: { file, ...found.data } };
  const [issue] = found.error.issues;
  return { reason: `${issue?.path.join(".")}: ${issue?.message}` };
}

/** One entry of `git ls-tree`: a file, or anything else that has such a name. */
const ENTRY = /^(?<mode>\d+) \w+ (?<id>[0-9a-f]+)\tplans\/(?<file>.+\.yaml)$/s;

async function readFile(
  folder: string,
  entry: string,
): Promise<Found & { file: string }> {
  const { mode, id = "", file = "" } = ENTRY.exec(entry)?.groups ?? {};
  // A link or a folder has another mode.
  if (mode?.startsWith("100") !== true)
    return { file, reason: "it is not a file" };
  // A file over what `git` holds at most ends the read with an error.
  const blob = await git(
    folder,
    ["cat-file", "blob", id],
    TIMEOUT_MS,
    OFFLINE,
  ).catch(() => undefined);
  return {
    file,
    ...(blob?.code === 0
      ? planIn(file, blob.stdout)
      : { reason: "git could not read it" }),
  };
}

/** Every plan at a commit, in the order of the files' names. */
export async function readPlans(
  folder: string,
  commit: string,
): Promise<PlanFiles> {
  // The factory's folder may be below the top, and git lists from the folder it is run in.
  const args = ["ls-tree", "-z", "--full-tree", commit, "plans/"];
  const tree = await git(folder, args, TIMEOUT_MS, OFFLINE);
  if (tree.code !== 0) throw new Error("git could not list the plans");
  const entries = tree.stdout.split("\0").filter((entry) => ENTRY.test(entry));
  const files = await Promise.all(
    entries.map((entry) => readFile(folder, entry)),
  );
  const out: PlanFiles = { plans: [], unread: [] };
  for (const found of files)
    if ("plan" in found) out.plans.push(found.plan);
    else out.unread.push({ file: found.file, reason: found.reason });
  return out;
}
