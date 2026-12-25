/**
 * An agent that ends its turn when a request is refused, as Antigravity does: the runtime asks it
 * to go on in the same turn. The scripted agent plays it (`@tool-ends`).
 */
import { afterEach, beforeEach, expect, it } from "vitest";
import type { PausableLimits } from "../../src/exec/work.js";
import {
  AcpAgentDriver,
  type AcpAgentDriverOptions,
} from "../../src/harness/driver.js";
import type { AdapterConfig } from "../../src/harness/adapters.js";
import type { HarnessEvent } from "../../src/harness/events.js";
import { mockAdapter, tempDir, turn } from "./helpers.js";

let work: ReturnType<typeof tempDir>;
let state: ReturnType<typeof tempDir>;
const drivers: AcpAgentDriver[] = [];

beforeEach(() => {
  work = tempDir("work");
  state = tempDir("state");
});

afterEach(async () => {
  await Promise.all(drivers.splice(0).map((driver) => driver.close()));
  work.cleanup();
  state.cleanup();
});

function makeDriver(
  adapter: Partial<AdapterConfig>,
  options: Partial<AcpAgentDriverOptions> = {},
): AcpAgentDriver {
  const driver = new AcpAgentDriver({
    adapters: { mock: mockAdapter(state.dir, adapter) },
    env: { PATH: process.env["PATH"] ?? "", HOME: process.env["HOME"] ?? "" },
    ...options,
  });
  drivers.push(driver);
  return driver;
}

const REFUSED = "@tool-ends execute git push origin main";
/** The refused command holds a second line, which is the agent's order once it is asked to go on. */
const THEN_SILENT = String.raw`${REFUSED}\n@sleep waiting`;

it("asks an agent that ended its turn on a refusal to go on, as part of the same turn", async () => {
  const result = await makeDriver({ ways: { endsOnRefusal: true } }).runTurn(
    turn(work.dir, REFUSED),
  );
  // The scripted agent answers a prompt without an order with the prompt.
  expect(result.text).toContain("Your turn is not over.");
  expect(result.text).toContain("- git push origin main: ");
  expect(result.stopReason).toBe("end_turn");
  // The refusal is in the record of the turn.
  expect(result.toolCalls).toMatchObject([
    { command: "git push origin main", permission: "denied" },
  ]);
  // The tokens of both answers.
  expect(result.usage).toMatchObject({ inputTokens: 20, outputTokens: 10 });
});

it("asks nothing of an agent that wrote its reply after the refusal, nor of one that was refused nothing", async () => {
  const driver = makeDriver({ ways: { endsOnRefusal: true } });
  const replied = await driver.runTurn(
    turn(work.dir, "@tool execute git push origin main"),
  );
  expect(replied.text).toBe("DENIED(no)");
  expect(replied.usage).toMatchObject({ inputTokens: 10 });
  const allowed = await driver.runTurn(
    turn(work.dir, "@tool-ends execute echo hello"),
  );
  expect(allowed.text).toBe("ALLOWED");
});

it("leaves the turn of every other agent as it ended", async () => {
  const result = await makeDriver({}).runTurn(turn(work.dir, REFUSED));
  expect(result.text).toBe("");
  expect(result.usage).toMatchObject({ inputTokens: 10 });
});

it("ends on a cancel while the agent goes on, and sends nothing more", async () => {
  const cancel = new AbortController();
  const said: string[] = [];
  // The first text is that of the second answer: the first one had none.
  const onEvent = (event: HarnessEvent) => {
    if (event.type !== "text") return;
    said.push(event.text);
    cancel.abort();
  };
  await expect(
    makeDriver({ ways: { endsOnRefusal: true } }, { onEvent }).runTurn(
      turn(work.dir, THEN_SILENT, { signal: cancel.signal }),
    ),
  ).rejects.toMatchObject({ code: "cancelled" });
  expect(said).toEqual(["waiting:"]);
});

it("is cut at the turn's limit while the agent goes on", async () => {
  let heardAt: number | undefined;
  const limits: PausableLimits = {
    stallMs: 300,
    // The limit runs from the text of the second answer, however late the machine is with it.
    paused: (since) =>
      heardAt === undefined ? Date.now() - since : Math.max(0, heardAt - since),
  };
  const onEvent = ({ type }: HarnessEvent) => {
    if (type === "text") heardAt ??= Date.now();
  };
  await expect(
    makeDriver({ ways: { endsOnRefusal: true } }, { onEvent }).runTurn(
      turn(work.dir, THEN_SILENT, { limits }),
    ),
  ).rejects.toMatchObject({ code: "timeout" });
  expect(heardAt).toBeDefined();
});
