/**
 * The inbox routes: every open gate with what a person needs to answer it, the answered gates in
 * pages, the open-gate count, and the evidence sheet served as its own document under its own
 * Content-Security-Policy (no script, no network, framed only by this server's page).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SHEET_CSP } from "../../src/ui/server/http.js";
import type {
  InboxCountResponse,
  InboxResponse,
  TaskResponse,
} from "../../src/ui/server/api-types.js";
import {
  http,
  json,
  makeFixture,
  serve,
  type Fixture,
  type Running,
  idOf,
  FIXTURE_HOOK_MS,
} from "./helpers.js";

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
const gates = (role: string) => idOf(fixture.manifest.gates, role);

describe("GET /api/inbox", () => {
  it("lists every open gate of every factory, oldest first, with the answer commands", async () => {
    const inbox = await json<InboxResponse>(port, "/api/inbox");
    expect(inbox.now).toBe("2026-03-08T15:00:00.000Z");
    expect(inbox.open.map((g) => g.id)).toEqual([
      gates("waitingShip"),
      gates("proofWaitingPublish"),
      gates("docsWaitingPlan"),
    ]);
    const ship = inbox.open[0];
    expect(ship?.taskId).toBe(tasks("waiting"));
    expect(ship?.gate).toBe("ship");
    expect(ship?.question).toContain("Ship this change to the storefront?");
    expect(ship?.answers).toEqual(["approve", "reject"]);
    expect(ship?.answerCommands).toEqual([
      `ofs answer ${gates("waitingShip")} approve`,
      `ofs answer ${gates("waitingShip")} reject`,
    ]);
    expect(ship?.request).toContain("Add a gift message field to checkout");
  });

  it("gives each open gate the accepted outputs of its stage and the task commits with their paths", async () => {
    const inbox = await json<InboxResponse>(port, "/api/inbox");
    const ship = inbox.open.find((g) => g.id === gates("waitingShip"));
    expect(ship?.outputs?.visit).toBe(1);
    expect(JSON.stringify(ship?.outputs?.outputs)).toContain("Added the field");
    expect(ship?.commits.length).toBeGreaterThanOrEqual(2);
    // The plan stage commits first: the two documents it attached to the task.
    expect(ship?.commits[0]?.paths).toContain("design.html");
    expect(ship?.commits[0]?.stage).toBe("plan");
    const commit = ship?.commits.find((c) => c.stage === "implement");
    expect(commit?.repository).toBe("example-org/storefront");
    expect(commit?.commit).toMatch(/^[0-9a-f]{7,40}$/);
    expect(commit?.paths).toContain("change.txt");
    expect(commit?.pathCount).toBeGreaterThanOrEqual(1);
    expect(commit?.stage).toBe("implement");
  });

  it("says which open gate has an evidence sheet and why the others have none", async () => {
    const inbox = await json<InboxResponse>(port, "/api/inbox");
    const byId = new Map(inbox.open.map((g) => [g.id, g.evidence]));
    expect(byId.get(gates("proofWaitingPublish"))).toEqual({ sheet: true });
    // The storefront factory has no proof plan at all.
    expect(byId.get(gates("waitingShip"))).toEqual({
      sheet: false,
      reason: "no evidence sheet: this task has no proof plan",
    });
    // The docs task is waiting at the gate that would approve its plan.
    expect(byId.get(gates("docsWaitingPlan"))?.sheet).toBe(false);
    const docsPlan = byId.get(gates("docsWaitingPlan"));
    expect(docsPlan?.sheet === false ? docsPlan.reason : undefined).toMatch(
      /nobody has approved it/,
    );
  });

  it("lists answered gates most recent first, with the answer, the words, by, channel and interactive", async () => {
    const inbox = await json<InboxResponse>(port, "/api/inbox");
    expect(inbox.answeredTotal).toBe(9);
    const times = inbox.answered.map((a) => a.answeredAt ?? "");
    expect([...times].toSorted((a, b) => b.localeCompare(a))).toEqual(times);
    const reject = inbox.answered.find((a) => a.id === gates("kickbackReject"));
    expect(reject).toMatchObject({
      taskId: tasks("kickback"),
      gate: "ship",
      choice: "reject",
      text: "The estimate must use the warehouse zone, not the browser locale.",
      channel: "cli",
      interactive: false,
    });
    expect(reject?.by).toBeTypeOf("string");
    expect(reject?.taskTitle).toBe(
      "Show the delivery estimate on the cart page",
    );
    // Every answer of the fixture comes from a non-interactive operator but one, which the
    // fixture records as a person's at a terminal (the completed task's ship gate).
    expect(inbox.answered.filter((a) => a.interactive === false)).toHaveLength(
      8,
    );
    expect(
      inbox.answered.filter((a) => a.interactive === true).map((a) => a.id),
    ).toEqual([gates("completedShip")]);
  });

  it("pages the answered gates and refuses a limit that is not a number", async () => {
    const first = await json<InboxResponse>(port, "/api/inbox?answered=4");
    expect(first.answered).toHaveLength(4);
    expect(first.answeredNext).toBe(4);
    const second = await json<InboxResponse>(
      port,
      `/api/inbox?answered=4&offset=${first.answeredNext}`,
    );
    expect(second.answered).toHaveLength(4);
    expect(second.answeredNext).toBe(8);
    const last = await json<InboxResponse>(
      port,
      `/api/inbox?answered=4&offset=${second.answeredNext}`,
    );
    expect(last.answered).toHaveLength(1);
    expect(last.answeredNext).toBeUndefined();
    const ids = [...first.answered, ...second.answered, ...last.answered].map(
      (a) => a.id,
    );
    expect(new Set(ids).size).toBe(9);
    expect((await http(port, "/api/inbox?answered=nonsense")).status).toBe(400);
  });

  it("counts the open gates for the navigation, and what needs a person for the document title", async () => {
    const count = await json<InboxCountResponse>(port, "/api/inbox/count");
    expect(count.open).toBe(3);
    // One failed task in the fixture: the navigation's badge counts gates, the title counts both.
    expect(count.failed).toBe(1);
    expect(count.needsYou).toBe(4);
  });
});

describe("GET /api/task/<id>/sheet", () => {
  it("serves the evidence sheet of a task with an approved proof plan, with its own policy", async () => {
    const sheet = await http(port, `/api/task/${tasks("proofWaiting")}/sheet`);
    expect(sheet.status).toBe(200);
    expect(sheet.headers["content-type"]).toBe("text/html; charset=utf-8");
    expect(sheet.headers["content-security-policy"]).toBe(SHEET_CSP);
    // Inline style only; no script, nothing over the network, framed by this origin alone.
    const csp = String(sheet.headers["content-security-policy"]);
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain("style-src 'unsafe-inline'");
    expect(csp).toContain("script-src 'none'");
    expect(csp).toContain("frame-ancestors 'self'");
    expect(csp).not.toMatch(/script-src [^;]*unsafe/);
    expect(sheet.headers["x-frame-options"]).toBe("SAMEORIGIN");
    expect(sheet.headers["x-content-type-options"]).toBe("nosniff");
    expect(sheet.body).toContain("<!DOCTYPE html>");
    expect(sheet.body).toContain(`Evidence for task ${tasks("proofWaiting")}`);
    expect(sheet.body).toContain("600 requests per minute");
    // The sheet itself carries no script tag and no absolute URL.
    expect(sheet.body).not.toMatch(/<script/i);
    expect(sheet.body).not.toMatch(/(?:src|href)\s*=\s*["']https?:/i);
  });

  it("refuses a task with no approved proof plan, an unknown task and an id that is not one", async () => {
    const none = await http(port, `/api/task/${tasks("waiting")}/sheet`);
    expect(none.status).toBe(404);
    expect(none.body).toContain("no approved proof plan");
    expect(
      (await http(port, `/api/task/${tasks("docsWaiting")}/sheet`)).status,
    ).toBe(404);
    expect((await http(port, "/api/task/t-zzzzzz/sheet")).status).toBe(404);
    expect((await http(port, "/api/task/not-a-task/sheet")).status).toBe(400);
  });

  it("is a GET-only route like every other, and the page may frame it", async () => {
    for (const method of ["POST", "DELETE"]) {
      const r = await http(port, `/api/task/${tasks("proofWaiting")}/sheet`, {
        method,
      });
      expect(r.status, method).toBe(405);
    }
    // The main page's policy allows the frame; nothing else was loosened.
    const page = await http(port, "/");
    const csp = String(page.headers["content-security-policy"]);
    expect(csp).toContain("frame-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).not.toContain("unsafe-inline");
    expect(page.headers["x-frame-options"]).toBe("DENY");
  });
});

describe("GET /api/task/<id>: the gates that were answered", () => {
  it("gives a task its own answered gates, in the order they were opened, with the answer", async () => {
    const id = tasks("kickback");
    const { task } = await json<TaskResponse>(port, `/api/task/${id}`);
    const answered = task.answeredGates ?? [];
    expect(answered.length).toBeGreaterThan(0);
    expect(answered.every((gate) => gate.taskId === id)).toBe(true);
    const opened = answered.map((gate) => gate.openedAt);
    expect([...opened].toSorted((a, b) => a.localeCompare(b))).toEqual(opened);
    expect(
      answered.find((g) => g.id === gates("kickbackReject")),
    ).toMatchObject({ gate: "ship", choice: "reject", channel: "cli" });
    // No gate is in both lists.
    const open = new Set(task.openGates.map((gate) => gate.id));
    expect(answered.filter((gate) => open.has(gate.id))).toEqual([]);
  });

  it("is an empty list for a task whose gate is still open", async () => {
    const { task } = await json<TaskResponse>(
      port,
      `/api/task/${tasks("waiting")}`,
    );
    expect(task.answeredGates).toEqual([]);
    expect(task.openGates.length).toBeGreaterThan(0);
    // Started by hand, as every task of the fixture that no trigger started.
    expect(task.startedBy).toEqual({ kind: "manual" });
  });
});
