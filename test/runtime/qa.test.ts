/**
 * `ofs qa` and `ofs run --caused-by`: what was found in a task's change after it was merged is one
 * `qa.recorded` in the log of the task, which does not change and never runs again; a fix is a new
 * task, linked both ways.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { newEvent } from "../../src/exec/events.js";
import { updateConfig } from "../../src/registry/config.js";
import { parseJson, personEnv, taskIdFrom, useTemp } from "./helpers.js";
import { BEFORE, LANDED, qaHome, type QaHome } from "./qa-helpers.js";

const temp = useTemp();
const FOUND = ["--found", "the save button does nothing"];
const SORTED = ["--severity", "high", "--category", "regression"];
const RETURNED = ["returned", ...FOUND, ...SORTED];
const SAM = { kind: "person", name: "sam", via: "cli" };

const Shown = z.looseObject({
  status: z.string(),
  position: z.unknown(),
  causedBy: z.unknown().optional(),
  qa: z.array(z.looseObject({ cycle: z.number(), at: z.string() })).optional(),
});
/** The task as `ofs show` prints it. A gate's age is the clock's, not the task's: always 0 here. */
const shown = async (h: QaHome, id: string) => {
  const { out } = await h.run(["show", id, "--json"]);
  return parseJson(Shown, out.replace(/"ageSeconds": \d+/g, '"ageSeconds": 0'));
};

/** A command that must succeed, and what it printed. */
async function ok(h: QaHome, ...args: string[]): Promise<string> {
  const done = await h.run(args);
  expect(done.code, done.err).toBe(0);
  return done.out;
}

/** A command that must be refused as one that cannot be carried out, and its message. */
async function refused(h: QaHome, ...args: string[]): Promise<string> {
  const done = await h.run(args);
  expect(done.code, done.out).toBe(2);
  return done.err;
}

describe("AC1: a check of a completed task", () => {
  it("is shown with its result, finding, who and when, and leaves the task as it was", async () => {
    const h = await qaHome(temp, "qa-one");
    const id = await h.finished(LANDED);
    const { qa: none, ...before } = await shown(h, id);
    expect(none).toBeUndefined();
    const out = await ok(h, "qa", id, ...RETURNED, "--shown", "npm run e2e");
    expect(out).toContain("cycle 1 returned by sam");
    expect(out).toContain(`ofs qa ${id} --replaces 1 --fix`);
    const { qa: [check] = [], ...after } = await shown(h, id);
    expect(after).toEqual(before);
    expect(after.status).toBe("completed");
    expect(check).toMatchObject({
      cycle: 1,
      result: "returned",
      commit: LANDED,
      by: "human",
      channel: "cli",
      actor: SAM,
      findings: [
        {
          what: "the save button does nothing",
          severity: "high",
          category: "regression",
          shown: "npm run e2e",
        },
      ],
    });
    const listed = await ok(h, "qa", id);
    expect(listed).toContain("the save button does nothing");
    expect(listed).toContain("severity: high; category: regression");
    expect(listed).toContain(`at ${check?.at}`);
    const lines = (await ok(h, "show", id))
      .split("\n")
      .filter((line) => line.includes("checked after the merge"));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain("returned by sam");
    expect(await ok(h, "log", id)).toContain("checked after the merge");
    await ok(h, "verify", id);
  });

  it("may be made by an agent, or a delegate this machine declares, and by no other delegate", async () => {
    const h = await qaHome(temp, "qa-who");
    const id = await h.finished(LANDED);
    const accepted = ["qa", id, "accepted"];
    const agent = await h.run(accepted, { CLAUDECODE: "1" });
    expect(agent.code, agent.err).toBe(0);
    expect(await refused(h, ...accepted, "--as", "qa-bot")).toContain("qa-bot");
    updateConfig(personEnv({ OFS_HOME: h.home }), (config) => {
      config.delegates = { "qa-bot": { commands: [] } };
    });
    await ok(h, ...accepted, "--as", "qa-bot");
    expect(await h.checks(id)).toMatchObject([
      { by: "agent", actor: { kind: "agent" } },
      { by: "delegate", delegate: "qa-bot" },
    ]);
  });
});

describe("AC2: a check of a change whose task is not known", () => {
  it("is recorded on the task that landed the commit or the pull request", async () => {
    const h = await qaHome(temp, "qa-named");
    const id = await h.finished(LANDED);
    const other = await h.finished("d".repeat(40));
    h.delivered(id, 411);
    h.delivered(other, 412);
    const names = [
      LANDED,
      LANDED.slice(0, 8),
      "411",
      "#411",
      "https://github.com/acme-test/web/pull/411",
      "https://github.com/acme-test/web/pull/411/files",
    ];
    for (const name of names) await ok(h, "qa", name, "accepted");
    expect(await h.checks(id)).toHaveLength(names.length);
    expect(await h.checks(other)).toEqual([]);
  });

  it("is recorded nowhere, and says so, when no task landed it", async () => {
    const h = await qaHome(temp, "qa-unknown");
    const id = await h.finished(LANDED);
    const open = await h.finished();
    h.delivered(open, 500);
    expect(await refused(h, "qa", "e".repeat(40), "accepted")).toContain(
      "no task of",
    );
    expect(await refused(h, "qa", "499", "accepted")).toContain(
      "landed pull request #499",
    );
    // A pull request that is a task's and that nobody recorded as merged.
    expect(await refused(h, "qa", "500", "accepted")).toContain(
      `ofs note ${open} "<text>" --kind merge`,
    );
    expect([...(await h.checks(id)), ...(await h.checks(open))]).toEqual([]);
    await ok(h, "note", open, "merged by hand", "--kind", "merge");
    await ok(h, "qa", "500", "accepted");
    expect(await h.checks(open)).toHaveLength(1);
  });
});

describe("AC2: a merge that was noticed and then noted by hand", () => {
  it("is still found by the commit the noticed one names", async () => {
    const h = await qaHome(temp, "qa-noticed");
    const id = await h.finished();
    h.append(
      id,
      newEvent("task.intervened", {
        kind: "merge",
        text: "the pull request was merged",
        by: "runtime",
        channel: "runtime",
        noticed: { in: "delivery", commit: LANDED },
      }),
    );
    await ok(h, "note", id, "merged it myself", "--kind", "merge");
    await ok(h, "qa", LANDED, "accepted");
    expect(await h.checks(id)).toMatchObject([{ commit: LANDED }]);
  });
});

describe("AC3: several checks of one task", () => {
  it("are counted, and a correction takes the place of what it corrects while the log keeps both", async () => {
    const h = await qaHome(temp, "qa-more");
    const id = await h.finished(LANDED);
    await ok(h, "qa", id, ...RETURNED);
    await ok(h, "qa", id, "accepted", "--note", "on a phone");
    const listed = await ok(h, "qa", id);
    expect(listed).toMatch(/cycle 1 returned[\s\S]*cycle 2 accepted/);
    await ok(h, "qa", id, "not-checked", "--replaces", "1");
    const { qa } = await shown(h, id);
    expect(qa).toMatchObject([
      { cycle: 1, result: "not-checked", replaces: 1 },
      { cycle: 2, result: "accepted" },
    ]);
    expect(await h.checks(id)).toMatchObject([
      { cycle: 1, result: "returned" },
      { cycle: 2 },
      { cycle: 1, result: "not-checked", replaces: 1 },
    ]);
    expect(await refused(h, "qa", id, "accepted", "--replaces", "7")).toContain(
      "its checks are 1, 2",
    );
    await ok(h, "qa", id, "accepted");
    expect((await h.checks(id)).at(-1)).toMatchObject({ cycle: 3 });
  });
});

describe("AC4: a check that breaks a rule", () => {
  it("is refused with what is allowed, and nothing is written", async () => {
    const h = await qaHome(temp, "qa-rules");
    const id = await h.finished(LANDED);
    const cases: [string[], string][] = [
      [["returned"], "at least one finding"],
      [["accepted", ...FOUND, ...SORTED], "has no finding"],
      [["not-checked", ...FOUND, ...SORTED], "has no finding"],
      [
        ["returned", ...FOUND, "--severity", "awful", "--category", "test"],
        "one of high, medium, low",
      ],
      [
        ["returned", ...FOUND, "--severity", "low", "--category", "ugly"],
        "one of criterion, wrong-behaviour, regression",
      ],
      [["returned", ...FOUND], "needs a severity"],
      [["fine"], "one of accepted, returned, not-checked"],
      [[...RETURNED, "--review", "perhaps"], "one of blocked, noted, silent"],
      [[...RETURNED, "--cause", "first-red"], "needs the commit before"],
      [[...RETURNED, "--cause", "guess"], "first-red, reproduced, said"],
      [["accepted", "--fix"], "only a returned check"],
      [["accepted", "--replaces", "one"], "number of a check"],
    ];
    for (const [args, said] of cases)
      expect(await refused(h, "qa", id, ...args), args.join(" ")).toContain(
        said,
      );
    expect(await h.checks(id)).toEqual([]);
    expect(await h.tasks()).toEqual([id]);
  });

  it("is refused for a task that has not ended", async () => {
    const h = await qaHome(temp, "qa-open");
    const started = await ok(h, "run", "a change", "--factory", h.factory);
    const id = taskIdFrom(started);
    expect(await refused(h, "qa", id, "accepted")).toContain("has not ended");
    expect(await h.checks(id)).toEqual([]);
  });
});

describe("AC5: what the reviewer had said, and what caused it", () => {
  it("is not compared when nobody said, and is shown as it was recorded else", async () => {
    const h = await qaHome(temp, "qa-review");
    const id = await h.finished(LANDED);
    await ok(h, "qa", id, ...RETURNED);
    const first = await ok(h, "qa", id);
    expect(first).toContain("review: not compared");
    expect(first).toContain("cause: said");
    expect(first).not.toContain("the review had");
    const [check] = await h.checks(id);
    expect(check?.["findings"]).toEqual([
      {
        what: "the save button does nothing",
        severity: "high",
        category: "regression",
      },
    ]);
    const cause = ["--cause", "reproduced", "--before", BEFORE];
    await ok(h, "qa", id, ...RETURNED, "--review", "silent", ...cause);
    const second = await ok(h, "qa", id);
    expect(second).toContain("review: the review had said nothing of it");
    expect(second).toContain(`the same steps pass at ${BEFORE.slice(0, 12)}`);
  });

  it("takes several findings from a file with the event's own fields", async () => {
    const h = await qaHome(temp, "qa-file");
    const id = await h.finished(LANDED);
    const findings = [
      {
        what: "one",
        severity: "low",
        category: "tests",
        file: "a.ts",
        line: 3,
      },
      { what: "two", severity: "high", category: "security", review: "noted" },
    ];
    const file = join(h.home, "check.json");
    writeFileSync(file, JSON.stringify({ run: "night-1", findings }));
    await ok(h, "qa", id, "returned", "--from", file);
    expect(await h.checks(id)).toMatchObject([{ run: "night-1", findings }]);
    writeFileSync(file, JSON.stringify({ findings, cycle: 9 }));
    expect(await refused(h, "qa", id, "returned", "--from", file)).toContain(
      "cycle",
    );
    expect(await h.checks(id)).toHaveLength(1);
  });
});

describe("AC6: a fix", () => {
  it("is offered in the list as it can be started, and not for a task that landed nothing", async () => {
    const h = await qaHome(temp, "qa-offer");
    const landed = await h.finished(LANDED);
    await ok(h, "qa", landed, ...RETURNED);
    const offered = await ok(h, "qa", landed);
    expect(offered).toContain(`ofs qa ${landed} --replaces 1 --fix`);
    expect(offered).toContain(`--criteria <file> --caused-by ${landed}`);
    const nothing = await h.finished();
    await ok(h, "qa", nothing, ...RETURNED);
    const listed = await ok(h, "qa", nothing);
    expect(listed).toContain("the log records no landing");
    expect(listed).not.toContain("--fix");
  });

  it("is exactly one new task with the findings in its request, linked both ways", async () => {
    const h = await qaHome(temp, "qa-fix");
    const id = await h.finished(LANDED);
    const before = (await h.events(id)).length;
    const out = await ok(h, "qa", id, ...RETURNED, "--fix");
    const [fix = "", ...more] = (await h.tasks()).filter((one) => one !== id);
    expect(more).toEqual([]);
    expect(out).toContain(`queued task ${fix}`);
    const [created] = await h.events(fix);
    expect(created).toMatchObject({
      type: "task.created",
      payload: { causedBy: { task: id, commit: LANDED } },
    });
    expect(created?.payload["request"]).toContain(
      "the save button does nothing",
    );
    expect(await h.checks(id)).toMatchObject([{ cycle: 1, fix }]);
    // Of the checked task nothing but the record was written.
    expect(await h.events(id)).toHaveLength(before + 1);
    // Given again for the same check, no second task starts.
    expect(await refused(h, "qa", id, "--replaces", "1", "--fix")).toContain(
      `task ${fix} was already started`,
    );
    expect(await h.tasks()).toHaveLength(2);
  });

  it("in a factory that requires criteria is started by the other command the message gives", async () => {
    const h = await qaHome(temp, "qa-criteria", {
      factoryExtra: "x-ofs:\n  request:\n    criteria: required\n",
    });
    const criteria = join(h.home, "criteria.txt");
    writeFileSync(criteria, "1. The button saves\n");
    const id = await h.finished(LANDED, ["--criteria", criteria]);
    const out = await ok(h, "qa", id, ...RETURNED);
    // The factory by its id: a name may hold spaces, or be that of two factories.
    const named =
      /in a factory that requires acceptance criteria, with: ofs run "<request>" --factory (qa-criteria-factory-[0-9a-f]{8}) --criteria <file> --caused-by (\S+)/.exec(
        out,
      );
    expect(named?.[2]).toBe(id);
    expect(await refused(h, "qa", id, "--replaces", "1", "--fix")).toContain(
      "requires acceptance criteria",
    );
    expect(await h.tasks()).toEqual([id]);
    const start = ["run", "mend it", "--detach", "--factory", named?.[1] ?? ""];
    await ok(h, ...start, "--criteria", criteria, "--caused-by", id);
    const [fix] = (await h.tasks()).filter((one) => one !== id);
    expect((await h.checks(id)).at(-1)).toMatchObject({ cycle: 2, fix });
  });

  it("is started later for a check that was recorded without one", async () => {
    const h = await qaHome(temp, "qa-later");
    const id = await h.finished(LANDED);
    await ok(h, "qa", id, ...RETURNED, "--note", "seen twice");
    await ok(h, "qa", id, "--replaces", "1", "--fix");
    const [fix] = (await h.tasks()).filter((one) => one !== id);
    const { qa } = await shown(h, id);
    expect(qa).toMatchObject([{ cycle: 1, note: "seen twice", fix }]);
    // A correction keeps the task that was started.
    await ok(h, "qa", id, ...RETURNED, "--replaces", "1");
    expect((await shown(h, id)).qa).toMatchObject([{ cycle: 1, fix }]);
  });
});

describe("AC8: a task with a cause", () => {
  it("says what caused it, and the causing task shows a returned check that is not sorted yet", async () => {
    const h = await qaHome(temp, "qa-cause");
    const id = await h.finished(LANDED);
    h.delivered(id, 411);
    const start = ["run", "Saving fails\nsince today", "--detach"];
    await ok(h, ...start, "--factory", h.factory, "--caused-by", "#411");
    const [bug = "", ...more] = (await h.tasks()).filter((one) => one !== id);
    expect(more).toEqual([]);
    expect((await shown(h, bug)).causedBy).toEqual({
      task: id,
      commit: LANDED,
    });
    expect(await ok(h, "show", bug)).toContain(`caused by: task ${id}`);
    expect(await h.checks(id)).toEqual([
      {
        cycle: 1,
        result: "returned",
        commit: LANDED,
        findings: [{ what: "Saving fails since today" }],
        fix: bug,
        by: "human",
        channel: "cli",
        actor: SAM,
      },
    ]);
    const listed = await ok(h, "qa", id);
    expect(listed).toContain(
      "severity: not sorted yet; category: not sorted yet",
    );
    expect(listed).toContain("review: not sorted yet");
    expect(listed).toContain(`task ${bug} started for it`);
    // A later record sorts it, and still names the task.
    await ok(h, "qa", id, ...RETURNED, "--replaces", "1");
    expect((await shown(h, id)).qa).toMatchObject([
      { fix: bug, findings: [{ severity: "high" }] },
    ]);
  });

  it("does not start when the cause landed nothing, has not finished, or is no task", async () => {
    const h = await qaHome(temp, "qa-no-cause");
    const nothing = await h.finished();
    const open = taskIdFrom(
      await ok(h, "run", "a change", "--factory", h.factory),
    );
    const start = ["run", "a bug", "--detach", "--factory", h.factory];
    const before = await h.tasks();
    for (const [cause, said] of [
      [nothing, "landed nothing"],
      [open, "has not finished"],
      ["f".repeat(40), "no task of"],
    ] as const)
      expect(await refused(h, ...start, "--caused-by", cause)).toContain(said);
    expect(await refused(h, "qa", nothing, ...RETURNED, "--fix")).toContain(
      "landed nothing",
    );
    expect(await h.tasks()).toEqual(before);
    expect(await h.checks(nothing)).toEqual([]);
  });
});
