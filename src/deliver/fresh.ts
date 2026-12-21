/**
 * The last look at the target before the push of a stage that syncs (`x-ofs.deliver.sync`,
 * docs/delivery.md, decision D-sync-5), bound to the delivery itself: it is taken after the
 * description's key functions are checked and right before the push, on the one base the pull
 * request will have. An open pull request on another base is retargeted first (`gh pr edit
 * --base`, nothing else); when GitHub refuses that for a pull request in a stack, it keeps its
 * own base (decision 320), and that is the base looked at. The commit is never pushed against a
 * target it was not looked at with, and never merged with a branch it will not land on. The look
 * itself is the executor's (`BeforePush`): it syncs, records, and holds the push back when the
 * work has to go elsewhere.
 */
import type { NewEvent } from "../exec/events.js";
import {
  findPullRequest,
  retargetPullRequest,
  type OpenPullRequest,
} from "./pr.js";
import {
  stopped,
  type DeliverProblem,
  type DeliveryTarget,
  type RunTool,
  type Step,
} from "./target.js";

/** What the last look is asked about: the base of the publication, and the commit to push. */
export interface PushLook {
  base: string;
  commit: string;
}

/**
 * The executor's last look: the events it records (part of the step, and of the test plan), or
 * the problem that holds the push back — the executor then sends the work where the sync says.
 */
export type BeforePush = (
  look: PushLook,
) => Promise<{ events: NewEvent[]; problem?: DeliverProblem }>;

/**
 * Takes the last look, when the stage asks for one, on the base the commit will be published
 * against. The pull request it read is returned (`open`), with the base it has now, so the update
 * edits the very one whose base was looked at.
 */
export async function lookBeforePush(input: {
  beforePush: BeforePush | undefined;
  gh: string;
  target: DeliveryTarget;
  run: RunTool;
  commit: string;
}): Promise<Step<{ events: NewEvent[]; open?: { found?: OpenPullRequest } }>> {
  const { beforePush, target, gh, run } = input;
  if (beforePush === undefined) return { events: [] };
  const open = await findPullRequest(gh, target, run);
  if (stopped(open)) return open;
  const { found } = open;
  const moved =
    found === undefined
      ? { base: target.base }
      : await retargetPullRequest({ gh, target, found, run });
  if (stopped(moved)) return moved;
  const looked = await beforePush({ base: moved.base, commit: input.commit });
  if (looked.problem !== undefined) return { problem: looked.problem };
  return {
    events: looked.events,
    open: found === undefined ? {} : { found: { ...found, base: moved.base } },
  };
}
