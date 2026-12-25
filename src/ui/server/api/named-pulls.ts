/**
 * The pull request of a task, for a list that names it: what the task's log says of it, which the
 * factory's index has folded, and the last reading the page of the task had made, while this
 * server keeps it. The forge is never asked and no log is read, however long the list is.
 */
import type { UiContext } from "../context.js";
import type { FactoryIndex } from "../index-cache.js";
import { hasEnded } from "../pull-checks.js";
import type { ForgeReading } from "../pull-forge.js";
import { lastReading } from "../pull-reads.js";
import type { NamedPullView, WithPull } from "./named-pulls-types.js";
import { heldAgainst, type LoggedPulls } from "./pull-log.js";

/** For how long checks that were under way are said to be so. */
const GOING_MS = 60_000;

/**
 * The checks of a reading; no field where there are none. Of those that were under way a while ago
 * nothing is known by now, so they are only counted; one that ended still says how.
 */
function checksOf(
  reading: ForgeReading,
  log: LoggedPulls,
  now: number,
): Pick<NamedPullView, "checks" | "unread"> {
  const held = heldAgainst(reading, log.commits, log.landed?.commit);
  const old = now - Date.parse(reading.readAt) > GOING_MS;
  const checks = old ? held.checks.filter(hasEnded) : held.checks;
  const unread = held.unread + held.checks.length - checks.length;
  if (checks.length + unread === 0) return {};
  return {
    checks: checks.map(({ name, state, startedAt, endedAt }) => ({
      name,
      state,
      ...(startedAt !== undefined && { startedAt }),
      ...(endedAt !== undefined && { endedAt }),
    })),
    ...(unread > 0 && { unread }),
  };
}

function viewOf(
  { last, landed, ...log }: LoggedPulls,
  reading: ForgeReading | undefined,
  now: number,
): NamedPullView | undefined {
  if (last === undefined) return undefined;
  const { draft, ...delivered } = last;
  const view: NamedPullView = {
    ...delivered,
    state: draft ? "draft" : "open",
  };
  if (reading !== undefined) {
    const { title, state, readAt, changes } = reading;
    view.title = title;
    // A delivery after the reading knows better how it stands, and may have changed its size.
    if (Date.parse(readAt) >= Date.parse(last.at)) {
      view.state = state;
      view.at = readAt;
      if (changes !== undefined) {
        const { files, added, removed } = changes;
        view.changes = { files, added, removed };
      }
    }
    Object.assign(
      view,
      checksOf(reading, { ...log, ...(landed && { landed }) }, now),
    );
  }
  // The forge may call one closed that the runtime landed by its own push.
  if (landed !== undefined || log.foundMerged) view.state = "merged";
  return view;
}

/** The pull request the task delivered to last. */
export function pullOf(
  ctx: UiContext,
  index: FactoryIndex,
  taskId: string,
): WithPull {
  const log = index.pulls.get(taskId);
  if (log?.last === undefined) return {};
  const pull = viewOf(log, lastReading(ctx, log.last.url), ctx.now());
  return pull === undefined ? {} : { pull };
}
