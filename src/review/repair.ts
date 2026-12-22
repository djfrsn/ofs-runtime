/**
 * What a later review is shown first: the repair, as the diff from the commit the
 * previous review of the same stage saw to the task's head now (docs/review.md). The commit is
 * the `headCommit` of that review's own `stage.started`, read from the task's log.
 *
 * When the commit cannot be used — the workspace is not one git work tree, the log holds no
 * commit for that review, or git no longer has it — there is no repair diff, and the prompt says
 * why and shows the whole change only.
 */
import { z } from "zod";
import type { PreparedWorkspace } from "../exec/workspace.js";
import { git } from "../registry/git.js";
import {
  gitDiff,
  renderDiff,
  type RenderedDiff,
  type TaskDiff,
} from "./diff.js";
import type { LooseEvent } from "./evidence.js";

/** The repair section of a later review's prompt. */
export interface RepairDiff {
  /** The number of the previous review, counted from 1. */
  review: number;
  /** The diff since the commit that review saw; absent when it cannot be shown. */
  diff?: RenderedDiff;
  /** Why it cannot be shown. */
  unavailable?: string;
}

const Started = z.object({
  visit: z.number(),
  headCommit: z.string().nullable().catch(null),
});
const Accepted = z.object({
  visit: z.number(),
  outputs: z.object({ skipped: z.unknown().optional() }),
});

/**
 * The commit the latest earlier review of `stage` saw: the `headCommit` of the `stage.started`
 * its accepted result belongs to. An entry skipped for low risk is no review, and the last
 * result of an entry's number wins, as in `earlierReviews` (`rounds.ts`). Undefined when the log
 * holds none.
 */
export function previousReviewHead(
  events: readonly LooseEvent[],
  stage: string,
  visit: number,
): string | undefined {
  const started = new Map<number, string | undefined>();
  const reviewed = new Map<number, string | undefined>();
  for (const event of events) {
    if (event.stage !== stage) continue;
    if (event.type === "stage.started") {
      const at = Started.safeParse(event.payload).data;
      if (at !== undefined) started.set(at.visit, at.headCommit ?? undefined);
    }
    if (event.type !== "output.accepted") continue;
    const accepted = Accepted.safeParse(event.payload).data;
    if (accepted === undefined || accepted.outputs.skipped === true) continue;
    if (accepted.visit < visit)
      reviewed.set(accepted.visit, started.get(accepted.visit));
  }
  const last = Math.max(...reviewed.keys());
  return reviewed.get(last);
}

/** The most files a repair is limited to by name: a command line holds only so many paths. */
const MAX_OWN_PATHS = 200;

/** What `repairDiff` reads: the task's workspace and diff, and the review whose commit it starts from. */
export interface RepairAsk {
  workspace: Pick<PreparedWorkspace, "cwd" | "git">;
  /** The whole change, as the review computed it. */
  diff: TaskDiff;
  /** The commit the previous review saw (`previousReviewHead`). */
  since: string | undefined;
  /** The number of the previous review, counted from 1. */
  review: number;
  maxBytes: number;
}

/** The repair since the previous review, cut like the whole change, or why there is none. */
export async function repairDiff(ask: RepairAsk): Promise<RepairDiff> {
  const { diff, since, review, workspace } = ask;
  const none = (unavailable: string): RepairDiff => ({ review, unavailable });
  const [only, ...more] = diff.repos;
  if (!diff.available || only === undefined)
    return none("no diff of the task is available");
  if (more.length > 0 || !workspace.git)
    return none(
      "the task's workspace is not one git work tree, so the log holds no single commit for that review",
    );
  if (since === undefined)
    return none("the task's log holds no commit for that review");
  const known = await git(workspace.cwd, [
    "cat-file",
    "-e",
    `${since}^{commit}`,
  ]);
  if (known.code !== 0)
    return none(
      `the commit that review saw (${since.slice(0, 12)}) is no longer in the task's repository`,
    );
  if (since === only.head)
    return {
      review,
      diff: {
        text: `Nothing was committed since review ${review}: the change is as that review saw it.`,
        truncated: false,
        bytes: 0,
      },
    };
  // A task that merged its target since that review (`deliver.sync`, or the implementer's own
  // merge) has the target's files between the two commits. They are not the repair: only the
  // files of the task's own change are shown.
  const sameBase = await git(workspace.cwd, [
    "merge-base",
    "--is-ancestor",
    only.base,
    since,
  ]);
  const own = sameBase.code === 0 ? [] : only.files.map((f) => f.path);
  if (own.length > MAX_OWN_PATHS)
    return none(
      `the task merged its target branch since that review, and its own change has more than ${MAX_OWN_PATHS} files to tell apart from the target's`,
    );
  const changed = await gitDiff(workspace.cwd, since, only.head, own);
  const rendered = renderDiff(
    {
      available: true,
      repos: [
        {
          repository: only.repository,
          base: since,
          head: only.head,
          ...changed,
        },
      ],
    },
    ask.maxBytes,
  );
  return { review, diff: rendered };
}
