/**
 * A small factory with a review stage, a machine config with roles, and fake-agent rules, for
 * the review policy's end-to-end tests (registry, worktree, executor, CLI; no model).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { stringify } from "yaml";
import { expect } from "vitest";
import { reply, type FakeRule } from "../../src/exec/fake-agent.js";
import type { Json, JsonObject } from "../../src/model/types.js";
import { reviewBrief } from "../../src/review/judge.js";
import { defaultReviewRules } from "../../src/review/rules.js";
import { cli, makeRepo } from "../runtime/helpers.js";
import type { Roles } from "./machines.js";

/** The brief of a review by the default rules. */
export const REVIEW_BRIEF = reviewBrief(defaultReviewRules());

/** Text only the implementer's conversation and outputs hold: a reviewer must never see it. */
export const IMPLEMENTER_SUMMARY = "IMPLEMENTER-SUMMARY-7f3a";
export const IMPLEMENTER_CHAT = "IMPLEMENTER-CHAT-91bc";
export const REVIEW_INSTRUCTIONS = "Check the greeting text carefully.";

/** A finding as a test scripts it; one without `blocks` blocks as a criterion not met. */
type ScriptedFinding = JsonObject;

/**
 * A review result in the shape every review has (docs/review.md), from the findings a test
 * scripts: each blocks as `criterion` unless it says otherwise, the first of `ids` is not met
 * when one does, and the verdict is the one the runtime derives. `ids` are the criteria of the
 * task; a task given none has its request as the one criterion, `request`.
 */
export function reviewResult(
  findings: readonly ScriptedFinding[] = [],
  ids: readonly string[] = ["request"],
): JsonObject {
  const all = findings.map((f) => ({ blocks: "criterion", ...f }));
  const unmet = all.some((f) => f.blocks === "criterion");
  const blocking = all.some((f) => f.blocks !== "none");
  return {
    verdict: blocking ? "changes_requested" : "approved",
    criteria: ids.map((id, i) => ({
      id,
      met: !(unmet && i === 0),
      evidence: "scripted",
    })),
    findings: all,
  };
}

/** A review that finds the request done and nothing else. */
export const APPROVED: JsonObject = reviewResult();

export interface ReviewFactorySpec {
  /** `x-ofs.risk` of the factory. Default: medium for every change. */
  risk?: JsonObject;
  /** `x-ofs` of the review stage. Default `{ review: true }`. */
  reviewXofs?: JsonObject;
  /** The text of `review-rules.md`, which the review stage then names as its rules. */
  rules?: string;
  /** Role of the implementer and the reviewer; null for none. */
  implementerRole?: string | null;
  reviewerRole?: string | null;
  /** Role of the foreman. Default null: none, so the factory mixes roles and `roles/partial` fires. */
  foremanRole?: string | null;
  /** `x-ofs.defaults` of the factory. Default: none. */
  defaults?: JsonObject;
  /** `workerDefaults` of the factory. Default: `{ model: "test-model" }`. */
  workerDefaults?: JsonObject;
  /** More keys of the factory's `x-ofs` (e.g. `request`). Default: none. */
  xofs?: JsonObject;
}

/** The `x-role` frontmatter line of a worker: the given role, else the fallback; none for null. */
function roleLine(
  r: string | null | undefined,
  fallback: string | null,
): string {
  const value = r === undefined ? fallback : r;
  return value === null ? "" : `x-role: ${value}\n`;
}

export function writeReviewFactory(
  dir: string,
  spec: ReviewFactorySpec = {},
): string {
  const write = (rel: string, text: string) => {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), text);
  };
  const factory = {
    schemaVersion: "0.2.0",
    name: "review-test",
    repositories: [{ owner: "example-test", name: "app" }],
    workerDefaults: spec.workerDefaults ?? { model: "test-model" },
    "x-ofs": {
      risk: spec.risk ?? { default: "medium" },
      defaults: spec.defaults ?? {},
      ...spec.xofs,
    },
    blueprint: {
      worker: "foreman",
      start: { to: "implement" },
      stages: {
        implement: {
          worker: "implementer",
          prompt: "Make the change and write src/greet.js.",
          outputs: "A summary.",
          to: "review",
        },
        review: {
          worker: "reviewer",
          prompt: REVIEW_INSTRUCTIONS,
          "x-ofs": spec.reviewXofs ?? {
            review: spec.rules === undefined || { rules: "review-rules.md" },
          },
          to: [
            { stage: "implement", when: "The review requested changes." },
            { stage: "end", when: "The review approved the change." },
          ],
        },
      },
    },
  };
  write("factory.yaml", stringify(factory));
  if (spec.rules !== undefined) write("review-rules.md", spec.rules);
  write(
    "workers/foreman/worker.md",
    `---\nworkerRole: foreman\n${roleLine(spec.foremanRole, null)}---\nYou run the factory.\n`,
  );
  write(
    "workers/implementer/worker.md",
    `---\ndescription: Implements.\n${roleLine(spec.implementerRole, "worker")}---\nYou implement changes.\n`,
  );
  write(
    "workers/reviewer/worker.md",
    `---\ndescription: Reviews.\n${roleLine(spec.reviewerRole, "reviewer")}---\nYou review changes.\n`,
  );
  return dir;
}

/** Writes `$OFS_HOME/config.yaml` with these roles (before `ofs register`, which keeps them). */
export function writeRoles(home: string, roles: Roles | undefined): void {
  mkdirSync(home, { recursive: true });
  writeFileSync(
    join(home, "config.yaml"),
    stringify(roles === undefined ? {} : { roles }),
  );
}

/** Implement writes a file and claims things in its summary and its text; review approves; the foreman ends. */
export function reviewRules(
  options: {
    implementOutputs?: JsonObject;
    review?: Json;
    extra?: FakeRule[];
  } = {},
): FakeRule[] {
  return [
    ...(options.extra ?? []),
    {
      kind: "stage",
      stage: "implement",
      reply: reply.done(
        { summary: IMPLEMENTER_SUMMARY, ...options.implementOutputs },
        {
          text: `${IMPLEMENTER_CHAT}: all done, the tests pass.`,
          files: {
            "src/greet.js":
              "export const greet = (name) => `Hello, ${name}!`;\n",
          },
        },
      ),
    },
    {
      kind: "stage",
      stage: "review",
      reply: {
        result: {
          status: "done",
          outputs: options.review ?? APPROVED,
        },
      },
    },
    { kind: "edge", stage: "review", reply: reply.edge(2) },
  ];
}

export interface LogEvent {
  type: string;
  time: string;
  stage?: string;
  worker?: string;
  adapter?: string;
  model?: string;
  payload: Record<string, unknown>;
}

export async function logOf(home: string, taskId: string): Promise<LogEvent[]> {
  const out = await cli(["log", taskId, "--json"], { home });
  return out.out
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l) as LogEvent);
}

/** A temp home with the roles, a checkout, and the factory registered. */
export async function registered(
  temp: (prefix: string) => string,
  roles: Roles | undefined,
  spec: ReviewFactorySpec = {},
): Promise<{ home: string; repo: string; factory: string }> {
  const home = temp("home");
  writeRoles(home, roles);
  const factory = writeReviewFactory(temp("factory"), spec);
  const repo = makeRepo(
    join(temp("app"), "app"),
    "git@github.com:example-test/app.git",
  );
  const reg = await cli(
    ["register", factory, "--checkout", `example-test/app=${repo}`],
    { home },
  );
  expect(reg.code, reg.err + reg.out).toBe(0);
  return { home, repo, factory };
}
