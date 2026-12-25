/**
 * The model roles beside the implementer meet the usage limit of their agent as a stage's worker
 * does: a review waits, and so does a gate whose policy asks a judge (docs/execution.md, "An agent
 * at its usage limit").
 */
import { expect, it } from "vitest";
import { reply } from "../../src/exec/fake-agent.js";
import { HarnessError } from "../../src/harness/errors.js";
import { AgentLimit } from "../../src/model/agent-limit.js";
import { reviewResult } from "../review/helpers.js";
import { cli, taskIdFrom, useTemp } from "../runtime/helpers.js";
import {
  agents,
  assessedIn,
  logEvents,
  ofType,
  REQUEST,
  setUp,
} from "./helpers.js";

const temp = useTemp("file");
const HOUR = 3_600_000;

it("a review and the judge of a gate wait for their agent, and go on after it", async () => {
  const clock = { now: Date.parse("2026-12-23T22:00:00Z") };
  const refusal = () =>
    new HarnessError("usage-limit", "claude-code", "no more turns", {
      limit: new AgentLimit("5-hour limit", clock.now + HOUR),
    });
  let reviews = 0;
  const { home, factory } = await setUp(temp);
  const by = agents({
    votes: [refusal(), "no-person"],
    extra: [
      {
        kind: "stage",
        stage: "review",
        reply: () => {
          reviews += 1;
          if (reviews === 1) throw refusal();
          return reply.done(reviewResult([]));
        },
      },
    ],
  });
  const options = {
    home,
    driverFactory: by.driver.factory,
    runtime: { now: () => clock.now, pollMs: 2 },
  };
  const queued = await cli(
    ["run", REQUEST, "--factory", factory, "--detach"],
    options,
  );
  const id = taskIdFrom(queued.out);
  const drain = async () => {
    const run = await cli(["start", "--drain"], options);
    expect(run.code, run.err + run.out).toBe(0);
    const events = await logEvents(home, id);
    return {
      waited: ofType(events, "turn.limited").map(({ payload }) => payload.kind),
      gates: ofType(events, "gate.opened").length,
    };
  };

  expect(await drain()).toEqual({ waited: ["stage"], gates: 0 });
  clock.now += 2 * HOUR;
  // The limit the judge meets was stated in the evening, so it says no time that is still to come.
  expect(await drain()).toEqual({ waited: ["stage", "judge"], gates: 0 });
  clock.now += 2 * HOUR;
  expect(await drain()).toEqual({ waited: ["stage", "judge"], gates: 1 });

  expect(reviews).toBe(2);
  const { votes, result } = await assessedIn(home, id);
  expect(result).toBe("no-person");
  // No vote was lost to the limit: each has its label.
  expect(votes.map(({ label }) => label)).not.toContain(undefined);
});
