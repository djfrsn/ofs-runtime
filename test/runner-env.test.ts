/**
 * A factory's check may be this suite, and the runtime gives a check its own `OFS_HOME`. A test
 * that forgets to set a home must then still land in the throwaway one of `no-default-home.ts`,
 * and fail there, and not write into the home of the runner at work.
 */
import { readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it, vi } from "vitest";
import { RESERVED_ENV_NAMES } from "../src/exec/command-stage.js";
import { FINALLY_RESERVED_ENV_NAMES } from "../src/exec/finally-steps.js";
import { ofsHome } from "../src/exec/home.js";
import { AMBIENT_AGENT_MARKERS } from "./helpers/no-agent-markers.js";
import { RUNNER_VARIABLES } from "./helpers/runner-env.js";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));

/** What the runtime reads or names and gives no command; the agent markers are cleared elsewhere. */
const NOT_GIVEN = [
  "OFS_ACCESS_TOKEN_SHA256",
  "OFS_ACTOR",
  "OFS_ANTIGRAVITY_MODEL",
  "OFS_CLAUDE_CODE_MODEL",
  "OFS_CODEX_MODEL",
  "OFS_DEFAULT_HARNESS",
  "OFS_ENV_FILE_NAMES",
  "OFS_HARNESSES",
  "OFS_NO_OPEN",
  "OFS_OPENCODE_MODEL",
  "OFS_SCHEMA_FILES",
  "OFS_TELEMETRY",
  "OFS_USE_OPENCODE",
];

// The setup once more, as it runs in a process a runner started. Here and not in a test, because
// it registers a hook.
for (const name of RUNNER_VARIABLES) process.env[name] = "/the/runners/own";
vi.resetModules();
const { HARNESS_VARIABLES } = await import("./helpers/no-default-home.js");

it("leaves a test without a home of its own in the throwaway one", () => {
  expect(HARNESS_VARIABLES).not.toEqual([]);
  expect(RUNNER_VARIABLES.filter((name) => name in process.env)).toEqual([]);
  expect(ofsHome(process.env)).toBe(join(homedir(), ".ofs"));
  expect(homedir()).toContain("ofs-test-userhome-");
});

it("runs before every test file of the suite and of the browser suite", () => {
  for (const config of ["vitest.config.ts", "vitest.browser.config.ts"])
    expect(readFileSync(join(ROOT, config), "utf8")).toContain(
      "test/helpers/no-default-home.ts",
    );
});

it("knows every variable the runtime names", () => {
  const cleared = new Set([...RUNNER_VARIABLES, ...AMBIENT_AGENT_MARKERS]);
  const named = readdirSync(join(ROOT, "src"), {
    recursive: true,
    encoding: "utf8",
  })
    .filter((file) => /\.tsx?$/.test(file))
    .flatMap(
      (file) =>
        readFileSync(join(ROOT, "src", file), "utf8").match(
          /\bOFS_[A-Z][A-Z0-9_]*[A-Z0-9]\b/g,
        ) ?? [],
    );
  const unknown = [
    ...RESERVED_ENV_NAMES,
    ...FINALLY_RESERVED_ENV_NAMES,
    ...named,
  ].filter((name) => !cleared.has(name) && !NOT_GIVEN.includes(name));
  expect(
    [...new Set(unknown)],
    "add it to test/helpers/runner-env.ts when a command is given it",
  ).toEqual([]);
});
