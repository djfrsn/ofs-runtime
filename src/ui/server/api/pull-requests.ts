/**
 * The pull requests of a task as their forge has them: `GET /api/task/<id>/pull-requests`. The one
 * read of a page that leaves this machine without being asked to: it runs `gh`, which reads and
 * changes nothing (`../pull-forge.ts`), and only for an address the task's own log holds. The
 * request names a task and nothing else, so a page cannot have another repository read.
 *
 * No answer waits for the forge. It has what the task's log knows and the last reading, with when
 * that was read; where the forge is asked meanwhile, it says to ask again in a moment.
 *
 * How soon to ask again is decided here, once, for every page: soon while something can change by
 * itself, seldom for an open pull request whose checks have all ended, never for one that is over.
 */
import type { UiContext } from "../context.js";
import { readEventBody } from "../event-body.js";
import { refuseOtherSites } from "../http.js";
import { hasEnded } from "../pull-checks.js";
import { pullRead, type PullRead } from "../pull-reads.js";
import type { Route } from "../routes.js";
import {
  emptyPulls,
  foldPulls,
  heldAgainst,
  type LoggedPulls,
  PULL_EVENT_TYPES,
} from "./pull-log.js";
import type {
  PullReadFailure,
  TaskPullRequestsResponse,
  TaskPullRequestView,
} from "./pull-requests-types.js";
import { findTask } from "./task.js";

/** While the forge is being asked: how late its answer may come to a page. */
const ASKING_MS = 250;
/**
 * While something is under way, and while nothing is that could still begin or change: a page
 * that is left open has the forge asked five times a minute at most.
 */
const SOON_MS = 12_000;
const SELDOM_MS = 60_000;
/** How long after a push a commit without a check is one whose checks are still to come. */
const CHECKS_COME_MS = 10 * 60_000;

const FAILURE_MS = {
  offline: SOON_MS,
  timeout: SOON_MS,
  "no-gh": SELDOM_MS,
  "signed-out": SELDOM_MS,
  "rate-limited": SELDOM_MS,
  "not-readable": SELDOM_MS,
  config: SELDOM_MS,
  unexpected: SELDOM_MS,
  "no-address": undefined,
} satisfies Record<PullReadFailure, number | undefined>;

/** When to read it again, in ms; undefined when nothing of it can change by itself. */
function againMs(
  { reading, failed }: TaskPullRequestView,
  going: boolean,
  sincePush: number,
): number | undefined {
  if (failed !== undefined) return FAILURE_MS[failed.reason];
  if (reading === undefined) return SOON_MS;
  const over = reading.state === "merged" || reading.state === "closed";
  if (over) return going ? SOON_MS : undefined;
  const toCome =
    reading.standing === "behind" ||
    (reading.checks.length === 0 && sincePush < CHECKS_COME_MS);
  return going || toCome ? SOON_MS : SELDOM_MS;
}

function viewOf(
  [url, number]: [string, number],
  read: PullRead,
  log: LoggedPulls,
  newest: boolean,
): TaskPullRequestView {
  const view: TaskPullRequestView = { url, number };
  // What the task pushed last, and what landed, is of the pull request it delivered to last.
  if (read.reading !== undefined)
    view.reading = heldAgainst(
      read.reading,
      newest ? log.commits : [],
      log.landed?.commit,
    );
  if (read.failed !== undefined) view.failed = read.failed;
  if (newest && log.landed !== undefined) view.landed = log.landed;
  return view;
}

function answerFor(ctx: UiContext, log: LoggedPulls): TaskPullRequestsResponse {
  const { pushedAt = 0 } = log;
  const last = log.pulls.size - 1;
  const reads = [...log.pulls].map((pull, at) => {
    const newest = at === last;
    const read = pullRead(ctx, pull[0], newest ? pushedAt : 0);
    const view = viewOf(pull, read, log, newest);
    const { checks = [], unreadGoing = false } = read.reading ?? {};
    // Also one that the view leaves out: while it goes, the others may still be to come.
    const going = unreadGoing || !checks.every(hasEnded);
    const wait = againMs(view, going, ctx.now() - pushedAt);
    return { view, wait: read.asking ? ASKING_MS : wait };
  });
  const answer: TaskPullRequestsResponse = {
    now: ctx.nowIso(),
    pulls: reads.map(({ view }) => view),
  };
  const waits = reads.flatMap(({ wait }) => wait ?? []);
  if (waits.length > 0) answer.againMs = Math.min(...waits);
  return answer;
}

export const routes: Route[] = [
  {
    pattern: /^\/api\/task\/(?<task>[^/]+)\/pull-requests$/,
    handle: ({ ctx, params, res }) => {
      // It starts a program, so no page of another site may have a browser ask for it.
      refuseOtherSites(res.req);
      const { store, task } = findTask(ctx, params["task"] ?? "");
      const log = emptyPulls();
      for (const row of store.rawTaskEvents(task.id, {
        types: PULL_EVENT_TYPES,
      })) {
        const event = readEventBody(row.body);
        if (event !== undefined) foldPulls(log, event);
      }
      return answerFor(ctx, log);
    },
  },
];
