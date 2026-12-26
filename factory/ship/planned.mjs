// Who planned a task that the queue started, by the changes the queue keeps (docs/queue.md, "Changes"):
// the part of the fact `starter` of facts.mjs that the task's own log cannot say.
import { isDeepStrictEqual } from "node:util";
import { FACTORY, ofs } from "../poll/findings.mjs";

/**
 * What a started task is given of its entry beside the documents (`given` in
 * src/runtime/queue-start.ts): whoever changes one of these gives it whole.
 */
const WHOLE = ["title", "request", "criteria", "branch"];
const BY_A_TASK = "another task planned it: an agent of a task wrote or last changed its entry in the queue";
const UNSAID = "the queue started it, and the queue's history does not say who wrote its entry";

/** Every change of an entry, oldest first; undefined when the queue cannot be asked. */
export function historyOf(key) {
  // The key becomes a word of a shell's command.
  if (typeof key !== "string" || !/^[\w.][\w#.-]*$/.test(key)) return undefined;
  try {
    return JSON.parse(ofs(`queue history "${key}" --limit 0 --factory ${FACTORY}`)).changes;
  } catch {
    return undefined;
  }
}

const isIn = (list, key) => Array.isArray(list) && list.includes(key);

/** Whether the change gave a field of the entry another value, or put the entry into a list it was not in. */
const changes = (thing, key) => (change) =>
  change.diffs.some((diff) => diff.thing === thing || (isIn(diff.new, key) && !isIn(diff.old, key)));

/** Whether the change added the entry. One that was taken back is the old entry, whose words are others'. */
const isAdded = ({ kind, diffs }, thing) =>
  kind !== "undo" && diffs.some((diff) => diff.thing === thing && diff.field === "title" && diff.old === null);

/**
 * What a change gave the field; nothing when it left it alone. In a new entry a field that is not given
 * is empty and nobody's word, whatever an entry of that key said before.
 */
function valuesOf(change, thing, field) {
  const given = change.diffs.find((diff) => diff.thing === thing && diff.field === field);
  if (given !== undefined) return [{ actor: change.actor, value: given.new }];
  return isAdded(change, thing) ? [{ actor: null, value: null }] : [];
}

/**
 * Who gave the field the value it has at the end: everyone who wrote that same value, so a text that
 * was brought back (`undo`, `restore`) stays the word of its writer. Of an empty one, who emptied it.
 */
function writersOf(writes, thing, field) {
  const given = writes.flatMap((change) => valuesOf(change, thing, field));
  const value = given.at(-1)?.value ?? null;
  const same = value === null ? given.slice(-1) : given.filter((one) => isDeepStrictEqual(one.value, value));
  return same.map(({ actor }) => actor).filter((actor) => actor !== null);
}

/**
 * Who gave the documents, which are attached and detached one by one: everyone who added a document that
 * is still there, as it is now, and of a name that is gone the one who took it away last.
 */
function documentWriters(writes, thing) {
  const editsOf = (some) =>
    some.flatMap(({ actor, diffs }) =>
      diffs
        .filter((diff) => diff.thing === thing && diff.field === "documents")
        .map((diff) => ({ actor, old: diff.old ?? [], now: diff.new ?? [] })),
    );
  const has = (list, document) => list.some((one) => isDeepStrictEqual(one, document));
  const named = (list, name) => list.some((one) => one.name === name);
  const edits = editsOf(writes);
  const end = edits.at(-1)?.now ?? [];
  const added = end.flatMap((document) => edits.filter(({ old, now }) => has(now, document) && !has(old, document)));
  // What an entry of that key had before this one was added is not missing from it.
  const own = editsOf(writes.slice(Math.max(writes.findLastIndex((change) => isAdded(change, thing)), 0)));
  const gone = new Set(own.flatMap(({ old }) => old.map(({ name }) => name)).filter((name) => !named(end, name)));
  const removed = [...gone].flatMap((name) =>
    own.filter(({ old, now }) => named(old, name) && !named(now, name)).slice(-1),
  );
  return [...added, ...removed].map(({ actor }) => actor);
}

/**
 * Why the entry `key`, which the queue started as the task `id`, is nobody's word that it may land
 * unasked; undefined when it is. `history` is what `historyOf` gives. What counts is what the task was
 * given, and the last change of the entry before its start. `isAccepted` says it of one actor.
 */
export function planProblem(history, { key, id }, isAccepted) {
  const thing = `task:${key}`;
  const start = (history ?? []).findIndex(({ diffs }) =>
    diffs.some((diff) => diff.thing === thing && diff.field === "taskId" && diff.new === id),
  );
  // The runtime notes what began and ended, and writes no entry.
  const writes = (history ?? [])
    .slice(0, Math.max(start, 0))
    .filter(({ actor }) => actor?.kind !== "runtime")
    .filter(changes(thing, key));
  if (writersOf(writes, thing, "request").length === 0) return UNSAID;
  const actors = [
    ...WHOLE.flatMap((field) => writersOf(writes, thing, field)),
    ...documentWriters(writes, thing),
    writes.at(-1).actor,
  ];
  if (actors.some((actor) => actor?.ofTask === true)) return BY_A_TASK;
  return actors.every(isAccepted) ? undefined : UNSAID;
}
