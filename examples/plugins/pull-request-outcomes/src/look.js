// The job. A look goes through the repositories one after the other. In each it first finds out which
// pull requests something happened to, and marks them unread; then it reads the unread ones whole
// (read-pull.js). So what is left to do is always in the records, a run can end after any of them,
// and the checkpoint holds only how far the lists of GitHub were read (README.md, "One look").
import { Book, NoRoom } from "./book.js";
import { readAll } from "./deliveries.js";
import {
  GitHub,
  NoAnswer,
  NotRead,
  numberOf,
  Refused,
  revertsOf,
  serverOf,
  TimeIsUp,
  Wait,
} from "./github.js";
import { valuesOf } from "./measures.js";
import {
  factsOf,
  FOLLOWED_MS,
  iso,
  KIND,
  pullOf,
  signalOf,
} from "./observations.js";
import { readPull } from "./read-pull.js";

/** Of the 60 seconds a job has: no request begins after 40, and one may take 10. */
const ASKING_MS = 40_000;
const SAYING_MS = 52_000;

/** The host takes 16 KiB; the rest is for what is not a repository's. */
const CHECKPOINT_BYTES = 15_000;

/** GitHub's times have whole seconds, so what changed in the last ones is looked at once more. */
const OVERLAP_MS = 60_000;

const DAY_MS = 24 * 60 * 60 * 1000;

const READ = [KIND.open, KIND.settled];
const TO_READ = [KIND.unread, KIND.unreadable];

const isOf = (kinds) => (pull) => kinds.includes(pull.kind);

/** What one run works with. */
class Look {
  constructor({ github, book, state, pulls, now }) {
    this.github = github;
    this.book = book;
    this.state = state;
    this.pulls = pulls;
    this.now = now;
  }

  mark(pull, kind) {
    if (pull.kind === kind) return;
    const observation = { ...pull.observation, kind };
    this.book.put(observation);
    Object.assign(pull, { kind, observation });
  }

  /** Where the next list of changes begins, given the newest change of this one. */
  since(newest) {
    const now = this.now();
    return iso(Math.min(newest ?? now, now - OVERLAP_MS));
  }

  /** Marks what changed in a repository since the last look. */
  async changes(repo, entry, pulls) {
    const since = Date.parse(entry.since);
    for (let last = false; !last; ) {
      const page = entry.page ?? 1;
      const list = await this.github.changed(repo, page);
      const times = list.pulls.map((one) => Date.parse(one.updated_at));
      if (page === 1) entry.next = this.since(times[0]);
      for (const [at, { number }] of list.pulls.entries()) {
        const pull = pulls.find((one) => one.number === number);
        if (times[at] > since && pull !== undefined && isOf(READ)(pull))
          this.mark(pull, KIND.unread);
      }
      last = list.last || times.at(-1) <= since;
      entry.page = page + 1;
    }
    entry.since = entry.next;
    delete entry.next;
    delete entry.page;
  }

  /**
   * A repository of which nothing is in the checkpoint: it is new, or there was no room for it. What
   * is known of its pull requests may be old, so all of them are read. The list is asked for
   * first, so that what changes meanwhile is in the next one.
   */
  async begin(repo, pulls) {
    const list = await this.github.changed(repo, 1);
    const [newest] = list.pulls;
    for (const pull of pulls.filter(isOf(READ))) this.mark(pull, KIND.unread);
    this.state.repos[repo] = {
      since: this.since(newest && Date.parse(newest.updated_at)),
      branches: {},
    };
  }

  /** Marks the settled pull requests that commits say something new of. */
  async markNamed(commits, pulls) {
    const numbers = new Set(commits.map(numberOf));
    const reverts = commits.flatMap(revertsOf);
    for (const pull of pulls.filter(isOf([KIND.settled]))) {
      const named = numbers.has(pull.number);
      if (!named && reverts.length === 0) continue;
      const facts = factsOf(await this.book.of(pull.task), pull);
      const landed = named && facts.abandonedAt !== undefined;
      const undone =
        facts.revertedAt === undefined &&
        reverts.some((sha) => facts.sha?.startsWith(sha));
      if (landed || undone) this.mark(pull, KIND.unread);
    }
  }

  /** Reads what each followed branch gained since the last look. */
  async branches(repo, entry, pulls) {
    for (const [branch, one] of Object.entries(entry.branches)) {
      if (Date.parse(one.until) < this.now()) {
        delete entry.branches[branch];
        continue;
      }
      try {
        await this.branch(repo, branch, one, pulls);
        delete one.stuck;
      } catch (error) {
        const late = error instanceof NoAnswer || error instanceof Wait;
        if (!late && !(error instanceof NotRead)) throw error;
        if (late && !one.stuck) {
          one.stuck = true;
          throw error;
        }
        // The branch is gone, its history was written anew, or it could not be asked for twice in a
        // row: its pull requests are read again one by one, which says for each what cannot be
        // known, and follows the branch again if it is there.
        for (const pull of pulls.filter(isOf([KIND.settled])))
          this.mark(pull, KIND.unread);
        delete entry.branches[branch];
        if (late) throw error;
      }
    }
  }

  async branch(repo, branch, one, pulls) {
    for (let last = false; !last; ) {
      const page = one.page ?? 1;
      const list = await this.github.gained(repo, one.sha, branch, page);
      await this.markNamed(list.commits, pulls);
      last = list.last;
      one.head = list.commits.at(-1)?.sha ?? one.head ?? one.sha;
      one.page = page + 1;
    }
    one.sha = one.head;
    delete one.head;
    delete one.page;
  }

  /**
   * The pull requests to read: the one a run stopped in, the unread ones, and then those that could
   * not be read, from the one after the last that was tried: none of them keeps the others waiting.
   */
  queue(pulls) {
    const { reading, tried = "" } = this.state;
    const rank = ({ kind, key }) => {
      if (kind === KIND.unreadable) return key > tried ? 2 : 3;
      return key === reading?.key ? 0 : 1;
    };
    return pulls
      .filter(isOf(TO_READ))
      .toSorted((a, b) => rank(a) - rank(b) || (a.key < b.key ? -1 : 1));
  }

  async repository(repo, pulls) {
    const entry = this.state.repos[repo];
    try {
      if (entry === undefined) await this.begin(repo, pulls);
      else {
        await this.changes(repo, entry, pulls);
        await this.branches(repo, entry, pulls);
      }
    } catch (error) {
      if (!(error instanceof NotRead)) throw error;
      await this.say(pulls, error.message);
      return;
    }
    for (const pull of this.queue(pulls)) await readPull(this, pull);
  }

  /** Writes why nothing is known of those that are to be read; what is known of them stays. */
  async say(pulls, why) {
    for (const pull of pulls.filter(isOf(TO_READ))) {
      if (this.now() >= this.sayUntil) return;
      const records = await this.book.of(pull.task);
      this.book.putAll(valuesOf(records, pull.task, { open: why, revert: why }));
    }
  }

  /**
   * Once a day, from what is known already: one that was abandoned a day ago and has not landed
   * since is a signal, and those that were settled four weeks ago are followed no more. A landing
   * may close a pull request before its commit is there, so a signal is not given sooner.
   */
  async daily() {
    const day = iso(this.now()).slice(0, 10);
    if (this.state.retired === day) return;
    for (const pull of this.pulls.filter(isOf([KIND.settled]))) {
      if (this.now() >= this.sayUntil) return;
      const facts = factsOf(await this.book.of(pull.task), pull);
      if (facts.abandonedAt + DAY_MS < this.now())
        this.book.put(signalOf(pull, facts.abandonedAt));
      const at = facts.shippedAt ?? facts.abandonedAt;
      if (at + FOLLOWED_MS < this.now()) this.mark(pull, KIND.done);
    }
    this.state.retired = day;
  }
}

/** The repositories by name, from the one where the last run stopped. */
function inTurn(repos, from) {
  const names = [...repos.keys()].toSorted();
  const at = Math.max(
    0,
    names.findIndex((name) => name >= (from ?? "")),
  );
  return [...names.slice(at), ...names.slice(0, at)];
}

/**
 * Goes through the repositories. Gives why it stopped before the end, as an error of `github.js` or
 * `NoRoom`, and undefined when it did not.
 */
async function goThrough(look, repos) {
  const names = inTurn(repos, look.state.turn);
  for (const [at, repo] of names.entries()) {
    look.state.turn = repo;
    try {
      await look.repository(repo, repos.get(repo));
    } catch (error) {
      const known = [NoAnswer, NoRoom, Refused, TimeIsUp, Wait];
      if (!known.some((kind) => error instanceof kind)) throw error;
      // One that never answers, or always asks to wait, must not keep the others from their turn, nor
      // one with so many that cannot be read that asking for them again takes the whole run.
      const tried =
        error instanceof TimeIsUp &&
        !repos.get(repo).some(isOf([KIND.unread]));
      if (error instanceof NoAnswer || error instanceof Wait || tried)
        look.state.turn = names[(at + 1) % names.length];
      return error;
    }
  }
  delete look.state.turn;
  return undefined;
}

/** Leaves out repositories until the checkpoint fits; a later look begins them anew. */
function fitting(state) {
  const names = Object.keys(state.repos);
  while (
    names.length > 0 &&
    Buffer.byteLength(JSON.stringify(state)) > CHECKPOINT_BYTES
  )
    delete state.repos[names.pop()];
  return state;
}

export async function look(ctx, world, checkpoint) {
  const began = world.now();
  const state = structuredClone(checkpoint ?? { repos: {} });
  if (Date.parse(state.wait) > began) return { records: [], checkpoint };
  delete state.wait;

  const followed = await Promise.all(
    [...READ, ...TO_READ].map((kind) => readAll(ctx.records, { kind })),
  );
  const pulls = followed.flat().map(pullOf);
  const server = serverOf(ctx.settings.address);
  const here = pulls.filter(
    ({ repo, host }) => repo !== undefined && host === server?.host,
  );
  const repos = Map.groupBy(here, ({ repo }) => repo);
  for (const repo of Object.keys(state.repos))
    if (!repos.has(repo)) delete state.repos[repo];

  const github = new GitHub({
    server,
    token: ctx.credentials.token,
    world,
    stopAt: began + ASKING_MS,
  });
  const run = new Look({
    github,
    book: new Book(ctx.records),
    state,
    pulls,
    now: world.now,
  });
  run.sayUntil = began + SAYING_MS;

  const stopped = await goThrough(run, repos);
  if (stopped instanceof Refused) {
    // The first refusal is written down, which a run that fails could not do. From then on it fails.
    if (state.refused) throw stopped;
    state.refused = true;
  } else if (here.length > 0) delete state.refused;
  if (stopped instanceof Wait) state.wait = iso(stopped.until);
  try {
    if (stopped instanceof Refused || stopped instanceof NoAnswer)
      await run.say(here, stopped.message);
    await run.say(
      pulls.filter((pull) => !here.includes(pull)),
      server === undefined
        ? "the setting address is no https address"
        : `it is not at ${server.host}, which is what the plugin reads`,
    );
    await run.daily();
  } catch (error) {
    if (!(error instanceof NoRoom)) throw error;
  }
  return { records: run.book.changed(), checkpoint: fitting(state) };
}
