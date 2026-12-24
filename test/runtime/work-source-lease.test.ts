/**
 * A claim is a lease (docs/execution.md, "Work sources and the claim"): it runs out when its
 * runtime is gone, it is renewed while its task has not ended, and the end of the task is told to
 * the source. Two runtimes on the fake tracker, whose clock the test sets; no test waits.
 */
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { reply } from "../../src/exec/fake-agent.js";
import { cli, useTemp } from "./helpers.js";
import { two as twoIn } from "./work-source-fake.js";

const temp = useTemp("file");
const two = (options: Parameters<typeof twoIn>[1] = {}) => twoIn(temp, options);

describe.concurrent("a claim is a lease", () => {
  it("runs out when its runtime is gone: the item starts once on the other runtime, which records whom it took it from", async () => {
    const t = await two({ leaseSeconds: 600 });
    t.items("i-1");
    t.at("10:05");
    await t.alex.poll();
    expect(t.alex.tasks()).toHaveLength(1);
    // Alex's runtime is gone. While its lease stands, sam starts nothing.
    t.at("10:14");
    await t.sam.poll();
    expect(t.sam.tasks()).toEqual([]);
    // The lease ran out at 10:15 on the tracker's clock.
    t.at("10:16");
    await t.sam.poll();
    t.at("10:21");
    await t.sam.poll();
    expect(t.sam.tasks()).toHaveLength(1);
    expect(t.holder("i-1")).toBe(t.sam.claimant());
    const [task] = t.sam.tasks();
    const created = t.sam.read((s) =>
      s.eventsOf(task?.id ?? "", ["task.created"]),
    );
    expect(created[0]?.payload.trigger).toEqual({
      automation: "inbox",
      key: "i-1",
      claimant: t.sam.claimant(),
      after: { by: t.alex.claimant(), expired: "2026-03-04T10:15:00.000Z" },
    });
    const shown = await cli(["show", task?.id ?? ""], { home: t.sam.home });
    expect(shown.out).toContain(
      `claimed as ${t.sam.claimant()}, taken over from ${t.alex.claimant()}, whose claim ran out 2026-03-04T10:15:00.000Z`,
    );

    // The dead holder comes back: at its next renewal it learns that it lost the item, and its
    // task is cancelled where it is, never continued into a second delivery.
    t.at("10:25");
    const back = await t.alex.poll();
    const [lost] = t.alex.tasks();
    expect(lost?.status).toBe("cancelled");
    expect(back).toContain(
      `lost the claim of i-1 to ${t.sam.claimant()}: cancelled ${lost?.id}`,
    );
    expect(t.alex.lastPoll()?.claims?.lost).toEqual([
      { key: "i-1", taskId: lost?.id, by: t.sam.claimant() },
    ]);
    const cancelled = t.alex.read((s) =>
      s.eventsOf(lost?.id ?? "", ["task.cancelled"]),
    );
    expect(cancelled[0]?.payload).toMatchObject({
      by: "runtime",
      channel: "poll",
      reason: `the claim on i-1 was lost: ${t.sam.claimant()} holds the item now. The work so far stays on ofs/I-1; a person decides what becomes of it`,
    });
    // Telling the source of that end takes nothing from the runtime that holds the item.
    t.at("10:30");
    await t.alex.poll();
    expect(t.holder("i-1")).toBe(t.sam.claimant());
    expect(t.alex.tasks()).toHaveLength(1);
    expect(t.sam.tasks()).toHaveLength(1);
  });

  it("is kept by a holder whose task waits at a gate for longer than the lease", async () => {
    const t = await two({ leaseSeconds: 600 });
    t.items("i-1");
    // Polls every five minutes for three leases.
    for (let minute = 5; minute <= 35; minute += 5) {
      t.at(`10:${String(minute).padStart(2, "0")}`);
      await t.alex.poll();
      await t.sam.poll();
    }
    const [task] = t.alex.tasks();
    expect(task?.status).toBe("waiting_gate");
    expect(t.alex.lastPoll()?.claims).toEqual({
      renewed: ["i-1"],
      ended: [],
      lost: [],
      problems: [],
    });
    expect(t.sam.tasks()).toEqual([]);
    expect(t.sam.lastPoll()?.skipped).toMatchObject([
      { key: "i-1", by: t.alex.claimant() },
    ]);
    // Renewed at 10:35 on the tracker's clock: it stands until 10:45.
    expect(t.claimFile("i-1").until).toBe(Date.parse("2026-03-04T10:45:00Z"));
  });
});

describe.concurrent("the end of a claimed task", () => {
  it("releases the claim at once when the task is cancelled: another runtime starts the item", async () => {
    const t = await two({ leaseSeconds: 600 });
    t.items("i-1");
    t.at("10:05");
    await t.alex.poll();
    const [task] = t.alex.tasks();
    const cancel = await cli(
      ["cancel", task?.id ?? "", "--reason", "not wanted here"],
      { home: t.alex.home, env: { OFS_ACTOR: "alex" } },
    );
    expect(cancel.code, cancel.err).toBe(0);
    t.at("10:06");
    const told = await t.alex.poll();
    expect(told).toContain(`told the source ${task?.id} (i-1) cancelled`);
    expect(t.outcomes()).toEqual([
      {
        key: "i-1",
        by: t.alex.claimant(),
        status: "cancelled",
        reason: "not wanted here",
        pullRequest: "",
      },
    ]);
    expect(t.holder("i-1")).toBeUndefined();
    // Told once: a later poll says nothing more.
    await t.alex.poll();
    expect(t.outcomes()).toHaveLength(1);
    // Long before the lease would have run out, and nobody is recorded as held before.
    await t.sam.poll();
    const [next] = t.sam.tasks();
    const created = t.sam.read((s) =>
      s.eventsOf(next?.id ?? "", ["task.created"]),
    );
    expect(created[0]?.payload.trigger).toEqual({
      automation: "inbox",
      key: "i-1",
      claimant: t.sam.claimant(),
    });
  });

  it("marks the item done when the task completed, so no lease runs out on finished work", async () => {
    const t = await two({ leaseSeconds: 600 });
    t.items("i-1");
    t.at("10:05");
    const started = await t.alex.poll();
    const answered = await cli(
      [
        "answer",
        /\((g-[a-z0-9]+)\)/.exec(started)?.[1] ?? "",
        "approve",
        "--no-run",
      ],
      { home: t.alex.home, env: { OFS_ACTOR: "alex" } },
    );
    expect(answered.code, answered.err).toBe(0);
    t.at("10:10");
    await t.alex.poll();
    t.at("10:15");
    await t.alex.poll();
    expect(t.alex.tasks()[0]?.status).toBe("completed");
    expect(t.outcomes()).toMatchObject([
      { key: "i-1", status: "completed", reason: "", pullRequest: "" },
    ]);
    expect(t.claimFile("i-1")).toEqual({ by: t.alex.claimant(), done: true });
    t.at("23:00");
    await t.sam.poll();
    expect(t.sam.tasks()).toEqual([]);
  });

  it("keeps the lease of a failed task until it runs out, and does not renew it", async () => {
    // The implementer never writes the file its check asks for: the task fails.
    const t = await two({
      leaseSeconds: 600,
      rules: [
        {
          kind: "stage",
          stage: "implement",
          reply: reply.done({ summary: "wrote nothing" }),
        },
      ],
    });
    t.items("i-1");
    t.at("10:05");
    await t.alex.poll();
    expect(t.alex.tasks()[0]?.status).toBe("failed");
    t.at("10:10");
    await t.alex.poll();
    expect(t.outcomes()).toMatchObject([{ key: "i-1", status: "failed" }]);
    expect(t.outcomes()[0]?.reason).not.toBe("");
    // Still alex's, to retry, and not made again: it stands until 10:15 as it did.
    expect(t.claimFile("i-1")).toMatchObject({
      by: t.alex.claimant(),
      until: Date.parse("2026-03-04T10:15:00Z"),
    });
    t.at("10:14");
    await t.sam.poll();
    expect(t.sam.tasks()).toEqual([]);
    t.at("10:16");
    await t.sam.poll();
    t.at("10:21");
    await t.sam.poll();
    expect(t.sam.tasks()).toHaveLength(1);
    expect(t.holder("i-1")).toBe(t.sam.claimant());
  });
});

describe.concurrent("the end of a claimed task, later", () => {
  it("tells a failed task a person resolved, and the source marks the item done", async () => {
    const t = await two({
      leaseSeconds: 600,
      rules: [
        {
          kind: "stage",
          stage: "implement",
          reply: reply.done({ summary: "wrote nothing" }),
        },
      ],
    });
    t.items("i-1");
    t.at("10:05");
    await t.alex.poll();
    t.at("10:10");
    await t.alex.poll();
    const [task] = t.alex.tasks();
    const resolved = await cli(
      ["resolve", task?.id ?? "", "--note", "done by hand"],
      { home: t.alex.home, env: { OFS_ACTOR: "alex" } },
    );
    expect(resolved.code, resolved.err).toBe(0);
    t.at("10:12");
    await t.alex.poll();
    expect(t.outcomes().map((o) => o.status)).toEqual(["failed", "resolved"]);
    expect(t.claimFile("i-1")).toEqual({ by: t.alex.claimant(), done: true });
  });

  it("notes a renewal that could not be made, and makes it at the next poll", async () => {
    const t = await two({ leaseSeconds: 600 });
    t.items("i-1");
    t.at("10:05");
    await t.alex.poll();
    writeFileSync(join(t.tracker, "claim-exit.txt"), "3");
    t.at("10:10");
    await t.alex.poll();
    expect(t.alex.lastPoll()?.claims).toEqual({
      renewed: [],
      ended: [],
      lost: [],
      problems: [
        { key: "i-1", reason: "the claim command exited with code 3" },
      ],
    });
    expect(t.claimFile("i-1").until).toBe(Date.parse("2026-03-04T10:15:00Z"));
    expect(t.alex.tasks()[0]?.status).toBe("waiting_gate");
    rmSync(join(t.tracker, "claim-exit.txt"));
    t.at("10:12");
    await t.alex.poll();
    expect(t.alex.lastPoll()?.claims?.renewed).toEqual(["i-1"]);
    expect(t.claimFile("i-1").until).toBe(Date.parse("2026-03-04T10:22:00Z"));
  });
});
