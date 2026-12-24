/** What the Settings page says of the server's answer. */
import { expect, test } from "vitest";
import type { AgentData, RegisteredData } from "./reads.ts";
import { SET_UP } from "./seed.ts";
import {
  agentState,
  agentWords,
  delegateWords,
  folderWords,
  harnessWords,
  runnerWords,
  sinceWords,
  sourceWords,
  targetWords,
} from "./words.ts";

const agent = (other: Partial<AgentData>): AgentData => ({
  type: "claude-code",
  program: true,
  chosen: false,
  setUp: true,
  ...other,
});

test("an agent is set up, not set up, or its program is missing: never signed in", () => {
  expect(agentState(agent({}))).toEqual({
    text: "Set up",
    state: "ok",
    icon: "check",
  });
  expect(agentState(agent({ setUp: false }))).toEqual({ text: "Not set up" });
  expect(agentState(agent({ program: false }))).toEqual({
    text: "Program not found",
    state: "fail",
    icon: "close",
  });
});

test("a credential is said by the names of variables", () => {
  const own = { metered: false, notPassed: [] };
  expect(agentWords(agent({ credential: own }))).toBe(
    "Credential: its own sign-in, no variable is passed.",
  );
  expect(
    agentWords(
      agent({
        chosen: true,
        credential: {
          used: "CLAUDE_CODE_OAUTH_TOKEN",
          metered: false,
          notPassed: ["ANTHROPIC_API_KEY"],
        },
      }),
    ),
  ).toBe(
    "Runs the workers that name no agent. Credential: CLAUDE_CODE_OAUTH_TOKEN; ANTHROPIC_API_KEY set and not passed.",
  );
  expect(
    agentWords(
      agent({
        credential: { used: "CODEX_API_KEY", metered: true, notPassed: [] },
      }),
    ),
  ).toBe("Credential: CODEX_API_KEY, an API key billed by use.");
  expect(agentWords(agent({}))).toBe("An agent the machine config adds.");
});

test("a role's agent and model, the model by name, by its variable, or the agent's own", () => {
  expect(
    targetWords({
      adapter: "codex",
      model: "model-review",
      reasoningLevel: "high",
    }),
  ).toBe("codex · model-review · reasoning high");
  expect(targetWords({ adapter: "codex", modelBy: "OFS_CODEX_MODEL" })).toBe(
    "codex · the model OFS_CODEX_MODEL names",
  );
  expect(targetWords({ adapter: "opencode" })).toBe(
    "opencode · the agent's own default model",
  );
});

const registered = (other: Partial<RegisteredData>): RegisteredData => ({
  id: "web-1a2b3c4d",
  name: "web",
  folder: { in: "elsewhere" },
  ...other,
});

test("where a factory is, without a folder of this machine", () => {
  expect(
    folderWords(registered({ folder: { in: "home", path: "web/factory" } })),
  ).toEqual({
    text: "web/factory",
    mono: true,
    under: "In the runtime's home",
  });
  expect(
    folderWords(registered({ folder: { in: "home", path: "" } })).text,
  ).toBe(".");
  expect(
    folderWords(
      registered({
        folder: { in: "repository", repository: "example-org/web", path: "" },
      }),
    ),
  ).toEqual({
    text: "example-org/web",
    mono: true,
    under: "The root of the repository's checkout",
  });
  expect(
    folderWords(
      registered({
        folder: {
          in: "repository",
          repository: "example-org/web",
          path: "factory",
        },
      }),
    ).under,
  ).toBe("factory, in the repository's checkout");
  expect(folderWords(registered({}))).toEqual({
    text: "Outside the runtime's home",
    mono: false,
  });
  expect(sourceWords(registered({}))).toBe("Working tree");
  expect(sourceWords(registered({ branch: "origin/main" }))).toBe(
    "Branch origin/main",
  );
});

test("what a delegate may do, rule by rule", () => {
  expect(
    delegateWords({
      name: "desk-bot",
      gates: [
        { factory: "web", gate: "ship", answers: ["approve", "reject"] },
        { factory: "docs", gate: "review", stage: "check" },
      ],
      accept: ["web"],
      commands: [],
    }),
  ).toBe(
    "answers ship in web with approve or reject; answers review of check in docs; accepts changed files in web",
  );
  expect(
    delegateWords({ name: "idle", gates: [], accept: [], commands: [] }),
  ).toBe("No rule: it may do nothing");
});

test("the commands a delegate was given stand beside its gates, each with its factory", () => {
  expect(
    delegateWords({
      name: "desk-bot",
      gates: [{ factory: "web", gate: "ship" }],
      accept: [],
      commands: [
        { factory: "web", commands: ["retry", "say"] },
        { factory: "docs", commands: ["cancel"] },
        { factory: "shop", commands: ["retry", "cancel", "say"] },
      ],
    }),
  ).toBe(
    "answers ship in web; runs retry and say in web; runs cancel in docs; runs retry, cancel and say in shop",
  );
});

test("the runner, and since when", () => {
  expect(runnerWords(SET_UP)).toBe("pid 48213 · started 3h ago");
  expect(
    runnerWords({ ...SET_UP, runner: { alive: true, slotsUsed: 0 } }),
  ).toBe("pid unknown");
  expect(
    runnerWords({ ...SET_UP, runner: { alive: false, slotsUsed: 0 } }),
  ).toBe("Not running");
  expect(sinceWords(SET_UP.now, SET_UP.now)).toBe("now");
  expect(sinceWords("2026-01-14T09:00:00.000Z", SET_UP.now)).toBe("yesterday");
});

test("how the agent of workers that name none was chosen", () => {
  const harness = { type: "codex", usable: true } as const;
  const said = (
    source: "configured" | "env" | "detected" | "default",
    by?: string,
  ) =>
    harnessWords({
      ...SET_UP,
      harness: { ...harness, source, ...(by !== undefined && { by }) },
    });
  expect(said("configured")).toBe("codex, set in the machine config");
  expect(said("env", "OFS_HARNESS")).toBe("codex, named by OFS_HARNESS");
  expect(said("env")).toBe("codex, named by a variable");
  expect(said("detected", "CODEX_API_KEY")).toBe(
    "codex, found set up by CODEX_API_KEY",
  );
  expect(said("detected")).toBe("codex, found set up");
  expect(said("default")).toBe("codex, the default: none was found set up");
  const { harness: _, ...without } = SET_UP;
  expect(harnessWords(without)).toBe("");
});
