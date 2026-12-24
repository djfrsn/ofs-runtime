// Reading one pull request whole and writing down what became of it. It is the one place where the
// rules of README.md are applied, and it starts from what GitHub says now, so reading one twice
// changes nothing.
import { replaced } from "./deliveries.js";
import {
  NoAnswer,
  NotRead,
  numberOf,
  Refused,
  revertsOf,
  TimeIsUp,
  Wait,
} from "./github.js";
import { valuesOf } from "./measures.js";
import {
  abandoned,
  factsOf,
  FOLLOWED_MS,
  iso,
  KIND,
  reopened,
  reverted,
  reviewed,
  shipped,
} from "./observations.js";

/** Its own observation, three rows, and five values; the request and the opening are an event's. */
const MOST_RECORDS = 9;

const isOne = (error, kinds) => kinds.some((kind) => error instanceof kind);

/**
 * The newest commit of the branch in a time that `wanted` picks, and the newest of all of them. It
 * may take many pages: a run that has to stop leaves the page in the checkpoint, and the next goes
 * on there. Commits that land meanwhile push the others to later pages, so none is passed over.
 */
async function search(look, pull, { goal, branch, during, wanted }) {
  const { state } = look;
  const { reading } = state;
  const goesOn = reading?.key === pull.key && reading.goal === goal;
  let { page, head } = goesOn ? reading : { page: 1 };
  for (;;) {
    let list;
    try {
      list = await look.github.history(pull.repo, branch, during, page);
    } catch (error) {
      if (page > 1 && isOne(error, [NoAnswer, TimeIsUp, Wait]))
        state.reading = { key: pull.key, goal, page, head };
      throw error;
    }
    head ??= list.commits[0]?.sha;
    const found = list.commits.find(wanted);
    if (found !== undefined || list.last) {
      if (reading?.key === pull.key) delete state.reading;
      return { found, head };
    }
    page += 1;
  }
}

/**
 * What GitHub says of its end: `row`, the observation of it when there is something new to say, and
 * `sha`, a commit of the target branch that everything still to come is after.
 */
async function endOf(look, pull, given, facts) {
  if (given.merged_at) {
    const at = Date.parse(given.merged_at);
    const sha = given.merge_commit_sha;
    return { row: shipped(pull, { at, sha, by: "GitHub merged it" }), sha };
  }
  if (given.state !== "closed")
    return (facts.shippedAt ?? facts.abandonedAt) === undefined
      ? {}
      : { row: reopened(pull, Date.parse(given.updated_at)) };
  // An earlier look found its commit, which does not have to be looked for again.
  if (facts.shippedAt !== undefined) return { sha: facts.sha };
  const branch = given.base.ref;
  const { found, head } = await search(look, pull, {
    goal: "landing",
    branch,
    during: { since: Date.parse(given.created_at) },
    wanted: (commit) => numberOf(commit) === pull.number,
  });
  if (found === undefined)
    return {
      row: abandoned(pull, Date.parse(given.closed_at)),
      sha: head ?? given.base.sha,
    };
  const { at, sha } = found;
  const by = `a commit on ${branch} ends with its number`;
  return { row: shipped(pull, { at, sha, by }), sha };
}

/** Looks for a revert of one that shipped: the observation of it, or what `valuesOf` is to say. */
async function revertOf(look, pull, branch, facts) {
  if (facts.shippedAt === undefined || facts.revertedAt !== undefined)
    return { why: {} };
  const until = facts.shippedAt + FOLLOWED_MS;
  if (until < look.now())
    return {
      why: {
        revert:
          "its target branch was not read for a revert within four weeks of its shipping",
      },
    };
  const { found, head } = await search(look, pull, {
    goal: "revert",
    branch,
    during: { since: facts.shippedAt, until },
    wanted: (commit) =>
      revertsOf(commit).some((sha) => facts.sha.startsWith(sha)),
  });
  return found === undefined
    ? { why: { notReverted: true }, head }
    : { row: reverted(pull, found), why: {}, head };
}

/** Has the target branch read at each look, until four weeks after the end of the pull request. */
function follow({ state }, pull, { branch, sha, until }) {
  const { branches } = state.repos[pull.repo];
  const known = branches[branch] ?? { sha, until: iso(until) };
  known.until = iso(Math.max(until, Date.parse(known.until)));
  branches[branch] = known;
}

/** Writes down what was learned, how far it was read, and the values of its task. */
function keep({ book }, pull, { before, rows, why, kind }) {
  const observation = { ...pull.observation, kind };
  book.putAll([
    ...rows,
    observation,
    ...valuesOf(replaced(before, rows), pull.task, why),
  ]);
  Object.assign(pull, { kind, observation });
}

/** Asks GitHub for all of it; each thing that is learned goes to `rows` at once. */
async function readWhole(look, pull, { before, rows }) {
  const { github } = look;
  const facts = () => factsOf(replaced(before, rows), pull);
  const learned = (row) => void (row !== undefined && rows.push(row));

  const given = await github.pull(pull.repo, pull.number);
  if (facts().reviewedAt === undefined) {
    const first = await github.firstReview(pull.repo, pull.number, given.user);
    learned(first && reviewed(pull, first));
  }
  const branch = given.base.ref;
  const end = await endOf(look, pull, given, facts());
  learned(end.row);
  const revert = await revertOf(look, pull, branch, facts());
  learned(revert.row);

  const { shippedAt, abandonedAt } = facts();
  const settledAt = shippedAt ?? abandonedAt;
  if (settledAt === undefined) return { why: revert.why, kind: KIND.open };
  const until = settledAt + FOLLOWED_MS;
  if (until < look.now()) return { why: revert.why, kind: KIND.done };
  follow(look, pull, { branch, sha: revert.head ?? end.sha, until });
  return { why: revert.why, kind: KIND.settled };
}

/**
 * Reads the pull request. When only a part of it could be read, that part is kept, with the reason
 * why the rest is not known, and it is read again in a later look.
 */
export async function readPull(look, pull) {
  look.book.need(MOST_RECORDS);
  if (pull.kind === KIND.unreadable) look.state.tried = pull.key;
  const before = await look.book.of(pull.task);
  const rows = [];
  try {
    const { why, kind } = await readWhole(look, pull, { before, rows });
    keep(look, pull, { before, rows, why, kind });
  } catch (error) {
    // GitHub may ask to wait for the same request each time, so that one gives way to others too.
    if (isOne(error, [NotRead, NoAnswer, Wait])) {
      const why = { open: error.message, revert: error.message };
      keep(look, pull, { before, rows, why, kind: KIND.unreadable });
    } else if (rows.length > 0 && isOne(error, [Refused, TimeIsUp])) {
      const open = "GitHub has not been read to the end yet";
      keep(look, pull, { before, rows, why: { open }, kind: KIND.unread });
    }
    if (!(error instanceof NotRead)) throw error;
  }
}
