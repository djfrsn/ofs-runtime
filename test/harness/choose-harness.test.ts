/**
 * Which agent a machine is set up for (`chooseHarness`, 772) and the home's env
 * file (`withEnvFile`). Only names are looked at: every value here is made up.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { withEnvFile } from "../../src/exec/home.js";
import { builtinAdapters } from "../../src/harness/adapters.js";
import {
  chooseHarness,
  defaultModels,
  defaultRole,
  harnessProblem,
  harnessText,
  harnessVariables,
} from "../../src/harness/env.js";
import { priceOf, resolvePrices } from "../../src/harness/prices.js";
import {
  configPath,
  readConfig,
  writeConfig,
} from "../../src/registry/config.js";
import { useTemp } from "../runtime/helpers.js";

const temp = useTemp();

/** The built-in presets' `stripEnv`, as a machine with no adapter override has them. */
const here = (type: string) => ({
  known: builtinAdapters()[type] !== undefined,
  strip: builtinAdapters()[type]?.stripEnv ?? [],
  missing: () => undefined,
});
const choose = (env: NodeJS.ProcessEnv, configured?: string) =>
  chooseHarness(configured, env, here);

const CLAUDE = { implementer: "opus", reviewer: "sonnet", other: "sonnet" };
const CODEX = {
  implementer: "gpt-6.3-astra",
  reviewer: "gpt-6.3-astra",
  other: "gpt-6.1-terra",
};
const LOCAL = "local/made-up-model";
const SERVED = { implementer: LOCAL, reviewer: LOCAL, other: LOCAL };
const OPENCODE = { OFS_USE_OPENCODE: "1", OFS_OPENCODE_MODEL: LOCAL };

/** A machine with every program but Codex's. */
const withoutCodex = (type: string) => ({
  known: true,
  strip: [],
  missing: () => (type === "codex" ? "codex-acp not found on PATH" : undefined),
});

describe("chooseHarness", () => {
  it("with nothing set, is claude-code by default", () => {
    expect(choose({})).toEqual({
      type: "claude-code",
      source: "default",
      setUp: ["claude-code"],
      passedOver: [],
      models: { "claude-code": CLAUDE },
    });
  });

  it("takes the first agent a variable names, in the order claude-code, codex, opencode", () => {
    const all = {
      ...OPENCODE,
      CODEX_API_KEY: "x",
      CLAUDE_CODE_OAUTH_TOKEN: "x",
    };
    expect(choose(all)).toMatchObject({
      type: "claude-code",
      source: "detected",
      by: "CLAUDE_CODE_OAUTH_TOKEN",
      setUp: ["claude-code", "codex", "opencode"],
      models: { "claude-code": CLAUDE, codex: CODEX, opencode: SERVED },
    });
    expect(choose({ ...OPENCODE, CODEX_API_KEY: "x" })).toMatchObject({
      type: "codex",
      by: "CODEX_API_KEY",
      setUp: ["codex", "opencode"],
    });
    expect(choose(OPENCODE)).toMatchObject({
      type: "opencode",
      source: "detected",
      by: "OFS_USE_OPENCODE",
      models: { opencode: SERVED },
    });
  });

  it("chooses the first named agent even when its program is missing, and passes over a further one that is", () => {
    // The person named Codex and nothing else: the work is not moved to an agent they did not name.
    expect(
      chooseHarness(undefined, { CODEX_API_KEY: "x" }, withoutCodex),
    ).toMatchObject({ type: "codex", setUp: ["codex"], passedOver: [] });
    // As a second agent it would be given the review, so it must be able to start.
    const choice = chooseHarness(
      undefined,
      { CLAUDE_CODE_OAUTH_TOKEN: "x", CODEX_API_KEY: "x" },
      withoutCodex,
    );
    expect(choice).toMatchObject({
      type: "claude-code",
      setUp: ["claude-code"],
      passedOver: [
        "codex: CODEX_API_KEY is set, but codex-acp not found on PATH",
      ],
    });
    expect(harnessText(choice)).toBe(
      "claude-code (detected: CLAUDE_CODE_OAUTH_TOKEN is set); not used, codex: CODEX_API_KEY is set, but codex-acp not found on PATH",
    );
  });

  it("uses opencode only with its model named: alone it is a problem, beside another agent it is passed over", () => {
    const alone = choose({ OFS_USE_OPENCODE: "1" });
    expect(alone).toMatchObject({
      type: "opencode",
      problem:
        "OFS_OPENCODE_MODEL names no model, and opencode has no default one",
    });
    expect(harnessProblem(alone, ["opencode"])).toBe(alone.problem);
    expect(choose({ CODEX_API_KEY: "x", OFS_USE_OPENCODE: "1" })).toMatchObject(
      {
        type: "codex",
        setUp: ["codex"],
        passedOver: [
          "opencode: OFS_USE_OPENCODE is set, but OFS_OPENCODE_MODEL names no model, and opencode has no default one",
        ],
      },
    );
    // A config that names it is a person's own: their factory or roles name the model.
    expect(choose({}, "opencode").problem).toBeUndefined();
  });

  it("does not count an empty variable, a switch that says no, or a key the adapter removes before the agent starts", () => {
    expect(choose({ CODEX_API_KEY: " ", OFS_USE_OPENCODE: "0" }).source).toBe(
      "default",
    );
    expect(choose({ OFS_USE_OPENCODE: "false" }).source).toBe("default");
    // The presets strip the billing keys (docs/harness.md): such a key would never reach the agent.
    expect(choose({ ANTHROPIC_API_KEY: "x", OPENAI_API_KEY: "x" }).source).toBe(
      "default",
    );
    // A machine that keeps the key (`stripEnv: false`) is set up by it.
    expect(
      chooseHarness(undefined, { OPENAI_API_KEY: "x" }, () => ({
        known: true,
        strip: [],
        missing: () => undefined,
      })),
    ).toMatchObject({ type: "codex", by: "OPENAI_API_KEY" });
  });

  it("lets OFS_DEFAULT_HARNESS win over what is detected, and the machine config over both", () => {
    const env = { CLAUDE_CODE_OAUTH_TOKEN: "x", OFS_DEFAULT_HARNESS: "codex" };
    expect(choose(env)).toMatchObject({
      type: "codex",
      source: "env",
      by: "OFS_DEFAULT_HARNESS",
      setUp: ["codex", "claude-code"],
    });
    expect(choose(env, "opencode")).toMatchObject({
      type: "opencode",
      source: "configured",
      setUp: ["opencode", "claude-code"],
    });
    expect(choose(env, "opencode").by).toBeUndefined();
  });

  it("gives every role of a harness the model its variable names", () => {
    const opus = { implementer: "opus", reviewer: "opus", other: "opus" };
    expect(choose({ OFS_CLAUDE_CODE_MODEL: "opus" }).models).toEqual({
      "claude-code": opus,
    });
  });
});

describe("OFS_HARNESSES", () => {
  it("names the agents a person has, in their order, each set up when its program is here", () => {
    expect(choose({ OFS_HARNESSES: "claude-code, codex" })).toMatchObject({
      type: "claude-code",
      source: "detected",
      by: "OFS_HARNESSES",
      setUp: ["claude-code", "codex"],
    });
    expect(choose({ OFS_HARNESSES: "codex,claude-code" }).type).toBe("codex");
    // An agent a variable names and the list does not comes after the list.
    expect(
      choose({ OFS_HARNESSES: "codex", CLAUDE_CODE_OAUTH_TOKEN: "x" }).setUp,
    ).toEqual(["codex", "claude-code"]);
    // OFS_DEFAULT_HARNESS still says which one makes the change.
    expect(
      choose({
        OFS_HARNESSES: "claude-code,codex",
        OFS_DEFAULT_HARNESS: "codex",
      }).setUp,
    ).toEqual(["codex", "claude-code"]);
  });

  it("is how antigravity is chosen: a Gemini key in the environment chooses nothing", () => {
    expect(choose({ GEMINI_API_KEY: "x", GOOGLE_API_KEY: "x" }).setUp).toEqual([
      "claude-code",
    ]);
    const both = choose({ OFS_HARNESSES: "claude-code,antigravity" });
    expect(both.setUp).toEqual(["claude-code", "antigravity"]);
    expect(defaultRole(both, "reviewer", "claude-code")).toEqual({
      adapter: "antigravity",
      model: "gemini-4-neon",
    });
    expect(
      choose({
        OFS_DEFAULT_HARNESS: "antigravity",
        OFS_ANTIGRAVITY_MODEL: "gemini-helium",
      }).models,
    ).toEqual({
      antigravity: {
        implementer: "gemini-helium",
        reviewer: "gemini-helium",
        other: "gemini-helium",
      },
    });
  });

  it("passes over a listed agent whose program is missing, and fails on a name that is no adapter", () => {
    const choice = chooseHarness(
      undefined,
      { OFS_HARNESSES: "codex,claude-code" },
      withoutCodex,
    );
    expect(choice).toMatchObject({
      type: "claude-code",
      setUp: ["claude-code"],
      passedOver: [
        "codex: OFS_HARNESSES names it, but codex-acp not found on PATH",
      ],
    });
    const typo = choose({ OFS_HARNESSES: "claude-code,codx" });
    expect(typo.type).toBe("claude-code");
    expect(harnessProblem(typo, ["claude-code"])).toBe(
      "OFS_HARNESSES names codx, which is no adapter of this machine",
    );
  });
});

describe("the default of a role", () => {
  const role = (env: NodeJS.ProcessEnv, name: string, author?: string) => {
    const choice = choose(env);
    return defaultRole(choice, name, author ?? choice.type);
  };
  const BOTH = { CLAUDE_CODE_OAUTH_TOKEN: "x", CODEX_API_KEY: "x" };

  it("one agent: the flagship makes the change, the cost-efficient model does the rest, review included", () => {
    expect(
      ["implementer", "worker", "reviewer", "foreman", "judge"].map((name) =>
        role({}, name),
      ),
    ).toEqual([
      { adapter: "claude-code", model: "opus" },
      { adapter: "claude-code", model: "opus" },
      { adapter: "claude-code", model: "sonnet" },
      { adapter: "claude-code", model: "sonnet" },
      { adapter: "claude-code", model: "sonnet" },
    ]);
    const codex = { CODEX_API_KEY: "x" };
    expect(role(codex, "implementer").model).toBe("gpt-6.3-astra");
    expect(role(codex, "reviewer")).toEqual({
      adapter: "codex",
      model: "gpt-6.3-astra",
    });
    expect(role(codex, "reporter").model).toBe("gpt-6.1-terra");
    expect(role(OPENCODE, "implementer")).toEqual({
      adapter: "opencode",
      model: LOCAL,
    });
  });

  it("two agents: the review goes to the other one, on its reviewer model", () => {
    expect(role(BOTH, "implementer")).toEqual({
      adapter: "claude-code",
      model: "opus",
    });
    expect(role(BOTH, "reviewer")).toEqual({
      adapter: "codex",
      model: "gpt-6.3-astra",
    });
    expect(role(BOTH, "foreman").adapter).toBe("claude-code");
    // Wherever a person put the implementer, the reviewer is the other one.
    expect(role(BOTH, "reviewer", "codex")).toEqual({
      adapter: "claude-code",
      model: "sonnet",
    });
    expect(role({ ...BOTH, OFS_DEFAULT_HARNESS: "codex" }, "reviewer")).toEqual(
      { adapter: "claude-code", model: "sonnet" },
    );
  });

  it("opencode reviews another agent's change only when it is the only other one", () => {
    expect(role({ ...BOTH, ...OPENCODE }, "reviewer").adapter).toBe("codex");
    expect(role({ ...BOTH, ...OPENCODE }, "reviewer", "codex").adapter).toBe(
      "claude-code",
    );
    expect(role({ CODEX_API_KEY: "x", ...OPENCODE }, "reviewer")).toEqual({
      adapter: "opencode",
      model: LOCAL,
    });
    // Its own change is reviewed by another agent when there is one.
    expect(
      role(
        { ...BOTH, ...OPENCODE, OFS_DEFAULT_HARNESS: "opencode" },
        "reviewer",
      ).adapter,
    ).toBe("claude-code");
  });

  it("every default model of an agent that reports no cost has a price, and Claude Code's are its own short names", () => {
    // Claude Code reports the cost of a turn itself; for the others the price table gives it.
    for (const [adapter, models] of defaultModels()) {
      for (const id of Object.values(models)) {
        if (adapter === "claude-code")
          expect(["opus", "sonnet", "haiku"], id).toContain(id);
        else
          expect(
            priceOf(resolvePrices(), adapter, id),
            `${adapter} ${id}`,
          ).toBeDefined();
      }
    }
    expect([...defaultModels().keys()]).toEqual([
      "claude-code",
      "codex",
      "antigravity",
    ]);
  });
});

describe("the choice, said and kept", () => {
  it("says the choice in words, with the variable's name and never a value", () => {
    expect(harnessText(choose({ CODEX_API_KEY: "secret-value" }))).toBe(
      "codex (detected: CODEX_API_KEY is set)",
    );
    expect(harnessText(choose({}, "codex"))).toBe(
      "codex (defaultHarness in the machine config)",
    );
    expect(harnessText(choose({}))).toBe(
      "claude-code (the default: no variable says which agent is set up)",
    );
  });

  it("is never written to the machine config by the runtime: only a person's own choice is", () => {
    const env = { OFS_HOME: temp("home"), CODEX_API_KEY: "x" };
    const config = readConfig(env);
    expect(config.defaultHarness).toBe("codex");
    writeConfig(config, env);
    expect(readFileSync(configPath(env), "utf8")).not.toContain(
      "defaultHarness",
    );
    expect(readConfig({ OFS_HOME: env.OFS_HOME }).harness.source).toBe(
      "default",
    );
    config.defaultHarness = "opencode";
    writeConfig(config, env);
    expect(readConfig(env).harness).toMatchObject({
      type: "opencode",
      source: "configured",
    });
  });

  it("every variable it looks at is removed from a test process", () => {
    const setup = readFileSync(
      fileURLToPath(new URL("../helpers/no-default-home.ts", import.meta.url)),
      "utf8",
    );
    for (const name of harnessVariables())
      expect(setup, name).toContain(`"${name}"`);
  });
});

describe("withEnvFile", () => {
  function home(text: string): string {
    const dir = temp("home");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, ".env"), text);
    return dir;
  }

  it("returns the environment as it is when the home has no env file", () => {
    const env = { OFS_HOME: temp("home") };
    expect(withEnvFile(env)).toBe(env);
  });

  it("reads NAME=value lines, with export, quotes, comments and blank lines", () => {
    const dir = home(
      [
        "# my agents",
        "",
        "CODEX_API_KEY=abc",
        'export OFS_CODEX_MODEL="some model"',
        "OFS_USE_OPENCODE = '1'",
        "not a line",
        "1BAD=x",
      ].join("\r\n"),
    );
    expect(withEnvFile({ OFS_HOME: dir })).toEqual({
      OFS_HOME: dir,
      CODEX_API_KEY: "abc",
      OFS_CODEX_MODEL: "some model",
      OFS_USE_OPENCODE: "1",
      // The names the file holds, for the rule on keys (`stripFor`); never a value.
      OFS_ENV_FILE_NAMES: "CODEX_API_KEY,OFS_CODEX_MODEL,OFS_USE_OPENCODE",
    });
  });

  it("never replaces what the real environment holds, and never moves the home", () => {
    const dir = home("CODEX_API_KEY=from-file\nOFS_HOME=/elsewhere\nEMPTY=\n");
    expect(
      withEnvFile({ OFS_HOME: dir, CODEX_API_KEY: "from-shell", EMPTY: "" }),
    ).toEqual({
      OFS_HOME: dir,
      CODEX_API_KEY: "from-shell",
      EMPTY: "",
      OFS_ENV_FILE_NAMES: "CODEX_API_KEY,EMPTY",
    });
  });
});
