/**
 * What git says of the branches queued tasks land on: which tickets their commits name, and which of
 * the paths a request names changed since the commit it was written at (`rests.ts` says what follows).
 * Nothing is fetched. Git is asked again only when a branch has another commit or a task other details.
 */
import type { Store } from "../exec/store.js";
import { git, gitStream } from "../registry/git.js";
import { readRef } from "../registry/git-files.js";
import { AtCommit } from "../ui/server/plans/at-commit.js";
import {
  byLine,
  commitIn,
  HEAD_FORMAT,
  type Landed,
  readLanded,
} from "../ui/server/plans/landed.js";
import { OFFLINE } from "../ui/server/plans/read.js";
import type { ChangedPath, Moved, Target } from "./facts.js";
import { fieldsOf, needsDetails, queueOf } from "./model.js";

/** What landed on the default branch, and where that was read. */
export interface AtTip {
  /** Absent when the factory lies in no repository. */
  folder?: string | undefined;
  /** Absent when the checkout has no copy of the branch. */
  tip?: string | undefined;
  landed: Landed;
}

// ---------------------------------------------------------------------------
// The paths a text names
// ---------------------------------------------------------------------------

const LONGEST = 300;

/**
 * What may be a path of the repository in a text; whether it is one, git says. A word with neither a
 * slash nor an ending is none: `test` in a sentence is no folder.
 */
export function pathsIn(text: string): string[] {
  const found = new Set<string>();
  // Whole, for a folder like `[id]`, and in pieces, for `[words](docs/a.md#part)` and `a.ts:12`.
  for (const word of text.split(/[\s"'`<>|,;]+/u))
    for (const piece of [word, ...word.split(/[()[\]{}#:*]+/u)]) {
      const named = piece.replace(/^(?:\.\/)+/, "").replace(/[.!?]+$/, "");
      const path = named.replace(/\/+$/, "");
      const isPath =
        (named.includes("/") || /\.\w+$/.test(named)) &&
        path.length <= LONGEST &&
        !path.split("/").some((part) => part === "" || part === "..");
      if (isPath) found.add(path);
    }
  return [...found];
}

// ---------------------------------------------------------------------------
// What changed
// ---------------------------------------------------------------------------

/** Commits of a branch, the newest first, and which of them changed each file and each folder. */
interface Walk {
  commits: { commit: string; subject: string }[];
  /** The places in `commits`, by the path. */
  touched: Map<string, number[]>;
}

/** Reads back from the newest of `range` until each of `until` was met; undefined when git cannot. */
async function walk(
  folder: string,
  range: string,
  until: ReadonlySet<string>,
): Promise<Walk | undefined> {
  const { commits, touched }: Walk = { commits: [], touched: new Map() };
  const left = new Set(until);
  const isDone = () => until.size > 0 && left.size === 0;
  const touch = (path: string) => {
    const at = commits.length - 1;
    const places = touched.get(path) ?? [];
    if (places.at(-1) !== at) places.push(at);
    touched.set(path, places);
  };
  const take = (line: string) => {
    // What the last commit asked for changed is no change since it.
    if (isDone() || line === "") return;
    const begun = commitIn(line);
    if (begun !== undefined) {
      left.delete(begun.commit);
      commits.push({ commit: begun.commit, subject: begun.subject });
      return;
    }
    const parts = line.split("/");
    for (const at of parts.keys()) touch(parts.slice(0, at + 1).join("/"));
  };
  const lines = byLine(take);
  const args = [
    "-c",
    "core.quotePath=false",
    "log",
    // A merge is the landing of all it brought.
    "--first-parent",
    "-m",
    "--name-only",
    // Else a file that was moved has only its new name.
    "--no-renames",
    "--no-color",
    "--no-show-signature",
    "--encoding=UTF-8",
    `--format=${HEAD_FORMAT}%s`,
    range,
    "--",
  ];
  const onData = (chunk: Buffer) => lines(chunk) && !isDone();
  const code = await gitStream(folder, args, { input: "", onData }, OFFLINE);
  return code === 0 || isDone() ? { commits, touched } : undefined;
}

/** Which of these were there, each a `<commit>:<path>`. */
async function thereOf(
  folder: string,
  asked: readonly string[],
): Promise<ReadonlySet<string>> {
  if (asked.length === 0) return new Set();
  const lines: string[] = [];
  const io = {
    input: asked.map((one) => `${one}\n`).join(""),
    onData: byLine((line) => lines.push(line)),
  };
  await gitStream(folder, ["cat-file", "--batch-check"], io, OFFLINE);
  return new Set(
    asked.filter((_, at) => / (?:blob|tree) \d+$/.test(lines[at] ?? "")),
  );
}

/** A task whose details rest on a commit, with what its request may name. */
interface Resting {
  key: string;
  branch: string | null;
  since: string;
  paths: string[];
}

/** The paths that commits before the place `end` of the walk changed. */
const changedIn = (
  { commits, touched }: Walk,
  paths: readonly string[],
  end: number,
): ChangedPath[] =>
  paths.flatMap((path) => {
    const at = (touched.get(path) ?? []).filter((one) => one < end);
    const newest = commits[at[0] ?? -1];
    return newest === undefined
      ? []
      : [{ path, ...newest, more: at.length - 1 }];
  });

/** What changed on one branch of what these tasks name, by their keys. */
async function movedOn(
  folder: string,
  tip: string,
  tasks: readonly Resting[],
): Promise<[string, Moved][]> {
  const old = tasks.filter(
    ({ since, paths }) => since !== tip && paths.length > 0,
  );
  if (old.length === 0) return [];
  const all = await walk(folder, tip, new Set(old.map(({ since }) => since)));
  const places = new Map(all?.commits.map(({ commit }, at) => [commit, at]));
  /** From a commit that is not on the way of the branch itself, such as one that was merged into it. */
  const beside = new Map<string, Walk | undefined>();
  const found: { key: string; since: string; paths?: ChangedPath[] }[] = [];
  for (const { key, since, paths } of old) {
    const end = places.get(since);
    if (end === undefined && !beside.has(since))
      beside.set(since, await walk(folder, `${since}..${tip}`, new Set()));
    const of = end === undefined ? beside.get(since) : all;
    found.push({
      key,
      since,
      ...(of && { paths: changedIn(of, paths, end ?? Infinity) }),
    });
  }
  const asked = found.flatMap(({ since, paths = [] }) =>
    paths.map(({ path }) => `${since}:${path}`),
  );
  const there = await thereOf(folder, [...new Set(asked)]);
  return found.flatMap(({ key, since, paths }): [string, Moved][] => {
    if (paths === undefined) return [[key, { since, paths: "unread" }]];
    const left = paths.filter(({ path }) => there.has(`${since}:${path}`));
    return left.length === 0 ? [] : [[key, { since, paths: left }]];
  });
}

// ---------------------------------------------------------------------------
// The reader
// ---------------------------------------------------------------------------

/** The commit the checkout's copy of the remote's branch is at. */
async function tipOf(
  folder: string,
  branch: string,
): Promise<string | undefined> {
  const ref = `refs/remotes/origin/${branch}`;
  const known = readRef(folder, ref);
  if (known !== undefined) return known.id;
  const args = ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`];
  const { code, stdout } = await git(folder, args, 15_000, OFFLINE);
  return code === 0 ? stdout.trim() : undefined;
}

/** What the tasks of a queue ask of git, for as long as its version stands. */
interface Asking {
  version: number;
  branches: Set<string>;
  resting: Resting[];
}

function askingOf(store: Store | undefined, version: number): Asking {
  const asking: Asking = { version, branches: new Set(), resting: [] };
  const { tasks } = queueOf(fieldsOf(store?.queue.fields() ?? []));
  for (const [key, task] of tasks) {
    const { state, branch, rests, request } = task;
    if (state === "landed" || state === "dropped") continue;
    if (branch !== null) asking.branches.add(branch);
    const since = rests?.commit ?? null;
    if (state === "queued" && since !== null && !needsDetails(task))
      asking.resting.push({ key, branch, since, paths: pathsIn(request) });
  }
  return asking;
}

type Targets = Map<string | null, Target>;
type AllMoved = Map<string, Moved>;

/** Keeps what it read for one factory, so that a reading after which nothing changed starts no git. */
export class MovedReader {
  private asking: Asking | undefined;
  private readonly landed = new Map<string, AtCommit<Landed>>();
  private readonly byVersion = new AtCommit<AllMoved>();
  private readonly byTasks = new AtCommit<AllMoved>();

  /** Throws when git cannot say what landed on a branch. */
  async read(
    at: AtTip,
    store: Store | undefined,
  ): Promise<{ targets: Targets; moved: AllMoved }> {
    const targets = await this.targets(at, store);
    const { folder } = at;
    if (folder === undefined || targets.size === 0)
      return { targets, moved: new Map() };
    const { version, resting } = this.askingNow(store);
    const tips = JSON.stringify(
      [...targets].map(([branch, { tip }]) => [branch, tip]),
    );
    const moved = await this.byVersion.get(`${version} ${tips}`, () =>
      // A move or a pause gives the queue another version, and changes nothing of this.
      this.byTasks.get(`${tips} ${JSON.stringify(resting)}`, async () => {
        const all: AllMoved = new Map();
        for (const [branch, { tip }] of targets) {
          const own = resting.filter((task) => task.branch === branch);
          for (const [key, one] of await movedOn(folder, tip, own))
            all.set(key, one);
        }
        return all;
      }),
    );
    return { targets, moved };
  }

  /** The branches the tasks that are left land on, and `more`, as far as the checkout has them. */
  async targets(
    { folder, tip, landed }: AtTip,
    store: Store | undefined,
    more?: string,
  ): Promise<Targets> {
    const targets: Targets = new Map();
    if (folder === undefined) return targets;
    if (tip !== undefined) targets.set(null, { tip, named: landed.named });
    const branches = new Set(this.askingNow(store).branches);
    if (more !== undefined && more !== "") branches.add(more);
    for (const branch of branches) {
      const own = await tipOf(folder, branch);
      if (own === undefined) continue;
      const kept = this.landed.get(branch) ?? new AtCommit<Landed>();
      this.landed.set(branch, kept);
      const { named } =
        own === tip
          ? landed
          : await kept.get(own, () => readLanded(folder, own));
      targets.set(branch, { tip: own, named });
    }
    return targets;
  }

  private askingNow(store: Store | undefined): Asking {
    const version = store?.queue.version() ?? 0;
    if (this.asking?.version !== version)
      this.asking = askingOf(store, version);
    return this.asking;
  }
}
