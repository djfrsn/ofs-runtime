/**
 * The judge of a gate on an agent for attended work only (docs/execution.md): on a task nobody
 * attends it is not asked, the log has no turn of it, and the vote is for a person.
 */
import { expect, it } from "vitest";
import { updateConfig } from "../../src/registry/config.js";
import { homeEnv } from "../mcp/helpers.js";
import { cli, taskIdFrom, useTemp } from "../runtime/helpers.js";
import {
  agents,
  assessedIn,
  logEvents,
  ofType,
  REQUEST,
  setUp,
} from "./helpers.js";

const temp = useTemp();

/** Runs a task to its gate on a machine whose judge is on Antigravity, started from a shell with `marker`. */
async function toGate(marker: string) {
  const { home, factory } = await setUp(temp);
  updateConfig(homeEnv(home), (config) => {
    config.defaultHarness = "antigravity";
    config.roles = {
      implementer: { adapter: "claude-code", model: "opus" },
      reviewer: { adapter: "claude-code", model: "sonnet" },
    };
  });
  const by = agents();
  const env = { GEMINI_API_KEY: undefined, GOOGLE_API_KEY: undefined };
  const options = { home, driverFactory: by.driver.factory };
  const queued = await cli(["run", REQUEST, "--factory", factory, "--detach"], {
    ...options,
    env: { ...env, [marker]: "1" },
  });
  const id = taskIdFrom(queued.out);
  const run = await cli(["start", "--drain"], { ...options, env });
  expect(run.code, run.err + run.out).toBe(0);
  const events = await logEvents(home, id);
  return {
    asked: by.judged().length,
    started: ofType(events, "turn.started").filter(
      ({ payload }) => payload.kind === "judge",
    ).length,
    gates: ofType(events, "gate.opened").length,
    assessed: await assessedIn(home, id),
  };
}

it("asks the judge on the task of a person's agent", async () => {
  const { assessed, ...rest } = await toGate("CLAUDECODE");
  expect(rest).toEqual({ asked: 3, started: 3, gates: 1 });
  expect(assessed.result).toBe("no-person");
});

it("asks none on another task's follow-up, says that no turn began, and opens the gate", async () => {
  const { assessed, ...rest } = await toGate("OFS_AGENT_SESSION");
  expect(rest).toEqual({ asked: 0, started: 0, gates: 1 });
  expect(assessed.result).toBe("person");
  expect(assessed.votes).toHaveLength(1);
  expect(assessed.decided.reason).toBe(
    "no judge was asked: antigravity may only work where a person asked for the work, and nobody attends this task",
  );
});
