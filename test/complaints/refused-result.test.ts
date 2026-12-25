/** Complaints of a result the runtime refuses are not recorded: those of the accepted one are. */
import { expect, it } from "vitest";
import type { JsonObject } from "../../src/model/types.js";
import {
  ofType,
  proofTaskSetup,
  runTask,
  useProofTemp,
} from "../proof/helpers.js";

const setup = proofTaskSetup(useProofTemp());

const complaint = (what: string) => ({ what, how: "Run it.", cost: "1 turn" });
const said = (criterion: JsonObject, ...whats: string[]) => ({
  result: {
    status: "done",
    outputs: { "x-proof": { criteria: [criterion] } },
    complaints: whats.map(complaint),
  },
});

it("a refused plan uses up no complaint of the plan that is accepted after it", async () => {
  const bare = { id: "c1", text: "value.txt holds 2" };
  const proof = { type: "command", run: "grep -q 2 value.txt" };
  const h = setup(
    { criteria: [] },
    {
      extra: [
        {
          kind: "stage",
          stage: "plan",
          reply: ({ meta }) =>
            meta.attempt === 1
              ? said(bare, "one", "two")
              : said({ ...bare, proof }, "three", "one"),
        },
      ],
    },
  );
  const { events, outcome } = await runTask(h);
  expect(outcome.status, outcome.failureReason).toBe("completed");
  expect(ofType(events, "output.rejected")).toHaveLength(1);
  const kept = ofType(events, "complaint.reported");
  expect(kept.map(({ payload }) => payload.what)).toEqual(["three", "one"]);
});
