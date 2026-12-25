// The observations the plugin keeps, which are what it knows from one run to the next. Each is a row
// on the task's timeline, and each has an id made of the pull request, so the same thing learned
// twice is one row. The measures are worked out from them (measures.js).

/**
 * How far a pull request has been read, as the kind of its own observation. A job can ask the host
 * for the observations of a kind, so this is its list of what there is to do.
 */
export const KIND = {
  /** New, or changed since it was last read. */
  unread: "pull-request.unread",
  /** Read, and open then. */
  open: "pull-request.open",
  /** Read, shipped or abandoned, and followed for what may still become of it. */
  settled: "pull-request.settled",
  /** Settled, and followed no more. */
  done: "pull-request.done",
  /** Something of it could not be read. It is tried again, after those that are unread. */
  unreadable: "pull-request.unreadable",
};

const SHIPPED = "pull-request.shipped";
const ABANDONED = "pull-request.abandoned";

/** How long a pull request is followed after it was settled, and how late a revert still counts. */
export const FOLLOWED_MS = 28 * 24 * 60 * 60 * 1000;

/** The host takes an id of 200 characters; the longest name put before a key has 9. */
const KEY_CHARS = 190;

export const iso = (time) => new Date(time).toISOString();

const outside = (url) => ({ kind: "outside", url });

/** Where a pull request is, from its address; undefined for an address not of GitHub's form. */
function placeOf(url) {
  const { host, pathname } = new URL(url);
  const [, repo, number] =
    /^\/([^/]+\/[^/]+)\/pull\/(\d+)\/?$/.exec(pathname) ?? [];
  return repo === undefined
    ? undefined
    : { host, repo, number: Number(number) };
}

/** What stands for the pull request in the id of each of its observations. */
export function keyOf(url) {
  const place = placeOf(url);
  return place === undefined
    ? url.slice(-KEY_CHARS)
    : `${place.host}/${place.repo}#${place.number}`;
}

const PULL = "pull/";
export const pullId = (key) => `${PULL}${key}`;
export const isPull = ({ record, id }) =>
  record === "observation" && id.startsWith(PULL);

/** A pull request as an event tells of it: nothing of it has been read yet. */
export const opened = ({ task, time, pullRequest: { url, number } }) => ({
  record: "observation",
  id: pullId(keyOf(url)),
  task: task.id,
  time,
  kind: KIND.unread,
  status: "neutral",
  text: `${placeOf(url)?.repo ?? "Pull request "}#${number} was opened`,
  link: outside(url),
});

/** The pull request that such an observation is about; one of another forge has no `repo`. */
export function pullOf(observation) {
  const { url } = observation.link;
  const place = placeOf(url);
  const key = keyOf(url);
  return {
    key,
    task: observation.task,
    openedAt: Date.parse(observation.time),
    url,
    kind: observation.kind,
    observation,
    name: place === undefined ? key : `${place.repo}#${place.number}`,
    ...place,
  };
}

const about = (pull, name, at, says) => ({
  record: "observation",
  id: `${name}/${pull.key}`,
  task: pull.task,
  time: iso(at),
  ...says,
});

const commitOf = ({ url, repo }, sha) =>
  outside(`${new URL(url).origin}/${repo}/commit/${sha}`);

/** `by` says in words how it landed. */
export const shipped = (pull, { at, sha, by }) =>
  about(pull, "settled", at, {
    kind: SHIPPED,
    status: "good",
    text: `${pull.name} shipped: ${by}`,
    link: commitOf(pull, sha),
  });

export const abandoned = (pull, at) =>
  about(pull, "settled", at, {
    kind: ABANDONED,
    status: "warning",
    text: `${pull.name} was abandoned: it was closed and did not land`,
    link: outside(pull.url),
  });

/** That one stayed abandoned, for `ofs improve`: one signal for each pull request. */
export const signalOf = (pull, at) => ({
  record: "signal",
  id: `signal/${pull.key}`,
  task: pull.task,
  time: iso(at),
  kind: "pull-request",
  reason: "abandoned",
  text: `${pull.name} was closed, and a day later no landing of it had been found`,
  link: outside(pull.url),
});

/** Takes the place of the row that said it was settled: a record is replaced, never taken back. */
export const reopened = (pull, at) =>
  about(pull, "settled", at, {
    kind: "pull-request.reopened",
    status: "pending",
    text: `${pull.name} was opened again`,
    link: outside(pull.url),
  });

export const reviewed = (pull, { at, by }) =>
  about(pull, "review", at, {
    kind: "pull-request.first-review",
    status: "neutral",
    text: `${pull.name} had its first review, by ${by}`,
    link: outside(pull.url),
  });

export const reverted = (pull, { at, sha }) =>
  about(pull, "reverted", at, {
    kind: "pull-request.reverted",
    status: "bad",
    text: `${pull.name} was reverted`,
    link: commitOf(pull, sha),
  });

/** What the observations say of a pull request, with times in milliseconds. */
export function factsOf(records, pull) {
  const row = (name) =>
    records.find(
      (one) =>
        one.record === "observation" && one.id === `${name}/${pull.key}`,
    );
  const timeOf = (one) => (one === undefined ? undefined : Date.parse(one.time));
  const settled = row("settled");
  const landed = settled?.kind === SHIPPED ? settled : undefined;
  return {
    openedAt: pull.openedAt,
    reviewedAt: timeOf(row("review")),
    shippedAt: timeOf(landed),
    /** The commit it landed as. */
    sha: landed?.link.url.split("/").at(-1),
    abandonedAt: settled?.kind === ABANDONED ? timeOf(settled) : undefined,
    revertedAt: timeOf(row("reverted")),
  };
}
