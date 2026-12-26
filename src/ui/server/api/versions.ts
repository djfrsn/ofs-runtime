/** The released versions of one factory that wait for a person, for `GET /api/inbox`. */
import type { Store } from "../../../exec/store.js";
import type { RegisteredFactory } from "../../../registry/config.js";
import { versionView } from "../../../runtime/version-view.js";
import { waitingVersions } from "../../../runtime/versions.js";
import { titleOf, type UiContext } from "../context.js";
import type { WaitingVersionView } from "./version-types.js";

/** A checkout git cannot read hides its versions and nothing else of the page. */
const asked = (ctx: UiContext, store: Store) =>
  waitingVersions(store, ctx.home.config().checkouts).catch(() => []);

export async function versionsThatWait(
  ctx: UiContext,
  entry: RegisteredFactory,
  store: Store,
): Promise<WaitingVersionView[]> {
  return (await asked(ctx, store)).map((waiting) => {
    const { tasks, ...version } = versionView(store, waiting);
    return {
      factory: { id: entry.id, name: entry.name },
      ...version,
      tasks: tasks.map((task) => ({
        ...task,
        title: titleOf(store.getTask(task.id)?.request ?? ""),
      })),
    };
  });
}
