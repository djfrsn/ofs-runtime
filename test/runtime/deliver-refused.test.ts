/**
 * What a delivery does after an error of the forge (docs/delivery.md, "What is tried again"): one
 * that a new try cannot change stops the task at once, any other is tried again, and a check is not
 * run again for a commit it passed on. The scripted agent, a fake `gh` and a local bare repository.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { requiredFacts } from "../../src/autonomy/facts.js";
import type { OfsEvent } from "../../src/exec/events.js";
import { stageVisits } from "../../src/numbers/visits.js";
import { renderTextSummary } from "../../src/proof/sheet.js";
import {
  emptyVisitDetail,
  foldVisitDetail,
} from "../../src/ui/server/api/visit-fold.js";
import { BESIDE } from "../helpers/beside.js";
import { editsPr, openPr, type GhReply } from "../helpers/fake-gh.js";
import {
  checked,
  FEATURE,
  logOf,
  pushed,
  setup,
  type Script,
  type Setup,
} from "./deliver-sync-setup.js";
import { cli, present, taskIdFrom, useTemp } from "./helpers.js";

const temp = useTemp("file");
const PR_URL = "https://github.com/example/demo-app/pull/9";
const EDITS = editsPr(PR_URL);

/** `gh pr edit` failing with this text. */
const edits = (stderr: string, once = false): GhReply => ({
  match: ["pr", "edit"],
  stderr: `${stderr}\n`,
  exitCode: 1,
  once,
});

/** What an old `gh` says of github.com. */
const TOO_OLD = edits(
  "GraphQL: Projects (classic) is being deprecated in favor of the new Projects experience. (repository.pullRequest.projectCards)",
);

/** A task whose pull request is open and whose `gh pr edit` answers as given. */
async function run(replies: GhReply[], limits?: Script["limits"]) {
  const script: Script = { files: FEATURE };
  if (limits !== undefined) script.limits = limits;
  const s = await setup(temp, script);
  s.gh.script([openPr(9, PR_URL), ...replies]);
  const ran = await cli(["run", "Add the feature."], s.opts);
  return { s, ran, id: taskIdFrom(ran.out) };
}

const tries = (s: Setup) =>
  s.gh.calls().filter(({ args }) => args[1] === "edit").length;

const turns = (s: Setup) =>
  s.drivers.calls().filter(({ meta }) => meta.stage === "deliver").length;

/** Per `check.ran`, whether it counts an earlier pass. */
const counted = (events: readonly OfsEvent[]) =>
  events.flatMap((e) =>
    e.type === "check.ran" ? [e.payload.passedBefore !== undefined] : [],
  );

describe("a delivery the forge refuses for good", BESIDE, () => {
  it("is not tried again, says why and what to do, and ofs retry delivers the finished work", async () => {
    const { s, ran, id } = await run([TOO_OLD]);
    expect(ran.code).toBe(1);
    expect([tries(s), turns(s), s.checks().length]).toEqual([1, 1, 1]);
    const shown = (await cli(["show", id], s.opts)).out;
    for (const text of [ran.out, shown]) {
      expect(text).toContain("Projects (classic) is being deprecated");
      expect(text).toContain("install a newer one from cli.github.com");
      expect(text).toContain("it was not tried again");
      expect(text).toContain(`ofs retry ${id}`);
    }

    s.gh.script([openPr(9, PR_URL), EDITS]);
    const retried = await cli(["retry", id], s.opts);
    expect(retried.out, retried.err).toContain("completed");
    // No turn, and no second run of the check: the commit is the same.
    expect([turns(s), s.checks().length]).toEqual([1, 1]);
    const events = logOf(s, id);
    expect(counted(events)).toEqual([false, true]);
    const [first, second] = events.filter((e) => e.type === "check.ran");
    expect(second?.type === "check.ran" && second.payload.passedBefore).toBe(
      first?.id,
    );
    expect(pushed(events)).toEqual([checked(events)[0]]);
    expect((await cli(["log", id], s.opts)).out).toContain(
      "check check: passed before on this commit, not run again",
    );
  });

  it("runs the check again when the target moved before the retry", async () => {
    const { s, id } = await run([TOO_OLD]);
    s.moveMain({ "vendor/other.txt": "x\n" });
    s.gh.script([openPr(9, PR_URL), EDITS]);
    const retried = await cli(["retry", id], s.opts);
    expect(retried.out, retried.err).toContain("completed");
    const events = logOf(s, id);
    const last = present(pushed(events).at(-1), "the pushed commit");
    expect(s.checks().map(({ head }) => head)).toEqual([
      checked(events)[0],
      last,
    ]);
    expect(last).not.toBe(checked(events)[0]);
  });
});

it("names the right that is missing, not another sign-in, when the token may not do it", async () => {
  const { s, ran } = await run([
    edits("GraphQL: Resource not accessible by personal access token"),
  ]);
  expect(ran.code).toBe(1);
  expect(tries(s)).toBe(1);
  expect(ran.out).toContain("give it the right to push");
  expect(ran.out).not.toContain("gh auth login");
});

describe("a delivery that meets an error that passes", BESIDE, () => {
  it.each([
    ["with rework and sync", {}],
    ["with neither", { plain: true }],
  ])(
    "is tried again and goes on, and the check ran once (%s)",
    async (_, limits) => {
      const { s, ran, id } = await run(
        [edits("error connecting to api.github.com", true), EDITS],
        limits,
      );
      expect(ran.code, ran.out + ran.err).toBe(0);
      expect(ran.out).toContain("completed");
      expect([tries(s), turns(s), s.checks().length]).toEqual([2, 2, 1]);
      const events = logOf(s, id);
      expect(counted(events)).toEqual([false, true]);
      // Both name the commit that was delivered.
      const commit = present(pushed(events).at(-1), "the pushed commit");
      expect(checked(events)).toEqual([commit, commit]);
      // The description still says that the check passed on what is delivered.
      const edit = present(s.gh.calls().at(-1), "the last gh call").args;
      const body = readFileSync(
        present(edit[edit.indexOf("--body-file") + 1], "the body file"),
        "utf8",
      );
      expect(body).toContain("- [x] check check: `node ");
    },
  );

  it("counts the check once wherever its runs are counted", async () => {
    const { s, id } = await run([
      edits("error connecting to api.github.com", true),
      EDITS,
    ]);
    const events = logOf(s, id);
    expect(counted(events)).toEqual([false, true]);
    const times = (await cli(["show", id, "--times"], s.opts)).out;
    expect(times).toContain("deliver/check: 1 run, 0 failed");
    expect(times).toMatch(/ 1 check run\n/);
    expect(renderTextSummary(events)).toContain("checks run: 1, passed: 1");
    expect(requiredFacts(["checks-passed-first-run"], events)).toMatchObject([
      { holds: true, detail: "1 check run, none failed" },
    ]);
    expect(stageVisits(events).flatMap((v) => v.checks)).toMatchObject([
      { name: "check", passed: true, runs: 1 },
    ]);
    const detail = emptyVisitDetail();
    for (const event of events) foldVisitDetail(detail, event.type, event);
    expect(detail.checks.map(({ runs }) => runs.length)).toEqual([1]);
  });

  it("is tried up to the limit of attempts when nobody knows the error", async () => {
    const { s, ran } = await run([edits("nobody has seen this")]);
    expect(ran.code).toBe(1);
    expect(tries(s)).toBeGreaterThan(1);
    expect(tries(s)).toBe(turns(s));
    expect(s.checks()).toHaveLength(1);
    expect(ran.out).toContain("gave up after");
  });
});
