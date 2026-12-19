/**
 * A factory with a review loop (review sends work back to implement), run with the scripted fake
 * agent: the real event order of a loop, denied tool calls and denied commands, for the improve
 * tests.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { reply, type FakeRule } from "../../src/exec/fake-agent.js";
import type { ToolCallRecord } from "../../src/model/types.js";

export const LOOP_NAME = "loop-factory";
export const LOOP_WHEN = "The reviewer asked for changes.";

export function writeLoopFactory(dir: string): string {
  const write = (rel: string, text: string) => {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), text);
  };
  write(
    "factory.yaml",
    `schemaVersion: "0.2.0"
name: ${LOOP_NAME}
repositories: []
workerDefaults:
  model: test-model
x-ofs:
  improve:
    minSignals: 3
    minTasks: 2
blueprint:
  worker: foreman
  start:
    to: implement
  stages:
    implement:
      worker: implementer
      prompt: Make the change.
      outputs: A summary of the change.
      to: review
    review:
      worker: reviewer
      prompt: Review the change.
      outputs: Findings, and whether the change is approved.
      to:
        - stage: implement
          when: ${LOOP_WHEN}
        - stage: end
          when: The reviewer approved.
`,
  );
  write(
    "workers/foreman/worker.md",
    "---\nworkerRole: foreman\n---\nYou run the factory.\n",
  );
  write(
    "workers/implementer/worker.md",
    "---\ndescription: Implements changes.\n---\nYou implement changes.\n",
  );
  write(
    "workers/reviewer/worker.md",
    "---\ndescription: Reviews changes.\n---\nYou review changes.\n",
  );
  return dir;
}

export interface LoopScript {
  /** The reviewer's findings on the visit that asks for changes. */
  findings?: (visit: number) => string;
  /** Visits of review that ask for changes (default 1: approve on the second). */
  rounds?: number;
  /** Tool calls the implementer reports, per visit. */
  implementCalls?: (visit: number, cwd: string) => ToolCallRecord[];
}

/** Review asks for changes on the first `rounds` visits (with `findings`), then approves. */
export function loopRules(script: LoopScript = {}): FakeRule[] {
  const findings =
    script.findings ??
    ((v: number) => `visit ${v}: the error message is missing`);
  const rounds = script.rounds ?? 1;
  return [
    {
      kind: "stage",
      stage: "implement",
      reply: (t) =>
        reply.done(
          { summary: `implemented (visit ${t.meta.visit ?? "?"})` },
          {
            toolCalls: script.implementCalls?.(t.meta.visit ?? 1, t.cwd) ?? [],
          },
        ),
    },
    {
      kind: "stage",
      stage: "review",
      reply: (t) =>
        (t.meta.visit ?? 1) <= rounds
          ? reply.done({
              approved: false,
              findings: findings(t.meta.visit ?? 1),
            })
          : reply.done({ approved: true, findings: "looks good" }),
    },
    // Edge turns carry no visit: the review's latest output is in the prompt.
    {
      kind: "edge",
      stage: "review",
      reply: (t) =>
        reply.edge(t.prompt.includes("looks good") ? 2 : 1, "scripted"),
    },
  ];
}
