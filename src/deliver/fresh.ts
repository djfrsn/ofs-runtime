/**
 * The last look at the target before the push of a stage that syncs (`x-ofs.deliver.sync`,
 * docs/delivery.md, decision D-sync-5), bound to the delivery itself: it is taken after the
 * delivery has chosen the base it publishes against, and on the base the open pull request has
 * when that is another one (a pull request GitHub would not retarget keeps its own, decision 320),
 * so the commit is never pushed against a target it was not looked at with. The look itself is the
 * executor's (`BeforePush`): it syncs, records, and holds the push back when the work has to go
 * elsewhere.
 */
import type { NewEvent } from "../exec/events.js";
import { findPullRequest, type OpenPullRequest } from "./pr.js";
import {
  stopped,
  type DeliverProblem,
  type DeliveryTarget,
  type RunTool,
  type Step,
} from "./target.js";

/** What the last look is asked about: the bases of the publication, and the commit to push. */
export interface PushLook {
  bases: string[];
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
 * Takes the last look, when the stage asks for one, on every base the commit will be published
 * against: the delivery's base, and the open pull request's when it differs. The pull request it
 * read is returned (`open`), so the update edits the very one whose base was looked at.
 */
export async function lookBeforePush(input: {
  beforePush: BeforePush | undefined;
  gh: string;
  target: DeliveryTarget;
  run: RunTool;
  commit: string;
}): Promise<Step<{ events: NewEvent[]; open?: { found?: OpenPullRequest } }>> {
  const { beforePush, target } = input;
  if (beforePush === undefined) return { events: [] };
  const open = await findPullRequest(input.gh, target, input.run);
  if (stopped(open)) return open;
  const kept = open.found?.base;
  const bases =
    kept === undefined || kept === target.base
      ? [target.base]
      : [target.base, kept];
  const looked = await beforePush({ bases, commit: input.commit });
  return looked.problem === undefined
    ? { events: looked.events, open }
    : { problem: looked.problem };
}
