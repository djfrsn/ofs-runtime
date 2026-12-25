/**
 * What the tests of `AcpAgentDriver` share (`driver.test.ts`): one driver, and so its one agent
 * process, for the tests that need nothing but an agent, and a driver of its own for a test that
 * needs more.
 */
import { afterAll, beforeAll, type TestContext } from "vitest";
import type { AdapterConfig } from "../../src/harness/adapters.js";
import {
  AcpAgentDriver,
  type AcpAgentDriverOptions,
} from "../../src/harness/driver.js";
import type { HarnessEvent } from "../../src/harness/events.js";
import { MemorySessionTable } from "../../src/harness/session-table.js";
import { mockAdapter, tempDir } from "./helpers.js";

const PARENT_ENV = {
  PATH: process.env["PATH"] ?? "",
  HOME: process.env["HOME"] ?? "",
  ANTHROPIC_API_KEY: "test-not-a-key",
  ANTHROPIC_AUTH_TOKEN: "test-not-a-token",
  OPENAI_API_KEY: "test-not-a-key",
  ANTHROPIC_BASE_URL: "http://127.0.0.1:9",
  CLAUDE_CODE_USE_BEDROCK: "1",
  CLAUDECODE: "1",
  CLAUDE_CODE_ENTRYPOINT: "cli",
  CLAUDE_CODE_SESSION_ID: "parent-session",
};

export let work: ReturnType<typeof tempDir>;
export let state: ReturnType<typeof tempDir>;
export let shared: AcpAgentDriver;
/** The sessions of the shared driver; a driver that is closed before it goes on has them too. */
export const sharedTable = new MemorySessionTable();
/** What the shared driver told, and who listens to it. */
export const events: HarnessEvent[] = [];
export const listeners = new Set<(event: HarnessEvent) => void>();

beforeAll(() => {
  work = tempDir("work");
  state = tempDir("state");
  shared = driverOf(mockAdapter(state.dir), {
    sessions: sharedTable,
    onEvent: (event) => {
      events.push(event);
      for (const listener of listeners) listener(event);
    },
    prices: {
      models: {
        "gpt-5.6-luna": { input: 0.2, cachedInput: 0.02, output: 1.2 },
      },
      // The mock reports its own name for the model, as Claude Code does (docs/harness.md).
      aliases: { mock: { "mock-large": "gpt-5.6-luna" } },
    },
  });
});

afterAll(async () => {
  await shared.close();
  work.cleanup();
  state.cleanup();
});

function driverOf(
  adapter: AdapterConfig,
  options: Partial<AcpAgentDriverOptions>,
): AcpAgentDriver {
  return new AcpAgentDriver({
    adapters: { mock: adapter },
    env: PARENT_ENV,
    ...options,
  });
}

/** A driver of one test alone, closed when that test ends. */
export function makeDriver(
  { onTestFinished }: TestContext,
  adapter: AdapterConfig = mockAdapter(state.dir),
  options: Partial<AcpAgentDriverOptions> = {},
): AcpAgentDriver {
  const driver = driverOf(adapter, options);
  onTestFinished(() => driver.close());
  return driver;
}

let keys = 0;

/** The key of a session no other test has. */
export function newKey(): string {
  keys += 1;
  return `task-1:coder-${keys}`;
}
