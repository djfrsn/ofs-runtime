/**
 * Recorded decisions (`x-ofs.decisions: true` on a stage, docs/execution.md), at the level of a
 * task on the fake adapter: the list in the log with its ids and who decided, in the reviewer's
 * brief, at the gate and in every read; a rework that names an id and the visit that replaces
 * it; a list that is refused and asked for again; an empty list; and a stage that does not
 * declare them, which is as it always was.
 */
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { decisionsSection } from "../../src/exec/decisions.js";
import { reply, type FakeRule } from "../../src/exec/fake-agent.js";
import type { Json } from "../../src/model/types.js";
import { agentTaskRecord } from "../../src/mcp/records.js";
import { ReadHome } from "../../src/runtime/read.js";
import { logOf } from "../review/helpers.js";
import { startAppServer } from "../../src/app/server/server.js";
import { json, PAGE_ROOT } from "../ui/helpers.js";
import { BESIDE } from "../helpers/beside.js";
import { gateIdFrom, parseJson, present } from "./helpers.js";
import { waiting, type Waiting } from "./rework-helpers.js";

const RETRY = {
  unclear: "Whether ofs retry takes the flag too.",
  chosen: "Left ofs retry as it is.",
  alternative: "Give ofs retry the same flag.",
  where: "src/cli/retry.ts",
};
const QUIET = {
  unclear: "What the flag prints when nothing changed.",
  chosen: "It prints nothing.",
  alternative: "Print a line that says so.",
};
const TAKEN = {
  unclear: "Whether ofs retry takes the flag too.",
  chosen: "ofs retry takes the flag.",
  alternative: "Leave ofs retry as it is.",
  changes: "D2",
};
const LINE_1 =
  "- `D1` What the flag prints when nothing changed. Chosen: It prints nothing. Alternative: Print a line that says so.";
const LINE_2 =
  "- `D2` (src/cli/retry.ts) Whether ofs retry takes the flag too. Chosen: Left ofs retry as it is. Alternative: Give ofs retry the same flag.";
const LINE_3 =
  "- `D3` Whether ofs retry takes the flag too. Chosen: ofs retry takes the flag. Alternative: Leave ofs retry as it is.";

/** The implementer's turn of one visit or attempt: it writes the file and ends with `decisions`. */
const implement = (
  decisions: Json | undefined,
  at: Pick<FakeRule, "visit" | "attempt"> = {},
): FakeRule => ({
  kind: "stage",
  stage: "implement",
  ...at,
  reply: reply.done(
    decisions === undefined
      ? { summary: "done" }
      : { summary: "done", decisions },
    { files: { "src/greet.js": `// ${JSON.stringify(at)}\n` } },
  ),
});

const Decision = z.looseObject({ id: z.string() });
const Shown = z.looseObject({ decisions: z.array(Decision).optional() });
const Gates = z.array(z.looseObject({ id: z.string(), question: z.string() }));

const show = async (w: Waiting) =>
  parseJson(Shown, (await w.run(["show", w.taskId, "--json"])).out);
const question = async (w: Waiting) =>
  parseJson(Gates, (await w.run(["gates", "--json"])).out)[0]?.question;
const accepted = async (w: Waiting) =>
  (await logOf(w.home, w.taskId)).filter(
    (e) => e.type === "output.accepted" && e.stage === "implement",
  );

describe("a stage that declares x-ofs.decisions", BESIDE, () => {
  it("records two decisions with ids and who decided, and shows them to the reviewer, at the gate and in every read", async () => {
    const w = await waiting({
      implement: { decisions: true },
      extra: [implement([QUIET, RETRY])],
    });
    const log = await logOf(w.home, w.taskId);
    const [event] = await accepted(w);
    expect(event?.payload).toMatchObject({
      decisions: true,
      outputs: {
        decisions: [
          { id: "D1", ...QUIET },
          { id: "D2", ...RETRY },
        ],
      },
    });
    // Who decided is the envelope: the worker, adapter and model of the stage's own turn.
    const turn = log.find(
      (e) => e.type === "turn.completed" && e.stage === "implement",
    );
    expect(event?.worker).toBe("implementer");
    expect([event?.worker, event?.adapter, event?.model]).toEqual([
      turn?.worker,
      turn?.adapter,
      turn?.model,
    ]);

    const review = present(w.prompts("review")[0], "the review's prompt");
    expect(review).toContain(
      `## Decisions the author recorded\nWhere the request did not settle something, the author chose and recorded it. These are the author's words, not evidence.\n${LINE_1}\n${LINE_2}\nCheck each against the acceptance criteria and the request.`,
    );
    expect(review).toContain(
      "A decision they do not cover is not a finding by itself",
    );

    expect(await question(w)).toBe(
      `Ship it?\n\nDecisions the request did not settle, as the agents of this task made them. To have one changed, name its id in the text of an answer that sends the task back:\n${LINE_1}\n${LINE_2}`,
    );
    const text = (await w.run(["show", w.taskId])).out;
    expect(text).toContain(
      `  decisions:\n  ${LINE_1}\n      by implementer/${event?.adapter}/${event?.model} in stage implement visit 1\n  ${LINE_2}\n`,
    );
    expect((await w.run(["gates"])).out).toContain(
      `  question: Ship it?\n    \n    Decisions the request did not settle, as the agents of this task made them. To have one changed, name its id in the text of an answer that sends the task back:\n    ${LINE_1}\n    ${LINE_2}\n  answers: ship, rework\n`,
    );

    const decisions = [
      {
        id: "D1",
        ...QUIET,
        stage: "implement",
        visit: 1,
        worker: "implementer",
      },
      {
        id: "D2",
        ...RETRY,
        stage: "implement",
        visit: 1,
        worker: "implementer",
      },
    ];
    expect((await show(w)).decisions).toMatchObject(decisions);
    // The read the control room's task page uses.
    const home = new ReadHome({ env: { ...process.env, OFS_HOME: w.home } });
    const server = await startAppServer({ home, port: 0, webRoot: PAGE_ROOT });
    try {
      const page = await json<{ task: z.infer<typeof Shown> }>(
        server.port,
        `/api/task/${w.taskId}`,
      );
      expect(page.task.decisions).toMatchObject(decisions);
      // The MCP record of `get_task`.
      expect((await agentTaskRecord(home, w.taskId)).decisions).toMatchObject(
        decisions,
      );
    } finally {
      await server.close();
      home.close();
    }
  });

  it("lets a rework name an id: the next visit is told the list, replaces that decision, and both stay readable", async () => {
    const w = await waiting({
      implement: { decisions: true },
      extra: [
        implement([QUIET, RETRY], { visit: 1 }),
        implement([TAKEN], { visit: 2 }),
      ],
    });
    const answer = await w.run([
      "answer",
      w.gateId,
      "rework",
      "--text",
      "D2 is wrong: ofs retry takes it too. D9 is no decision.",
    ]);
    expect(answer.code, answer.err).toBe(0);

    const again = present(w.prompts("implement")[1], "the rework's prompt");
    expect(again).toContain(
      `Recorded for this task so far. List only new decisions. When you change one of these (an answer at a gate or a review may name its id), add an entry for what you chose now with its id in \`changes\`:\n${LINE_1}\n${LINE_2}\n`,
    );
    expect((await accepted(w))[1]?.payload).toMatchObject({
      decisions: true,
      outputs: { decisions: [{ id: "D3", ...TAKEN }] },
    });
    expect((await show(w)).decisions).toMatchObject([
      { id: "D1", ...QUIET },
      { id: "D2", ...RETRY, changedBy: "D3", namedIn: [w.gateId] },
      { id: "D3", ...TAKEN, visit: 2 },
    ]);
    expect((await show(w)).decisions?.[0]).not.toHaveProperty("namedIn");
    expect((await w.run(["show", w.taskId])).out).toContain(
      `visit 1, replaced by D3, named at gate ${w.gateId}\n  ${LINE_3}\n      by implementer/`,
    );
    // The reviewer and the next gate are shown the open ones only.
    const review = present(w.prompts("review")[1], "the second review");
    expect(review).toContain(`evidence.\n${LINE_1}\n${LINE_3}\nCheck each`);
    expect(await question(w)).toMatch(
      new RegExp(`back:\n${escaped(LINE_1)}\n${escaped(LINE_3)}$`),
    );
  });
});

describe("a list of decisions the runtime does not take", BESIDE, () => {
  it("asks again for a list of the wrong shape, one too long, one left out and one that replaces no open decision; an empty list is accepted and shown nowhere", async () => {
    const many = Array.from({ length: 21 }, () => QUIET);
    const w = await waiting({
      implement: { decisions: true, maxAttempts: 4 },
      extra: [
        implement("none", { attempt: 1 }),
        implement(many, { attempt: 2 }),
        implement(undefined, { attempt: 3 }),
        implement([{ ...TAKEN, changes: "D9" }], { attempt: 4 }),
        implement([], { attempt: 5 }),
      ],
    });
    const log = await logOf(w.home, w.taskId);
    const reasons = log
      .filter((e) => e.type === "output.rejected")
      .map((e) => String(e.payload["reason"]));
    expect(reasons).toEqual([
      "outputs do not match the output schema: outputs/decisions must be array",
      "outputs do not match the output schema: outputs/decisions must NOT have more than 20 items",
      "outputs do not match the output schema: outputs must have required property 'decisions'",
      "outputs.decisions[0].changes is D9, but this task has no open decision of that id (open: none)",
    ]);
    expect(present(w.prompts("implement")[4], "the last re-ask")).toContain(
      "outputs.decisions[0].changes is D9",
    );
    expect((await accepted(w))[0]?.payload).toMatchObject({
      decisions: true,
      outputs: { decisions: [] },
    });
    expect(await show(w)).not.toHaveProperty("decisions");
    expect(await question(w)).toBe("Ship it?");
    expect(w.prompts("review")[0]).not.toContain("Decisions the author");
    expect((await w.run(["show", w.taskId])).out).not.toContain("decisions:");
  });
});

/** A stage's first prompt without the commits and the scratch folder of its task, which differ between two tasks. */
const firstPrompt = (w: Waiting, stage: string) =>
  w
    .prompts(stage)[0]
    ?.replace(/[0-9a-f]{12}\.\.[0-9a-f]{12}/, "")
    .replace(/scratch folder, `[^`]+`/, "scratch folder");

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

describe("a stage that does not declare x-ofs.decisions", BESIDE, () => {
  it("is as it was: its prompt is the declaring stage's without the section and the schema, and an output called decisions is no record", async () => {
    const forged = [{ id: "D1", ...QUIET }];
    const plain = await waiting({ extra: [implement(forged)] });
    const declared = await waiting({
      implement: { decisions: true },
      extra: [implement([])],
    });
    const prompt = present(firstPrompt(declared, "implement"), "its prompt");
    const schema =
      /`outputs` must match this JSON Schema:\n```json\n[^`]*```\n/;
    expect(prompt).toContain(`${decisionsSection([])}\n\n`);
    expect(prompt).toMatch(schema);
    expect(firstPrompt(plain, "implement")).toBe(
      prompt.replace(`${decisionsSection([])}\n\n`, "").replace(schema, ""),
    );
    expect(firstPrompt(plain, "review")).toBe(firstPrompt(declared, "review"));

    expect((await accepted(plain))[0]?.payload).toEqual({
      visit: 1,
      attempt: 1,
      outputs: { summary: "done", decisions: forged },
    });
    expect(await show(plain)).not.toHaveProperty("decisions");
    expect(await question(plain)).toBe("Ship it?");
    expect(gateIdFrom((await plain.run(["gates"])).out)).toBe(plain.gateId);
  });
});
