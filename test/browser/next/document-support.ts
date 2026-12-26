/**
 * Shared by the browser tests of a task's documents: a document attached to a task of the fixture,
 * and a message to a worker of it.
 */
import { documentEvents } from "../../../src/documents/attach.js";
import { writeMessage } from "../../../src/exec/message-send.js";
import { Store } from "../../../src/exec/store.js";
import { readConfig } from "../../../src/registry/config.js";
import type { Setup } from "../helpers.js";

/** Opens the store of a factory of this run's own copy of the fixture for `write`. */
function inStore(
  served: Setup,
  factory: string,
  write: (store: Store) => void,
): void {
  const { env } = served;
  const entry = readConfig(env).factories.find((each) => each.id === factory);
  if (entry === undefined) throw new Error(`the fixture has no ${factory}`);
  const store = Store.open({ name: entry.name, root: entry.path }, { env });
  try {
    write(store);
  } finally {
    store.close();
  }
}

/** Attaches a document to a task, as a stage would. */
export const attachDocument = (
  served: Setup,
  factory: string,
  task: string,
  one: { name: string; content: string },
): void =>
  inStore(served, factory, (store) => {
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
  });

/** Writes to a worker of a task, as a person would. No runner is there to deliver it. */
export const sendMessage = (
  served: Setup,
  factory: string,
  task: string,
  message: { to: string; text: string },
): void =>
  inStore(served, factory, (store) => {
    writeMessage(store, task, message, { by: "sam" });
  });
