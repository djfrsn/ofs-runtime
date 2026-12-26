/**
 * The plans a person keeps as files: `plans/*.yaml` on the branch `plans` of the factory's
 * repository, and beside that folder the order of work (`order.ts`), read from the checkout's copy of
 * the remote's branch. Nothing is fetched and nothing is checked out.
 */
import { z } from "zod";
import { git, UNTRANSLATED } from "../../../registry/git.js";
import { readRef } from "../../../registry/git-files.js";
import { setIf } from "../api/lenient-fields.js";
import { list, mappingIn, text } from "./mapping.js";
import { type Order, ORDER_FILE, orderIn } from "./order.js";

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

/** The commits a plan and the state of its tasks are read at. */
export interface Tips {
  /** The tip of the branch `plans`; absent when the repository has none. */
  plans?: string;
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
  }
  return ids;
}

async function byGit(folder: string): Promise<Map<string, string>> {
  const format = "--format=%(refname) %(objectname)";
  const args = ["for-each-ref", format, PLANS_REF, ...DEFAULT_REFS];
  const { code, stdout, stderr } = await git(folder, args, TIMEOUT_MS, {
    ...OFFLINE,
    ...UNTRANSLATED,
  });
  // A folder in no repository has no branches. Any other refusal is one to tell of.
  if (code !== 0 && !stderr.includes("not a git repository"))
    throw new Error("git could not list the branches");
  const ids = new Map<string, string>();
  for (const line of stdout.split("\n")) {
    const [ref = "", id] = line.split(" ");
    if (id !== undefined) ids.set(ref, id);
  }
  return ids;
}

/** Both are absent when there is no repository. `asked`: git had to be started for it. */
export async function readTips(
  folder: string,
): Promise<{ tips: Tips; asked: boolean }> {
  const known = inFiles(folder);
  const ids = known ?? (await byGit(folder));
  const asked = known === undefined;
  const tips: Tips = {};
  setIf(tips, "plans", ids.get(PLANS_REF));
  const landed = DEFAULT_REFS.find((ref) => ids.has(ref));
  if (landed !== undefined) setIf(tips, "landed", ids.get(landed));
  return { tips, asked };
}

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
  /** Absent where no order is written. */
  order?: Order;
}

type Found = { plan: Plan } | { reason: string };

function planIn(file: string, content: string): Found {
  const read = mappingIn(file, content);
  if ("reason" in read) return read;
  const found = PlanFile.safeParse(read.data);
  if (found.success) return { plan: { file, ...found.data } };
  const [issue] = found.error.issues;
  return { reason: `${issue?.path.join(".")}: ${issue?.message}` };
}

/** Why a file is not read that is there: git may give it the next time. */
const NOT_GIVEN = "git could not read it";

/** Whether git gave every file, so that reading the same commit again would find no more. */
export function gaveAll({ unread, order }: PlanFiles): boolean {
  const problem =
    order !== undefined && "problem" in order ? [order.problem] : [];
  return [...unread, ...problem].every(({ reason }) => reason !== NOT_GIVEN);
}

/** One entry of `git ls-tree`: a file, or anything else that has such a name. */
const ENTRY =
  /^(?<mode>\d+) \w+ (?<id>[0-9a-f]+)\t(?:plans\/(?<plan>.+\.yaml)|next\.yaml)$/s;

async function contentOf(
  folder: string,
  { mode, id = "" }: Record<string, string | undefined>,
): Promise<{ content: string } | { reason: string }> {
  // A link or a folder has another mode.
  if (mode?.startsWith("100") !== true) return { reason: "it is not a file" };
  // A file over what `git` holds at most ends the read with an error.
  const blob = await git(
    folder,
    ["cat-file", "blob", id],
    TIMEOUT_MS,
    OFFLINE,
  ).catch(() => undefined);
  return blob?.code === 0 ? { content: blob.stdout } : { reason: NOT_GIVEN };
}

/** Every plan at a commit, in the order of the files' names, and the order of work. */
export async function readPlans(
  folder: string,
  commit: string,
): Promise<PlanFiles> {
  // The factory's folder may be below the top, and git lists from the folder it is run in.
  const args = ["ls-tree", "-z", "--full-tree", commit, "plans/", ORDER_FILE];
  const tree = await git(folder, args, TIMEOUT_MS, OFFLINE);
  if (tree.code !== 0) throw new Error("git could not list the plans");
  const entries = tree.stdout.split("\0").flatMap((entry) => {
    const found = ENTRY.exec(entry)?.groups;
    return found === undefined ? [] : [found];
  });
  const files = await Promise.all(
    entries.map(async (entry) => ({
      file: entry["plan"],
      read: await contentOf(folder, entry),
    })),
  );
  const out: PlanFiles = { plans: [], unread: [] };
  for (const { file, read } of files) {
    if (file === undefined) continue;
    const found = "content" in read ? planIn(file, read.content) : read;
    if ("plan" in found) out.plans.push(found.plan);
    else out.unread.push({ file, reason: found.reason });
  }
  const order = files.find(({ file }) => file === undefined)?.read;
  if (order === undefined) return out;
  const keys = out.plans.flatMap(({ groups }) =>
    groups.flatMap(({ tasks }) => tasks.map(({ key }) => key)),
  );
  out.order =
    "content" in order
      ? orderIn(order.content, new Set(keys), out.unread.length === 0)
      : { problem: { file: ORDER_FILE, ...order } };
  return out;
}
