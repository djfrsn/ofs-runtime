/**
 * Acceptance criteria given with a request (`ofs run --criteria`, docs/cli.md): the file format,
 * the record on `task.created`, `ofs show`, the section of the implementing stage's prompt, and a
 * factory that requires them (`x-ofs.request.criteria: required`) refusing a task without any.
 * The `start_task` path is in `test/mcp/criteria.test.ts`; the review that validates them in
 * `test/review/judge.test.ts`.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { criteriaInForce } from "../../src/exec/answerer.js";
import {
  criteriaOf,
  criteriaRefusal,
  parseCriteria,
} from "../../src/exec/criteria.js";
import {
  logOf,
  registered,
  reviewResult,
  reviewRules,
  writeReviewFactory,
} from "../review/helpers.js";
import { ANTHROPIC_ONLY } from "../review/machines.js";
import { cli, fakeDrivers, parseJson, taskIdFrom, useTemp } from "./helpers.js";

const temp = useTemp();

const REQUEST = "Add a greet function to src/greet.js.";
const CRITERIA_FILE = [
  "# Acceptance criteria",
  "",
  "1. Given a name, when greet is called, then it returns `Hello, <name>!`.",
  "2) Given no name, when greet is called,",
  "   then it returns `Hello, world!`.",
  "",
].join("\r\n");
const CRITERIA = [
  {
    id: "AC1",
    text: "Given a name, when greet is called, then it returns `Hello, <name>!`.",
  },
  {
    id: "AC2",
    text: "Given no name, when greet is called,\n   then it returns `Hello, world!`.",
  },
];

/** A review that answers both criteria as met. */
const ANSWERED = reviewResult([], ["AC1", "AC2"]);

const Shown = z.looseObject({
  id: z.string(),
  criteria: z.array(z.object({ id: z.string(), text: z.string() })).optional(),
});

describe("a criteria file", () => {
  it("is a numbered list: each numbered line starts a criterion, and the ids follow the order", () => {
    expect(parseCriteria(CRITERIA_FILE)).toEqual({ criteria: CRITERIA });
  });

  it("is paragraphs separated by a blank line when no line is numbered", () => {
    const text =
      "Given a name,\nthen the greeting names it.\n\n\nGiven no name, then it greets the world.\n";
    expect(parseCriteria(text)).toEqual({
      criteria: [
        { id: "AC1", text: "Given a name,\nthen the greeting names it." },
        { id: "AC2", text: "Given no name, then it greets the world." },
      ],
    });
  });

  it("is a list with marks when its first line has one: a criterion to a mark, with what stands further in", () => {
    const text =
      "# Acceptance criteria\n\n- Given `a`, then b:\n  1. one\n  - two\n\n* Given c,\n  then d.\n- [ ] Given e.\n";
    expect(parseCriteria(text)).toEqual({
      criteria: [
        { id: "AC1", text: "Given `a`, then b:\n  1. one\n  - two" },
        { id: "AC2", text: "Given c,\n  then d." },
        { id: "AC3", text: "Given e." },
      ],
    });
    // A mark further down makes no list of paragraphs, and bold is no mark.
    expect(
      parseCriteria("**Given** a, then:\n- b\n- c\n\nGiven d.").criteria,
    ).toHaveLength(2);
  });

  it("refuses a file with no criterion, text before the first numbered item, too many and too long", () => {
    expect(parseCriteria("# Only a heading\n\n")).toEqual({
      problem: "holds no criterion",
    });
    expect(parseCriteria("They are:\n1. One.\n").problem).toContain(
      'the text "They are:" stands before the first numbered item',
    );
    const many = Array.from({ length: 51 }, (_, i) => `${i + 1}. C${i}`);
    expect(parseCriteria(many.join("\n")).problem).toContain(
      "holds 51 criteria, and a task carries at most 50",
    );
    expect(criteriaOf(["ok", "x".repeat(4001)]).problem).toContain(
      "criterion 2 has 4001 characters",
    );
  });
});

describe("criteria on the task", () => {
  it("a task without criteria, as every task before criteria existed, reads as none", () => {
    expect(criteriaInForce([])).toEqual({ criteria: [] });
  });

  it("names the setting and --criteria when a factory requires them and none came", () => {
    const required = {
      name: "strict",
      ext: { "x-ofs": { request: { criteria: "required" } } },
    };
    const refusal = criteriaRefusal(required, undefined);
    expect(refusal).toContain("x-ofs.request.criteria: required");
    expect(refusal).toContain("ofs run --criteria <file>");
    expect(refusal).toContain("`criteria` field of start_task");
    expect(criteriaRefusal(required, [])).toBe(refusal);
    expect(criteriaRefusal(required, CRITERIA)).toBeUndefined();
    expect(
      criteriaRefusal({ name: "lax", ext: {} }, undefined),
    ).toBeUndefined();
    expect(
      criteriaRefusal(
        {
          name: "lax",
          ext: { "x-ofs": { request: { criteria: "optional" } } },
        },
        undefined,
      ),
    ).toBeUndefined();
  });
});

describe("ofs run --criteria", () => {
  it("records them on task.created, shows them, gives them to the implementer and verifies clean", async () => {
    const { home, repo } = await registered(temp, ANTHROPIC_ONLY);
    const file = join(temp("criteria"), "criteria.txt");
    writeFileSync(file, CRITERIA_FILE);
    const drivers = fakeDrivers(reviewRules({ review: ANSWERED }));
    const run = await cli(["run", REQUEST, "--criteria", file], {
      home,
      cwd: repo,
      driverFactory: drivers.factory,
    });
    expect(run.code, run.err).toBe(0);
    const taskId = taskIdFrom(run.out);

    const created = (await logOf(home, taskId)).find(
      (e) => e.type === "task.created",
    );
    expect(created?.payload["criteria"]).toEqual(CRITERIA);

    const shown = await cli(["show", taskId, "--json"], { home });
    expect(parseJson(Shown, shown.out).criteria).toEqual(CRITERIA);
    const text = await cli(["show", taskId], { home });
    expect(text.out).toContain(
      "  acceptance criteria:\n    AC1: Given a name, when greet is called, then it returns `Hello, <name>!`.\n    AC2: Given no name, when greet is called,\n",
    );

    const implement = drivers
      .calls()
      .find((c) => c.kind === "stage" && c.meta.stage === "implement");
    expect(implement?.prompt).toContain("## Acceptance criteria");
    expect(implement?.prompt).toContain(
      "- `AC1` Given a name, when greet is called, then it returns `Hello, <name>!`.",
    );
    expect(implement?.prompt).toContain("- `AC2` Given no name");
    // After the request, before the stage's own instructions.
    const prompt = implement?.prompt ?? "";
    expect(prompt.indexOf("## Acceptance criteria")).toBeGreaterThan(
      prompt.indexOf("## Task request"),
    );
    expect(prompt.indexOf("## Acceptance criteria")).toBeLessThan(
      prompt.indexOf("## Instructions"),
    );

    // The review is given the same list, and the request as context.
    const review = drivers
      .calls()
      .find((c) => c.kind === "stage" && c.meta.stage === "review");
    expect(review?.prompt).toContain("Given with the task's request:");
    expect(review?.prompt).toContain("- `AC2` Given no name");
    expect(review?.prompt).toContain(`> ${REQUEST}`);

    const verified = await cli(["verify", taskId], { home });
    expect(verified.code, verified.out + verified.err).toBe(0);
  });

  it("are taken in any wording, and the help advises outcomes over instructions", async () => {
    const { home, repo } = await registered(temp, ANTHROPIC_ONLY);
    const file = join(temp("criteria"), "criteria.txt");
    writeFileSync(file, "- Add a test for greet.\n");
    const run = await cli(["run", REQUEST, "--criteria", file, "--detach"], {
      home,
      cwd: repo,
    });
    expect(run.code, run.err).toBe(0);
    const shown = await cli(["show", taskIdFrom(run.out), "--json"], { home });
    expect(parseJson(Shown, shown.out).criteria).toEqual([
      { id: "AC1", text: "Add a test for greet." },
    ]);
    // Without the line breaks the help has for the width of a terminal.
    const helpOf = async (command: string) =>
      (await cli([command, "--help"], { home })).out.replaceAll(/\s+/g, " ");
    expect(await helpOf("run")).toContain(
      "outcomes someone can observe (given/when/then), not as instructions",
    );
    expect(await helpOf("answer")).toContain(
      "Best written as outcomes someone can observe, not as instructions",
    );
  });

  it("a task without criteria has no such section, no field and no line", async () => {
    const { home, repo } = await registered(temp, ANTHROPIC_ONLY);
    const drivers = fakeDrivers(reviewRules());
    const run = await cli(["run", REQUEST], {
      home,
      cwd: repo,
      driverFactory: drivers.factory,
    });
    expect(run.code, run.err).toBe(0);
    const taskId = taskIdFrom(run.out);
    const created = (await logOf(home, taskId)).find(
      (e) => e.type === "task.created",
    );
    expect(created?.payload).not.toHaveProperty("criteria");
    expect(
      drivers
        .calls()
        .map((c) => c.prompt)
        .join("\n"),
    ).not.toContain("## Acceptance criteria\nGiven with");
    const shown = await cli(["show", taskId, "--json"], { home });
    expect(parseJson(Shown, shown.out)).not.toHaveProperty("criteria");
    expect((await cli(["show", taskId], { home })).out).not.toContain(
      "acceptance criteria",
    );
  });

  it("is a usage error for a file that is missing or holds no criterion, before any task exists", async () => {
    const { home, repo } = await registered(temp, ANTHROPIC_ONLY);
    const missing = await cli(["run", REQUEST, "--criteria", "nowhere.txt"], {
      home,
      cwd: repo,
    });
    expect(missing.code).toBe(2);
    expect(missing.err).toContain(
      "error: --criteria nowhere.txt: no such file",
    );
    const empty = join(temp("criteria"), "empty.txt");
    writeFileSync(empty, "\n\n");
    const none = await cli(["run", REQUEST, "--criteria", empty], {
      home,
      cwd: repo,
    });
    expect(none.code).toBe(2);
    expect(none.err).toContain("holds no criterion");
    expect((await cli(["tasks"], { home })).out).not.toContain("t-");
  });
});

describe("a factory with x-ofs.request.criteria: required", () => {
  it("refuses ofs run without --criteria, creates no task, and runs one that has them", async () => {
    const { home, repo } = await registered(temp, ANTHROPIC_ONLY, {
      xofs: { request: { criteria: "required" } },
    });
    const drivers = fakeDrivers(reviewRules({ review: ANSWERED }));
    const refused = await cli(["run", REQUEST], {
      home,
      cwd: repo,
      driverFactory: drivers.factory,
    });
    expect(refused.code).not.toBe(0);
    expect(refused.err).toContain(
      "review-test requires acceptance criteria with every request (x-ofs.request.criteria: required in its factory.yaml)",
    );
    expect(refused.err).toContain("ofs run --criteria <file>");
    expect(drivers.calls()).toEqual([]);
    expect((await cli(["tasks"], { home })).out).not.toContain("t-");

    const file = join(temp("criteria"), "criteria.txt");
    writeFileSync(file, CRITERIA_FILE);
    const run = await cli(["run", REQUEST, "--criteria", file], {
      home,
      cwd: repo,
      driverFactory: drivers.factory,
    });
    expect(run.code, run.err).toBe(0);
  });

  it("is refused by ofs validate when the value is not optional or required", async () => {
    const { home, factory } = await registered(temp, ANTHROPIC_ONLY);
    writeReviewFactory(factory, { xofs: { request: { criteria: "always" } } });
    const bad = await cli(["validate", factory], { home });
    expect(bad.code).not.toBe(0);
    expect(bad.out + bad.err).toContain("/x-ofs/request/criteria");
  });
});
