/**
 * The reasoning level at the session: a level the agent does not offer fails the turn with the
 * list it does offer. A level is never checked against a list of the runtime's own (each agent
 * has its own words for it, and a task can ask for one per run with `ofs run --effort`), so this
 * turn is where a wrong one is caught. Scripted ACP agent; no model.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AcpAgentDriver } from "../../src/harness/driver.js";
import { HarnessError } from "../../src/harness/errors.js";
import { mockAdapter, tempDir, turn, worker } from "./helpers.js";

let work: ReturnType<typeof tempDir>;
let state: ReturnType<typeof tempDir>;
const drivers: AcpAgentDriver[] = [];

beforeEach(() => {
  work = tempDir("work");
  state = tempDir("state");
});

afterEach(async () => {
  await Promise.all(drivers.splice(0).map((d) => d.close()));
  work.cleanup();
  state.cleanup();
});

function makeDriver(): AcpAgentDriver {
  const driver = new AcpAgentDriver({
    adapters: { mock: mockAdapter(state.dir) },
    env: {
      PATH: process.env["PATH"] ?? "",
      HOME: process.env["HOME"] ?? "",
    },
  });
  drivers.push(driver);
  return driver;
}

async function rejection(promise: Promise<unknown>): Promise<HarnessError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(HarnessError);
    if (error instanceof HarnessError) return error;
  }
  throw new Error("expected the turn to fail");
}

describe("the reasoning level of a session", () => {
  it("is selected when the agent offers it", async () => {
    const result = await makeDriver().runTurn(
      turn(work.dir, "@config", {
        worker: worker({}, { model: "mock-large", reasoningLevel: "high" }),
      }),
    );
    expect(JSON.parse(result.text)).toMatchObject({ effort: "high" });
  });

  it("fails the turn with the list the agent offers when it does not offer it", async () => {
    const error = await rejection(
      makeDriver().runTurn(
        turn(work.dir, "@config", {
          worker: worker({}, { model: "mock-large", reasoningLevel: "ultra" }),
        }),
      ),
    );
    expect(error.code).toBe("config");
    expect(error.message).toContain(
      "does not offer reasoning level `ultra`. It offers: low, high.",
    );
  });
});
