/**
 * A proposal that is a task, over the control room's server: the row of the list, the proposal in
 * full, the count in the frame, and an answer given on its page (docs/ui/improvement.md).
 */
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { ANSWER_PATH } from "../../src/app/act.js";
import type { ImproveChangeResponse } from "../../src/ui/server/api/improve-change-types.js";
import type {
  FrameProposalsResponse,
  ImproveResponse,
} from "../../src/ui/server/api-types.js";
import { AGENT, declare, PERSON, rights, room } from "../app/act-helpers.js";
import { present, useTemp } from "../runtime/helpers.js";
import { proposalFactory, proposes } from "../runtime/proposal-kit.js";

const temp = useTemp("file");

async function waiting() {
  const t = await proposalFactory(temp, {
    rules: [{ kind: "stage", stage: "propose", reply: proposes() }],
  });
  const id = await t.ask();
  return { t, id, gate: await t.gateOf(id) };
}

async function reads(home: string, started: NodeJS.ProcessEnv = PERSON) {
  const r = await room(home, started);
  const read = async <T>(path: string): Promise<T> => {
    const sent = await r.get(path);
    expect(sent.status, sent.body).toBe(200);
    return JSON.parse(sent.body);
  };
  const { factory } = await read<ImproveResponse>("/api/improve");
  const of = `factory=${factory.id}`;
  return {
    r,
    list: () => read<ImproveResponse>(`/api/improve?${of}`),
    one: (id: string) =>
      read<ImproveChangeResponse>(`/api/improve/change/${id}?${of}`),
    count: async () =>
      (await read<FrameProposalsResponse>(`/api/frame/proposals?${of}`)).open,
    status: async (id: string) =>
      (await r.get(`/api/improve/change/${id}?${of}`)).status,
  };
}

it("is listed, counted and read while it waits, and answered with a changed request (AC2, AC3)", async () => {
  const { t, id, gate } = await waiting();
  const page = await reads(t.home);
  const [row] = (await page.list()).proposals;
  expect(row).toMatchObject({
    id,
    state: "waiting",
    summary: "Count the ledger before it is read",
    evidence: { signals: 3, tasks: 2 },
    change: { kind: "factory" },
  });
  expect(await page.count()).toBe(1);
  const one = await page.one(id);
  expect(one).toMatchObject({ gateId: gate, problem: row?.pattern.label });
  expect(one.task).toMatchObject({ id, stage: "propose" });
  expect(one.versions).toHaveLength(1);
  expect(one.cases).toHaveLength(3);
  expect(one.cases.every((c) => c.shows && c.title !== undefined)).toBe(true);
  // What each task is called goes with it: its title once it has one, beside its request's line.
  const [first] = one.cases;
  const named = present(first, "a case").taskId;
  await t.ok("rename", named, "Mend the unit check");
  for (const { taskId, name, title } of (await page.one(id)).cases) {
    expect(title).toBe("A task of its own");
    expect(name).toBe(taskId === named ? "Mend the unit check" : undefined);
  }
  expect(one.approved).toBeUndefined();

  const sent = await page.r.act(ANSWER_PATH, {
    gate,
    choice: "approve",
    request: "Write the count first.",
  });
  expect(sent.status, sent.body).toBe(200);
  const { started }: { started: string } = JSON.parse(sent.body);
  const after = await page.one(id);
  expect(after.proposal.state).toBe("in-flight");
  expect(after.gateId).toBeUndefined();
  expect(after.approved).toMatchObject({
    request: "Write the count first.",
    changed: true,
  });
  expect(after.versions[0]?.request).toBe(
    "Tell the implementer to write the count first.",
  );
  expect(after.change).toMatchObject({
    id: started,
    status: "queued",
    title: "Write the count first.",
    name: "Count the ledger before it is read",
  });
  expect(after.change?.standIn).toBeUndefined();
  expect(after.answers).toMatchObject([{ choice: "approve", by: "sam" }]);
  expect(await page.count()).toBe(0);
  const again = await page.r.act(ANSWER_PATH, { gate, choice: "approve" });
  expect(again.status).toBe(409);
  expect(t.tasks().filter((task) => task.id === started)).toHaveLength(1);
});

it("is answered by no delegate and no agent (AC6)", async () => {
  const { t, id, gate } = await waiting();
  declare(t.home, {
    "foreman-bot": { gates: [{ factory: "proposes", gate: "proposal" }] },
  });
  const page = await reads(t.home, AGENT);
  expect(await rights(page.r, gate)).toMatchObject({ may: false });
  for (const request of [undefined, "Something else."]) {
    const sent = await page.r.act(ANSWER_PATH, {
      gate,
      choice: "approve",
      ...(request !== undefined && { request }),
    });
    expect(sent.status, sent.body).toBe(403);
  }
  expect((await t.shown(id)).state).toBe("waiting");
});

it("is not there for a task that is no proposal", async () => {
  const { t, id } = await waiting();
  const page = await reads(t.home);
  const other = present(
    t.tasks().find((task) => task.id !== id),
    "a task that failed a check",
  );
  expect(await page.status(other.id)).toBe(404);
  expect(await page.status("t-nothing")).toBe(404);
});

it("names the loop that started it, and no automation for one a person asked for", async () => {
  const shipped = readFileSync(
    "examples/sample-factory/automations/repeated-problems/automation.md",
    "utf8",
  );
  const t = await proposalFactory(temp, {
    rules: [{ kind: "stage", stage: "propose", reply: proposes() }],
    automations: {
      "repeated-problems": shipped.replace("enabled: false", "enabled: true"),
    },
  });
  await t.look(1);
  const { taskId } = present(t.started()[0], "the proposing task");
  const byLoop = await (await reads(t.home)).one(taskId);
  expect(byLoop.startedBy).toMatchObject({ kind: "trigger" });
  expect(byLoop.automation).toBe("repeated-problems");
  const asked = await waiting();
  const one = await (await reads(asked.t.home)).one(asked.id);
  expect(one).not.toHaveProperty("automation");
  expect(one.startedBy).toMatchObject({ kind: "manual" });
});
