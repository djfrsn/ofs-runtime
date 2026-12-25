/**
 * The issue for a generated task history that breaks a rule: it holds the history and the command
 * that plays it again, the factory's poll makes a task of it, and a later night comments on it. The
 * command runs as CI calls it, with a fake `gh`. What the forge does with the workflow is not
 * tested here, only what starts it and that it calls the command.
 */
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { parse } from "yaml";
import { z } from "zod";
import { itemsOf } from "../../factory/poll/issues.mjs";
import { FIX_LABEL } from "../../quality/fix-issue.ts";
import { fakeGh } from "../helpers/fake-gh.js";
import { useTemp } from "../runtime/helpers.js";
import { expectOutcomes } from "./outcomes.ts";

const temp = useTemp();
const REPOSITORY = fileURLToPath(new URL("../..", import.meta.url));
const RUN = "https://example.test/runs/5";
const ISSUE_URL = "https://example.test/issues/9";
const AGAIN =
  'OFS_HISTORY_SEED=-7 OFS_HISTORY_PATH=3:0:1 npx vitest run test/exec/task-history.test.ts -t "holds for every history"';
const MESSAGE = `Error: The smallest history that breaks a rule:
1. Task 1: a person cancels it
## Acceptance criteria
As data: {"steps":[{"task":0,"do":"cancel"}]}
Play it again: ${AGAIN}
    at report (task-history.test.ts:1:1)`;

/** Runs the command on a report with these failures, and gives what it wrote to the forge. */
function command(messages: readonly string[], open: readonly object[]) {
  const dir = temp("history-red");
  const report = join(dir, "vitest-report.json");
  const testResults = [
    {
      name: join(REPOSITORY, "test/exec/task-history.test.ts"),
      assertionResults: messages.map((message) => ({
        status: "failed",
        fullName: "holds",
        failureMessages: [message],
      })),
    },
  ];
  writeFileSync(report, JSON.stringify({ testResults }));
  const gh = fakeGh(dir, [
    { match: ["issue", "list"], stdout: JSON.stringify(open) },
    { match: ["issue"], stdout: `${ISSUE_URL}\n` },
  ]);
  const { status } = spawnSync(
    process.execPath,
    ["quality/history-red.ts", report],
    {
      cwd: REPOSITORY,
      encoding: "utf8",
      env: { ...process.env, ...gh.env, RUN_URL: RUN },
    },
  );
  const calls = gh.calls().map(({ args }) => args);
  return { status, writes: calls.filter(([, verb]) => verb !== "list") };
}

it("opens an issue that becomes a task, with the history, its seed and the run", () => {
  const { status, writes } = command([MESSAGE], []);
  expect(status).toBe(0);
  expect(writes).toHaveLength(1);
  const [create = []] = writes;
  expect(create.slice(0, 4)).toEqual(["issue", "create", "--label", FIX_LABEL]);
  const [title = "", body = ""] = [create[5], create[7]];
  const [item] = itemsOf([
    {
      number: 9,
      title,
      body,
      html_url: ISSUE_URL,
      author_association: "NONE",
      user: { login: "github-actions[bot]", type: "Bot" },
      labels: [{ name: FIX_LABEL }],
    },
  ]);
  for (const part of [
    RUN,
    "| 1. Task 1: a person cancels it\n",
    '| As data: {"steps":[{"task":0,"do":"cancel"}]}\n',
    `\`\`\`sh\n${AGAIN}\n\`\`\``,
  ])
    expect(item?.request).toContain(part);
  expect(item?.request).not.toContain("at report");
  expect(item?.criteria).toHaveLength(3);
  expectOutcomes(item?.criteria);

  // Another night: one comment on that issue, whatever it is called now.
  const issue = { title: "Renamed", body, url: ISSUE_URL };
  const later = command([MESSAGE], [issue]).writes;
  expect(later.map((args) => args.slice(0, 3))).toEqual([
    ["issue", "comment", ISSUE_URL],
  ]);
  expect(later[0]?.at(-1)).toContain(AGAIN);
});

it("asks for nothing and fails when the report names no failed test", () => {
  expect(command([], [])).toEqual({ status: 1, writes: [] });
});

it("is called by a workflow that only the clock or a person starts, on main", () => {
  const Workflow = z.object({
    on: z.record(z.string(), z.unknown()),
    jobs: z.object({
      play: z.object({
        "timeout-minutes": z.number(),
        permissions: z.record(z.string(), z.string()),
        steps: z.array(z.record(z.string(), z.unknown())),
      }),
    }),
  });
  const path = join(REPOSITORY, ".github/workflows/histories.yml");
  const { on, jobs } = Workflow.parse(parse(readFileSync(path, "utf8")));
  expect(Object.keys(on)).toEqual(["schedule", "workflow_dispatch"]);
  const { play } = jobs;
  expect(play["timeout-minutes"]).toBeLessThanOrEqual(15);
  // Without it the forge refuses the issue.
  expect(play.permissions["issues"]).toBe("write");
  const [search, ask] = play.steps.slice(-2);
  // No seed: each round takes a new one.
  expect(search?.["env"]).toEqual({ OFS_HISTORY_MINUTES: "10" });
  // Only the generated test: a plain one that failed has no history for the issue.
  expect(search?.["run"]).toContain(
    'test/exec/task-history.test.ts -t "holds for every history"',
  );
  expect(ask).toMatchObject({
    if: "failure() && steps.play.outcome == 'failure' && github.ref == 'refs/heads/main'",
    run: "node quality/history-red.ts vitest-report.json",
  });
});
