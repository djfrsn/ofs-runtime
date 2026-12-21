/**
 * The last look at the target before the push of a stage that syncs (`x-ofs.deliver.sync`,
 * docs/delivery.md, decision D-sync-5), bound to the delivery itself: it is taken after the
 * description's key functions are checked and right before the push, on the base the delivery
 * asks for — the one the update after the push gives the pull request. Nothing of the pull
 * request is changed before the push: a look that sends the work elsewhere leaves it as it was.
 * The look itself is the executor's (`BeforePush`): it syncs, records, and holds the push back
 * when the work has to go elsewhere.
 */
import type { NewEvent } from "../exec/events.js";
import type { DeliverProblem, Step } from "./target.js";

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

/** Takes the last look, when the stage asks for one, on the base the delivery asks for. */
export async function lookBeforePush(input: {
  beforePush: BeforePush | undefined;
  base: string;
  commit: string;
}): Promise<Step<{ events: NewEvent[] }>> {
  if (input.beforePush === undefined) return { events: [] };
  const looked = await input.beforePush({
    base: input.base,
    commit: input.commit,
  });
  return looked.problem === undefined
    ? { events: looked.events }
    : { problem: looked.problem };
}
