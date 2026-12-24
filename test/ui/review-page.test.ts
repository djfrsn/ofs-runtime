/**
 * The reviews of a task as one page (`GET /api/task/<id>/review`): the document a delivery may
 * publish with the pull request, written from the task's log when it is asked for and served the
 * way the evidence sheet is, under the sheet's policy. A task without a review round has none,
 * and the course of a task says a review was made exactly where this page is there.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { NewEvent } from "../../src/exec/events.js";
import type { Json } from "../../src/model/types.js";
import { SHEET_CSP } from "../../src/ui/server/http.js";
import type { TaskCourseResponse } from "../../src/ui/server/api/course-types.js";
import {
  FIXTURE_HOOK_MS,
  http,
  idOf,
  json,
  makeFixture,
  serve,
  type Fixture,
  type Running,
} from "./helpers.js";
import { usePullHome } from "./pull-home.js";

let fixture: Fixture;
let ui: Running;
let port: number;

beforeAll(async () => {
  fixture = await makeFixture();
  ui = await serve(fixture);
  port = ui.server.port;
}, FIXTURE_HOOK_MS);

afterAll(async () => {
  await ui?.close();
  fixture?.cleanup();
});

const tasks = (role: string) => idOf(fixture.manifest.tasks, role);
const pageOf = (task: string, at = port) =>
  http(at, `/api/task/${task}/review`);

describe("GET /api/task/<id>/review", () => {
  it("serves the reviews of a task as a document of its own, under the sheet's policy", async () => {
    const page = await pageOf(tasks("proof"));
    expect(page.status).toBe(200);
    expect(page.headers["content-type"]).toBe("text/html; charset=utf-8");
    // No script, nothing over the network, framed by this origin alone.
    expect(page.headers["content-security-policy"]).toBe(SHEET_CSP);
    expect(page.headers["x-frame-options"]).toBe("SAMEORIGIN");
    expect(page.headers["x-content-type-options"]).toBe("nosniff");
    expect(page.headers["cache-control"]).toBe("no-store");
    expect(page.body).toContain("<!DOCTYPE html>");
    expect(page.body).toContain(`Reviews of task ${tasks("proof")}`);
    expect(page.body).toContain("1 review(s) by 1 review stage(s)");
    expect(page.body).toContain(
      '<span class="verdict approved">approved</span>',
    );
    expect(page.body).not.toMatch(/<script/i);
    expect(page.body).not.toMatch(/(?:src|href)\s*=\s*["']https?:/i);
  });

  it("refuses a task that was not reviewed, an unknown task and an id that is not one", async () => {
    const none = await pageOf(tasks("waiting"));
    expect(none.status).toBe(404);
    expect(none.body).toContain("no review round");
    // A sheet is no review: this task has the one and not the other.
    expect((await pageOf(tasks("proofWaiting"))).status).toBe(404);
    expect((await pageOf("t-zzzzzz")).status).toBe(404);
    expect((await pageOf("not-a-task")).status).toBe(400);
  });

  it("is a GET-only route like every other", async () => {
    for (const method of ["POST", "DELETE"]) {
      const path = `/api/task/${tasks("proof")}/review`;
      expect((await http(port, path, { method })).status, method).toBe(405);
    }
  });

  it("is there for exactly the tasks whose course says a review was made", async () => {
    const reviewed: string[] = [];
    for (const task of new Set(Object.values(fixture.manifest.tasks))) {
      const { visits } = await json<TaskCourseResponse>(
        port,
        `/api/task/${task}/course`,
      );
      // What the page of a task reads to list the entry: a verdict, and no skipping.
      const made = visits.some(
        ({ review }) =>
          review?.verdict !== undefined && review.skipped === undefined,
      );
      expect((await pageOf(task)).status, task).toBe(made ? 200 : 404);
      if (made) reviewed.push(task);
    }
    expect(reviewed.length).toBeGreaterThan(0);
  });
});

const accepted = (visit: number, outputs: Record<string, Json>): NewEvent => ({
  type: "output.accepted",
  payload: { visit, attempt: 1, outputs },
});

const FINDING = {
  file: "src/search/swap.ts",
  line: 41,
  severity: "high",
  description: "The old index is <b>dropped</b> before the new one is whole.",
  blocks: "request",
};

describe("the page of a task's reviews, as its log grows", () => {
  const pullHome = usePullHome();

  it("is written again from the log each time: a later round is on it, and what a reviewer wrote is text", async () => {
    const home = await pullHome(
      [],
      [
        {
          type: "review.skipped",
          payload: { visit: 1, tier: "low", reason: "low risk" },
        },
        accepted(1, { verdict: "approved", findings: [], skipped: true }),
      ],
    );
    // A review that was skipped is no round: there is nothing to show yet.
    expect((await pageOf(home.task, home.port)).status).toBe(404);
    await home.write([
      accepted(2, { verdict: "changes_requested", findings: [FINDING] }),
    ]);
    const first = await pageOf(home.task, home.port);
    expect(first.status).toBe(200);
    expect(first.body).toContain("1 review(s) by 1 review stage(s)");
    expect(first.body).toContain("src/search/swap.ts");
    // Markup in a finding is written out, never made part of the page.
    expect(first.body).toContain("&lt;b&gt;dropped&lt;/b&gt;");
    expect(first.body).not.toContain("<b>dropped</b>");
    await home.write([accepted(3, { verdict: "approved", findings: [] })]);
    const second = await pageOf(home.task, home.port);
    expect(second.body).toContain("2 review(s) by 1 review stage(s)");
  });
});
