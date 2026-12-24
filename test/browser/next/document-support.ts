/** Shared by the browser tests of a task's documents: a document attached to a task of the fixture. */
import { documentEvents } from "../../../src/documents/attach.js";
import { Store } from "../../../src/exec/store.js";
import { readConfig } from "../../../src/registry/config.js";
import type { Setup } from "../helpers.js";

/** Attaches a document to a task of this run's own copy of the fixture, as a stage would. */
export function attachDocument(
  served: Setup,
  factory: string,
  task: string,
  one: { name: string; content: string },
): void {
  const { env } = served;
  const entry = readConfig(env).factories.find((each) => each.id === factory);
  if (entry === undefined) throw new Error(`the fixture has no ${factory}`);
  const store = Store.open({ name: entry.name, root: entry.path }, { env });
  try {
    store.append(
      task,
      documentEvents({
        store,
        candidates: [{ ...one, source: one.name }],
        by: { kind: "stage", stage: "record", visit: 1 },
        events: store.events(task),
      }),
      { runId: `${task}/root` },
    );
  } finally {
    store.close();
  }
}
