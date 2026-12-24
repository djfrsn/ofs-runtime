/** What the load test does to its large home before it measures. */
import { rootRunId } from "../../../src/exec/ids.js";
import type { Phase } from "../../../src/exec/position.js";
import { Store } from "../../../src/exec/store.js";
import { FIXTURE_NOW } from "../../../src/ui/fixture/make-fixture-home.js";
import type { Setup } from "../helpers.js";

/**
 * Lets the only stage of a queued task of the large factory begin and wait at a gate that asks
 * `question`. The fixture's task of 5,000 events has no visit and no gate, so without this its page
 * has no gate to show and no stage to open its events from.
 */
export function openGate(s: Setup, task: string, question: string): void {
  const id = s.manifest.factories.bulk?.id;
  const entry = s.home.factories().find((f) => f.id === id);
  if (entry === undefined) throw new Error("the home has no large factory");
  const writer = Store.open(
    { name: entry.name, root: entry.path },
    { env: s.env, now: () => FIXTURE_NOW },
  );
  try {
    const { stack } = writer.getPosition(task);
    const [stage, gate, gateId] = ["import", "publish", writer.newGateId()];
    const wait: Phase = {
      kind: "wait",
      gateId,
      stage,
      gate,
      visit: 1,
      mode: "completion",
      attempt: 1,
      index: 0,
      requested: [],
      skip: [],
    };
    writer.append(
      task,
      [
        { type: "visit.counted", payload: { visit: 1, maxVisits: 1 } },
        {
          type: "stage.started",
          payload: {
            visit: 1,
            kind: "leaf",
            mode: "inline",
            headCommit: null,
            baseCommit: null,
          },
        },
        {
          type: "gate.opened",
          payload: {
            gateId,
            gate,
            mode: "completion",
            prompt: question,
            expectedOutputs: "",
            presented: "",
          },
        },
        {
          type: "step.committed",
          payload: {
            step: "gate.opened",
            status: "waiting_gate",
            position: { stack, phase: wait },
          },
        },
      ],
      { runId: rootRunId(task), stage, worker: "foreman" },
    );
  } finally {
    writer.close();
  }
}
