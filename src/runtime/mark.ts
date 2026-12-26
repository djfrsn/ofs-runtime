/**
 * `ofs mark`: what a CI, a script or a person says of a commit, given to the tasks it holds
 * (docs/execution.md, "Marks"). It asks git of the checkouts this machine maps and no forge. A
 * task keeps a mark in its own log; what was said, with or without a task, is kept of the commit.
 *
 * Everything is decided again and written in one transaction, so a command that is stopped wrote
 * all of it or nothing, and the same command run again gives nothing twice.
 */
import { existsSync } from "node:fs";
import type { CommitMark } from "../exec/commit-marks.js";
import type { PayloadMap } from "../exec/events.js";
import { factoryCopy } from "../exec/factory-copy.js";
import { NOT_ONE_LINE } from "../exec/gate-note-types.js";
import { InterventionError } from "../exec/interventions.js";
import { landedOf } from "../exec/landed.js";
import { statesOf } from "../exec/state-definitions.js";
import type { MarkResult, TaskMark } from "../exec/states-types.js";
import type { Store } from "../exec/store.js";
import type { RegisteredFactory } from "../registry/config.js";
import { findCheckout } from "../registry/registry.js";
import { repoLabel } from "../registry/remote.js";
import { delegatingPerson } from "./actor.js";
import { chooseFactory } from "./choose-factory.js";
import { COMMIT_ID, heldBy } from "./commit-reach.js";
import { delegateCommandRule } from "./delegate-rule.js";
import { type InterventionActor, madeBy } from "./intervene.js";
import { marksOf, writeMark } from "./mark-write.js";
import { taskNamed } from "./records.js";
import { findCommit } from "./resolve.js";
import type { Runtime } from "./runtime.js";

const REASON_MAX = 300;

/** What is said, as somebody wrote it. */
export interface SaidOfCommit {
  mark: string;
  result: string;
  /** A full or abbreviated commit id. */
  commit: string;
  link?: string | undefined;
  reason?: string | undefined;
  /** The tasks it is about, by id or ticket key; without one, every task the commit holds. */
  tasks: readonly string[];
}

/** Who says it. `assertPerson` throws unless a person runs the command, for a mark only one may give. */
export interface MarkGiver extends InterventionActor {
  assertPerson: (action: string) => void;
}

/** What `ofs mark` did. */
export interface GivenMark {
  said: CommitMark;
  /** The same was said before, and no task lacked it: nothing was written. */
  unchanged: boolean;
  /** Landed tasks passed over because no commit of theirs was found in the checkout. */
  unknown: string[];
}

const usage = (message: string) => new InterventionError(message);

function checkedResult(result: string): MarkResult {
  if (result === "green" || result === "red") return result;
  throw usage(
    `a mark is green or red, not ${JSON.stringify(result)}: ofs mark <mark> <green|red> --commit <sha>`,
  );
}

/** Throws for a reason that is no short line, and a link that is no web address. */
function checkWords({ link, reason }: SaidOfCommit): void {
  if (
    reason !== undefined &&
    (reason.trim() === "" ||
      NOT_ONE_LINE.test(reason) ||
      reason.length > REASON_MAX)
  )
    throw usage(`--note must be one line of at most ${REASON_MAX} characters`);
  if (
    link !== undefined &&
    (NOT_ONE_LINE.test(link) ||
      !/^https?:\/\/\S+$/.test(link) ||
      !URL.canParse(link))
  )
    throw usage(`--link ${JSON.stringify(link)} is not an http address`);
}

/** Whether only a person may give the mark, by the factory's files as they are now. */
function isPersonMark(
  copy: ReturnType<typeof factoryCopy>,
  factory: string,
  mark: string,
): boolean {
  const states = statesOf(copy?.ext ?? {});
  const open = states.flatMap(({ marks = [] }) => marks);
  const person = states.flatMap(({ personMarks = [] }) => personMarks);
  if (person.includes(mark)) return true;
  if (open.includes(mark)) return false;
  const named = [...open, ...person];
  throw usage(
    `factory ${factory} names no mark ${JSON.stringify(mark)}: ${named.length === 0 ? "its x-ofs.states name no marks (docs/execution.md)" : `its marks are ${named.join(", ")}`}`,
  );
}

type Who = Omit<PayloadMap["mark.given"], keyof TaskMark>;

/** Who gives the mark, or the refusal of who may not. */
function giverOf(
  runtime: Runtime,
  entry: RegisteredFactory,
  personOnly: string | undefined,
  giver: MarkGiver,
): Who {
  if (personOnly === undefined) return madeBy(runtime, giver, "give a mark");
  const { delegate } = giver;
  if (delegate === undefined) {
    giver.assertPerson(`give the mark ${personOnly}`);
    return madeBy(runtime, giver, "give a mark");
  }
  const rule = delegateCommandRule(runtime, entry, "mark", delegate);
  return {
    ...madeBy(runtime, giver, "give a mark"),
    for: delegatingPerson(runtime),
    rule,
  };
}

/** The tasks that landed, each with the commits its log names for that, the newest first. */
function landedTasks(store: Store): Map<string, string[]> {
  return new Map(
    store.listTasks().flatMap((task) => {
      const landed = landedOf(store, task);
      return landed === undefined ? [] : [[task.id, landed.commits]];
    }),
  );
}

/** Which tasks a mark can go to, from what git says of their commits. */
interface Reach {
  /** The tasks whose newest known landed commit is the commit or older. */
  held: string[];
  unknown: string[];
  /** Whether a commit is known to be the one marked or older. */
  isHeld: (commit: string) => boolean;
}

async function reachOf(
  store: Store,
  dir: string,
  { mark, commit }: { mark: string; commit: string },
): Promise<Reach> {
  const landed = landedTasks(store);
  const marked = [...landed.keys()].flatMap(
    (id) => marksOf(store, id).get(mark)?.commit ?? [],
  );
  const asked = [...[...landed.values()].flat(), ...marked];
  const { known, held } = await heldBy(dir, commit, asked);
  const reach: Reach = {
    held: [],
    unknown: [],
    isHeld: (name) => held.has(name),
  };
  for (const [id, commits] of landed) {
    const newest = commits.find((name) => known.has(name));
    if (newest === undefined) reach.unknown.push(id);
    else if (held.has(newest)) reach.held.push(id);
  }
  return reach;
}

/** Throws for a named task a green mark cannot be about: it has not landed, or landed later. */
function assertHeld(named: readonly string[], reach: Reach, commit: string) {
  const not = named.filter((id) => !reach.held.includes(id));
  if (not.length > 0)
    throw usage(
      `commit ${commit.slice(0, 12)} does not hold the landed change of ${not.map((id) => `task ${id}`).join(", ")}, as far as this machine's checkout and the task's log say; nothing was recorded`,
    );
}

/** Records what is said of a commit, and gives the mark to its tasks. */
export async function giveMark(
  runtime: Runtime,
  given: SaidOfCommit,
  giver: MarkGiver,
  factory?: string,
): Promise<GivenMark> {
  const result = checkedResult(given.result);
  checkWords(given);
  if (!COMMIT_ID.test(given.commit))
    throw usage(
      `--commit ${JSON.stringify(given.commit)} is not a commit id (a full or abbreviated one, 4 to 40 hexadecimal characters)`,
    );
  const entry = await chooseFactory(runtime, factory);
  const store = runtime.store(entry);
  const copy = factoryCopy(store, await runtime.freshDigest(entry));
  const personOnly = isPersonMark(copy, entry.name, given.mark)
    ? given.mark
    : undefined;
  const who = giverOf(runtime, entry, personOnly, giver);
  const where = `${entry.name} (${entry.id})`;
  const named = given.tasks.map((name) => taskNamed(store, name, where).id);

  const places = (copy?.repositories ?? []).flatMap((repo) => {
    const dir = findCheckout(runtime.config(), repo);
    return dir !== undefined && existsSync(dir)
      ? [{ repository: repoLabel(repo), dir }]
      : [];
  });
  const found = await findCommit(places, given.commit);
  if (found === undefined)
    throw usage(
      `commit ${given.commit} is in none of the checkouts of factory ${entry.name} (${places.map(({ repository, dir }) => `${repository}: ${dir}`).join(", ") || "it has none here"}): fetch it there and run the command again`,
    );
  const said: Omit<CommitMark, "tasks"> = {
    mark: given.mark,
    result,
    commit: found.commit,
    repo: found.repo,
    ...(given.link !== undefined && { link: given.link }),
    ...(given.reason !== undefined && { reason: given.reason }),
    ...who,
  };
  const reach = await reachOf(store, found.dir, said);
  if (result === "green") assertHeld(named, reach, found.commit);
  const all = result === "green" ? reach.held : [];
  const { tasks, unchanged } = writeMark(
    store,
    said,
    named.length > 0 ? named : all,
    reach.isHeld,
  );
  const unknown = named.length > 0 || result === "red" ? [] : reach.unknown;
  return { said: { ...said, tasks }, unchanged, unknown };
}
