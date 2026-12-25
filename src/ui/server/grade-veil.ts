/** The veil over the grades of scorers that are not validated, as every read of a task's log uses it. */
import type { Store } from "../../exec/store.js";
import { veilOfTask } from "../../measure/veil.js";
import type { RegisteredFactory } from "../../registry/config.js";
import type { UiContext } from "./context.js";

/** One task's: `row` gives a stored event as it may be sent. */
export const taskVeil = (
  ctx: UiContext,
  { entry, store }: { entry: RegisteredFactory; store: Store },
  taskId: string,
) =>
  veilOfTask(
    store,
    taskId,
    entry,
    ctx.home.env,
    () => ctx.scores(entry).scorers,
  );
