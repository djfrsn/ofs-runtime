// @module-tag protection
/**
 * The environment of a proof command: the cleaned environment of every command the runtime runs
 * (`src/exec/command-env.ts`, decision 238), not the runtime's own.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import type { JsonObject } from "../../src/model/types.js";
import {
  evidenceById,
  proofTaskSetup,
  runTask,
  useProofTemp,
} from "./helpers.js";
import { AGENT_SESSION_MARKER } from "../../src/harness/env.js";
import { nodeCheck } from "../helpers/node-check.js";

const t = useProofTemp();
const setup = proofTaskSetup(t);

afterEach(() => {
  vi.unstubAllEnvs();
});

const command = (run: string): JsonObject => ({
  criteria: [
    { id: "c1", text: "criterion c1", proof: { type: "command", run } },
  ],
});

describe("the environment of a proof command", () => {
  it("sees a name the machine passes and not one it does not", async () => {
    vi.stubEnv("OFS_TEST_PASSED", "passed-value");
    vi.stubEnv("OFS_TEST_KEPT_OUT", "kept-out-value");
    const h = setup(
      command(
        nodeCheck(
          "process.env.OFS_TEST_PASSED === 'passed-value' && (process.env.OFS_TEST_KEPT_OUT || '') === '' && (process.env.PATH || '') !== ''",
        ),
      ),
      { executor: { commands: { pass: ["OFS_TEST_PASSED"] } } },
    );
    const { events } = await runTask(h);
    expect(evidenceById(events).get("c1")?.status).toBe("passed");
  });

  it("takes the names from the rule's parent, not from the runtime's process", async () => {
    vi.stubEnv("OFS_TEST_PARENT_ONLY", "");
    const parent = {
      ...process.env,
      OFS_TEST_PARENT_ONLY: "from-parent",
      OFS_TEST_NOT_PASSED: "not-passed",
    };
    const h = setup(
      command(
        nodeCheck(
          "process.env.OFS_TEST_PARENT_ONLY === 'from-parent' && (process.env.OFS_TEST_NOT_PASSED || '') === ''",
        ),
      ),
      {
        executor: { commands: { parent, pass: ["OFS_TEST_PARENT_ONLY"] } },
      },
    );
    const { events } = await runTask(h);
    expect(evidenceById(events).get("c1")?.status).toBe("passed");
  });

  it("never sees a model credential, even when the machine passes it", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "placeholder-not-a-credential");
    vi.stubEnv("OFS_HUMAN_NON_INTERACTIVE", "1");
    // The plan check refuses a command that names the override in full (242).
    const h = setup(
      command(
        nodeCheck(
          `(process.env.ANTHROPIC_API_KEY || '') === '' && Object.keys(process.env).every((k) => k.endsWith('HUMAN_NON_INTERACTIVE') === false) && process.env.${AGENT_SESSION_MARKER} === '1'`,
        ),
      ),
      {
        executor: {
          commands: {
            pass: ["ANTHROPIC_API_KEY", "OFS_HUMAN_NON_INTERACTIVE"],
          },
        },
      },
    );
    const { events } = await runTask(h);
    expect(evidenceById(events).get("c1")?.status).toBe("passed");
  });

  it("runs in a folder that names its task, by which `ofs exec` in it knows the task", async () => {
    // `taskOfFolder` in `src/cli/actions/exec.ts` reads `factories/<factory>/proof/<task>`.
    const h = setup(
      command(
        nodeCheck(
          "((p) => p.some((x, i) => x === 'factories' && p[i + 2] === 'proof' && p[i + 3] === process.env.OFS_TASK_ID))(process.cwd().split(require('path').sep))",
        ),
      ),
    );
    const { events } = await runTask(h);
    expect(evidenceById(events).get("c1")?.status).toBe("passed");
  });
});
