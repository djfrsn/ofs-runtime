/**
 * A visit in which three workers ran, written to the log of a task of the fixture home: two of one
 * name, whose turns overlap, and one whose only turn failed. The runtime asks one worker in a visit
 * so far, so no factory of the fixture makes such a log.
 */
import type { NewEvent } from "../../src/exec/events.js";
import { Store } from "../../src/exec/store.js";
import type { ReadHome } from "../../src/runtime/read.js";
import { FIXTURE_NOW } from "../../src/ui/fixture/make-fixture-home.js";

function appendVisit(store: Store, task: string): void {
  const at = { runId: `${task}/root`, stage: "review" };
  const asked = (session: string, kind: "stage" | "edge" = "stage") => ({
    kind,
    sessionKey: `${task}:${session}`,
    attempt: 1,
    visit: 1,
  });
  const append = (worker: string, model: string, ...events: NewEvent[]) =>
    store.append(task, events, { ...at, worker, adapter: "test", model });
  const begins = (session: string, kind?: "edge"): NewEvent => ({
    type: "turn.started",
    payload: asked(session, kind),
  });
  const ends = (session: string, kind?: "edge"): NewEvent => ({
    type: "turn.completed",
    payload: {
      ...asked(session, kind),
      prompt: store.putText("Look at it."),
      reply: store.putText(`Done by ${session}.`),
      toolCalls: 0,
    },
  });
  append("reviewer", "m-1", {
    type: "stage.started",
    payload: {
      visit: 1,
      kind: "leaf",
      mode: "inline",
      headCommit: null,
      baseCommit: null,
    },
  });
  // They overlap, and the third never comes back.
  append("reviewer", "m-1", begins("reviewer:a"));
  append("reviewer", "m-2", begins("reviewer:b"));
  append("docs", "m-3", begins("docs:a"));
  append("reviewer", "m-2", ends("reviewer:b"));
  append("reviewer", "m-1", ends("reviewer:a"));
  append("reviewer", "m-1", begins("reviewer:a"), ends("reviewer:a"));
  append("docs", "m-3", {
    type: "error",
    payload: { during: "turn", message: "the agent went away" },
  });
  append("foreman", "m-4", begins("foreman", "edge"), ends("foreman", "edge"));
}

/** Adds the visit, the first of a stage `review`, at the end of the log of a task of the storefront. */
export function appendWorkers(
  home: Pick<ReadHome, "registered">,
  env: NodeJS.ProcessEnv,
  task: string,
): void {
  const entry = home.registered().find((e) => e.name === "storefront");
  if (entry === undefined) throw new Error("the fixture has no storefront");
  const store = Store.open(
    { name: "storefront", root: entry.path },
    { env, now: () => FIXTURE_NOW },
  );
  try {
    appendVisit(store, task);
  } finally {
    store.close();
  }
}
