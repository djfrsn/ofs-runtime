// @module-tag protection
/**
 * Which commits of main .github/workflows/ci.yml tests, played with its own expressions: each landing
 * starts the run of its push and that of its pull request, which the forge calls merged by then and
 * puts on `refs/heads/main` too (docs/delivery.md, "After the merge").
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { expect, it } from "vitest";
import { parse } from "yaml";
import { z } from "zod";

const ci = z
  .object({
    concurrency: z.object({ group: z.string() }),
    jobs: z.record(z.string(), z.object({ if: z.string() })),
  })
  .parse(
    parse(
      readFileSync(
        fileURLToPath(
          new URL("../../.github/workflows/ci.yml", import.meta.url),
        ),
        "utf8",
      ),
    ),
  );

/** What the expressions read of a run. */
interface Started {
  event_name: "push" | "pull_request";
  ref: string;
  head_ref: string;
  run_id: number;
  run_attempt: number;
  event: { pull_request: { head: { repo: { fork: boolean } } } };
}

const Value = z.union([z.string(), z.number(), z.boolean()]);

/** What an expression gives. The operators the workflow uses mean the same in JavaScript. */
function valueOf(expression: string, github: Started) {
  return Value.parse(
    runInNewContext(expression.replace(/^\$\{\{ (.*) \}\}$/, "$1"), {
      github,
      always: () => true,
      startsWith: (all: string, start: string) => all.startsWith(start),
    }),
  );
}

/** A first attempt as the forge starts it: its group, and its jobs that are not skipped. */
function started(
  id: number,
  event: Started["event_name"],
  { ref = "refs/heads/main", head = "ofs/X-greet-t-abc123" } = {},
) {
  const github: Started = {
    event_name: event,
    ref,
    head_ref: event === "push" ? "" : head,
    run_id: id,
    run_attempt: 1,
    event: { pull_request: { head: { repo: { fork: false } } } },
  };
  const group = ci.concurrency.group.replace(/^ci-/, "");
  return {
    id,
    group: `ci-${valueOf(group, github)}`,
    jobs: Object.entries(ci.jobs)
      .filter(([, job]) => valueOf(job.if, github) === true)
      .map(([name]) => name),
  };
}

it("AC1, AC2: of three landings during a run only the last is tested, once that run has ended", () => {
  const starts = [1, 2, 3, 4].flatMap((landing) => [
    started(landing * 10, "push"),
    started(landing * 10 + 1, "pull_request"),
  ]);
  // The forge's rule: one run of a group goes on, and one waits until another comes.
  const going = new Map<string, number>();
  const waiting = new Map<string, number>();
  for (const { id, group } of starts)
    (going.has(group) ? waiting : going).set(group, id);
  expect(going.get("ci-main")).toBe(10);
  expect(waiting).toEqual(new Map([["ci-main", 40]]));
  // Every run that does anything is in that group, so no two go on at once.
  const works = starts.filter(({ jobs }) => jobs.length > 0);
  expect(works.map(({ id }) => id)).toEqual([10, 20, 30, 40]);
  for (const { group, jobs } of works) {
    expect(group).toBe("ci-main");
    expect(jobs).toEqual(Object.keys(ci.jobs));
  }
});

it("AC2: a person's pull request is tested while it is open, and not once it is merged", () => {
  const head = "greet-louder";
  expect(started(1, "pull_request", { head }).jobs).toEqual([]);
  const open = started(1, "pull_request", { head, ref: "refs/pull/7/merge" });
  expect(open.group).toBe("ci-1");
  expect(open.jobs).toEqual(expect.arrayContaining(["test", "test-windows"]));
  expect(open.jobs).not.toContain("browser-tests");
});
