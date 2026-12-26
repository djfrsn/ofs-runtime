// Which repair of main mends a failed test when several name it (docs/delivery.md, "One failing test
// gets one repair"). `mend.mjs` asks here before the work on a repair starts.
//
// A repair waits for another one only when that one names every test that failed in its own run; else it
// mends all of them itself. Every repair keeps a small file in the git folder of its worktree
// (`mend.mjs`). This reads the files of the other repairs of the same checkout, and writes none of
// them. Of that file it uses
//
//   task             whose it is; a file without it, from before this rule, names nothing
//   failures, first  what failed: decided, or as the first attempt had it
//   works            whether it is at work on them; false while it waits
//   repairs          the commits of its repairs that landed
//   since            when it began to wait, `at`, and how many `landings` of its own it had then
//   waited           the repairs it waited for: `{ task, how }`, `how` once the wait has ended
//
// It waits for a repair at work, or for one in front of it among those that are not: the one with the
// fewest repairs that landed, then the older task. That line is the same for all
// of them, so two never wait for each other. After two hours it waits no longer and goes on itself. They look one after another, under a lock.
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { landingPaths, releaseSlot, takeSlot, within } from "./direct.mjs";
import { failuresOf, mainRunsPath, namesOf, passed, runsAt, showsGone, tested } from "./runs.mjs";

export const STATE_FILE = "ofs-mend.json";
/** After this long a lock counts as left behind, also when a process has its holder's id. */
const LOCK_MS = 5 * 60_000;
/**
 * How long a repair waits for others in all, until one of its own has landed: well inside the time of
 * the stage `mend`, which would fail the task.
 */
const WAIT_HOURS = 2;
const WAIT_MS = WAIT_HOURS * 3600_000;
const ENDED = new Set(["completed", "failed", "cancelled"]);

/** What the other repairs of this checkout keep, each with its `task`. */
function peersOf(paths, task) {
  const folder = join(dirname(paths.dir), "worktrees");
  let names = [];
  try {
    names = readdirSync(folder);
  } catch {
    // No worktree beside this one.
  }
  return names.flatMap((name) => {
    try {
      const state = JSON.parse(readFileSync(join(folder, name, STATE_FILE), "utf8"));
      return typeof state.task === "string" && state.task !== task ? [state] : [];
    } catch {
      return [];
    }
  });
}

/** The tasks of this task's factory by id, as the runtime lists them; nothing when it did not say. */
function tasksOf(task) {
  const said = spawnSync("ofs tasks --json", {
    shell: true,
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
    timeout: 60_000,
  });
  try {
    const all = JSON.parse(said.stdout);
    const own = all.find(({ id }) => id === task).factory.id;
    return new Map(all.filter(({ factory }) => factory.id === own).map((one) => [one.id, one]));
  } catch {
    return undefined;
  }
}

/**
 * Whether a repair names every one of these failures: tests of the same file and the same name, on any
 * system. A step that failed and is no test is named by nobody else.
 */
const covers = ({ failures, first = [] }, wanted) =>
  wanted.every(
    ({ file, name }) =>
      file !== undefined &&
      (failures ?? first).some((one) => one.file !== undefined && one.name === name),
  );

const landings = ({ repairs = [] }) => repairs.length;

/** The order of repairs that are not at work: which of two is in front. */
const inFront = (a, b) =>
  landings(a) - landings(b) ||
  Date.parse(a.createdAt) - Date.parse(b.createdAt) ||
  (a.task < b.task ? -1 : 1);

/** Whether `landed`, the repair of a task that has ended, still has to show on main if it helped. */
function untested(landed, failures, tip, runs) {
  if (landed === undefined || !within(landed, tip)) return false;
  for (const run of runs().filter(tested)) {
    if (!within(landed, run.head_sha)) return true;
    const failed = passed(run) ? [] : failuresOf(run);
    const keys = new Set(failed.map(({ key }) => key));
    if (failures.some(({ key }) => keys.has(key))) return false;
    if (failures.every((failure) => showsGone(failed, failure))) return false;
  }
  return true;
}

/** The repair that `me` waits for, of those that name all of its failures: `{ task, landed }`, or nothing. */
function holderOf(failures, me, peers, tip) {
  let listed;
  const runs = () => (listed ??= runsAt(mainRunsPath));
  const naming = peers.filter((peer) => covers(peer, failures));
  const open = naming.filter(({ status }) => !ENDED.has(status));
  const [next] = open.filter(({ works }) => !works).toSorted(inFront);
  const holder =
    open.find(({ works }) => works) ??
    (next !== undefined && inFront(next, me) < 0 ? next : undefined);
  if (holder !== undefined) return { task: holder.task };
  const landed = naming.find(
    ({ status, repairs = [] }) => ENDED.has(status) && untested(repairs.at(-1), failures, tip, runs),
  );
  return landed && { task: landed.task, landed: landed.repairs.at(-1) };
}

/** How a wait for a repair ended, when this one goes on by itself or waits for another one. */
function endOf(peer) {
  if (peer === undefined) return "which is gone";
  if (peer.status === "failed") return "which failed";
  if (peer.status === "cancelled") return "which was cancelled";
  if (peer.status === "completed") return "which has ended";
  return landings(peer) > 0 && !peer.works
    ? "whose repair landed and did not mend it all"
    : "which does not go first any more";
}

/**
 * Whether this repair mends `failures` itself: `{ waited }` when it does, and it is at work on them from
 * now on, or `{ waiting }`. `state` is what this repair keeps, `keep` adds to it.
 */
export function share({ task, state, keep, failures, tip }) {
  const before = state.waited ?? [];
  const goOn = (waited) => {
    keep({ works: true, waited });
    return { waited };
  };
  // Run by hand: there is no task that another repair could wait for.
  if (!task) return goOn(before);
  const paths = landingPaths();
  const lock = { ...paths, slot: join(paths.dir, "mend.json") };
  const slot = takeSlot(lock, LOCK_MS, task);
  if (!slot.held) return { waiting: "another repair of main is looking which tests are its own" };
  try {
    const kin = peersOf(paths, task).filter(
      (peer) => before.some((one) => one.task === peer.task) || covers(peer, failures),
    );
    if (kin.length === 0 && before.length === 0) return goOn(before);
    // Asked before anything is written: without an answer this repair stays as it was.
    const tasks = tasksOf(task);
    if (tasks === undefined) return { waiting: "ofs did not say which repairs are open, asking again" };
    const standing = (one) => {
      const { status, createdAt } = tasks.get(one.task);
      return { ...one, status, createdAt };
    };
    // A repair of another factory on this checkout is not in the list, and does not count.
    const peers = kin.filter((peer) => tasks.has(peer.task)).map(standing);
    const holder = holderOf(failures, standing({ ...state, task }), peers, tip);
    // Kept when the wait is over, so that a run after a stop does not begin it again.
    const since =
      state.since?.landings === landings(state)
        ? state.since
        : { at: new Date().toISOString(), landings: landings(state) };
    const over = Date.now() - Date.parse(since.at) >= WAIT_MS;
    const by = over ? undefined : holder;
    const howOf = (one) =>
      over && one === holder?.task
        ? `which had not mended it when this one had waited for ${WAIT_HOURS} hours`
        : endOf(peers.find((peer) => peer.task === one));
    const waited = before
      .filter((one) => one.task !== by?.task)
      .map((one) => ({
        task: one.task,
        how: one.how ?? howOf(one.task),
      }));
    if (by === undefined) return goOn(waited);
    keep({ works: false, since, waited: [...waited, { task: by.task }] });
    return {
      waiting:
        by.landed === undefined
          ? `waits for the repair ${by.task}, which has all that failed here: ${namesOf(failures, 200)}`
          : `main has not shown yet whether the repair ${by.landed.slice(0, 12)} of ${by.task} helped: ${namesOf(failures, 200)}`,
    };
  } finally {
    releaseSlot(lock, slot.mine);
  }
}

/** The waits of a repair whose tests pass on main at `commit`, each with how it ended. */
export function mendedBy({ task, waited = [] }, commit) {
  if (waited.length === 0) return [];
  const peers = peersOf(landingPaths(), task);
  return waited.map((one) => {
    if (one.how !== undefined) return one;
    const landed = peers.find((peer) => peer.task === one.task)?.repairs?.at(-1);
    const how =
      landed !== undefined && within(landed, commit)
        ? `whose repair landed as ${landed.slice(0, 12)}`
        : "which is not known to have landed a repair";
    return { task: one.task, how };
  });
}

/** The waits in words, or an empty text. */
export const waitsText = (waited) =>
  waited.length === 0
    ? ""
    : `this repair waited for ${waited.map(({ task, how }) => `${task}, ${how}`).join(", and for ")}`;
