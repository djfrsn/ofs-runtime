/**
 * The setup of a CI job is written once, in `.github/actions/setup`: no workflow sets Node up or
 * installs the packages of app/ itself. What the action runs is held here too, as every job that
 * uses it depends on it.
 */
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { z } from "zod";

const SETUP = "./.github/actions/setup";
const INSTALL = "inputs.install == 'true'";
/** The shell a job's step has by default on each system. */
const SHELL = ["$", "{{ runner.os == 'Windows' && 'pwsh' || 'bash' }}"].join(
  "",
);

const Step = z.object({
  uses: z.string().optional(),
  run: z.string().optional(),
  with: z.record(z.string(), z.unknown()).optional(),
  "working-directory": z.string().optional(),
});
const Workflow = z.object({
  jobs: z.record(z.string(), z.object({ steps: z.array(Step) })),
});
const Action = z.object({
  inputs: z.object({ install: z.object({ default: z.string() }) }),
  runs: z.object({
    using: z.literal("composite"),
    steps: z.array(z.record(z.string(), z.unknown())),
  }),
});

const github = new URL("../../.github/", import.meta.url);

function read(path: string): string {
  return readFileSync(fileURLToPath(new URL(path, github)), "utf8");
}

const files = readdirSync(fileURLToPath(new URL("workflows", github)));
const jobs = files.flatMap((file) =>
  Object.entries(Workflow.parse(parse(read(`workflows/${file}`))).jobs).map(
    ([name, { steps }]) => ({ name, steps }),
  ),
);

/** The jobs that use the action with this value of `install`; undefined is its default. */
function using(install: unknown) {
  return jobs.filter(({ steps }) =>
    steps.some(
      (step) => step.uses === SETUP && step.with?.["install"] === install,
    ),
  );
}

describe("the setup of a CI job", () => {
  it("is Node with npm's cache, then the packages of app/ and of the root unless told not to", () => {
    const action = Action.parse(parse(read("actions/setup/action.yml")));
    expect(action.inputs.install.default).toBe("true");
    expect(action.runs.steps).toEqual([
      {
        uses: expect.stringMatching(/^actions\/setup-node@[0-9a-f]{40}$/),
        with: {
          "node-version": expect.any(Number),
          cache: "npm",
          "cache-dependency-path": "package-lock.json\napp/package-lock.json\n",
        },
      },
      {
        if: INSTALL,
        run: "npm ci",
        "working-directory": "app",
        shell: SHELL,
      },
      { if: INSTALL, run: "npm ci", shell: SHELL },
    ]);
  });

  it("is in no workflow: none sets Node up or installs the packages of app/ itself", () => {
    for (const file of files)
      expect(read(`workflows/${file}`), file).not.toMatch(
        /setup-node|node-version/,
      );
    for (const { name, steps } of jobs)
      expect(
        steps.filter((step) => step["working-directory"] === "app"),
        name,
      ).toEqual([]);
  });

  it("is the step after the checkout in every job that has one, and in no other job", () => {
    for (const { name, steps } of jobs) {
      const uses = steps.map((step) => step.uses ?? "");
      const checkout = uses.findIndex((text) =>
        text.startsWith("actions/checkout@"),
      );
      expect(uses.indexOf(SETUP), name).toBe(
        checkout === -1 ? -1 : checkout + 1,
      );
    }
    expect(
      using(undefined)
        .map(({ name }) => name)
        .toSorted(),
    ).toEqual([
      "browser-tests",
      "linux-app",
      "linux-app-tests",
      "linux-checks",
      "linux-tests",
      "suspect",
      "windows-app",
      "windows-app-tests",
      "windows-checks",
      "windows-tests",
    ]);
  });

  it("leaves the install to a job that installs in another way, as its next step", () => {
    const next = using(false).map(({ name, steps }) => [
      name,
      steps[steps.findIndex((step) => step.uses === SETUP) + 1]?.run,
    ]);
    expect(Object.fromEntries(next)).toEqual({
      check: "npm ci",
      explore: "npm ci",
      "job-times": "npm ci --ignore-scripts",
      "linux-report": "npm ci --ignore-scripts",
      play: "npm ci --ignore-scripts",
      "test-browser": "npm ci --ignore-scripts",
      "windows-report": "npm ci --ignore-scripts",
    });
  });
});
