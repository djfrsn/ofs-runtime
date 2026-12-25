/**
 * Criteria the factory proposes (`x-ofs.request.criteria: proposed` and a stage with
 * `x-ofs.proposeCriteria`, docs/review.md): a task started without criteria has the foreman
 * propose them, a person or a delegate approves or changes them at the stage's gate, and the
 * task then runs as one that was given them. Every command here opens the home anew, so each
 * step after the first is also a restart of the runtime.
 */
import { describe, expect, it } from "vitest";
import { z } from "zod";
import type { FakeRule } from "../../src/exec/fake-agent.js";
import { agentTaskDetail } from "../../src/mcp/records.js";
import type { Json, JsonObject } from "../../src/model/types.js";
import { updateConfig } from "../../src/registry/config.js";
import { getTask, ReadHome } from "../../src/runtime/read.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import type { TaskEvidenceResponse } from "../../src/ui/server/api/evidence-types.js";
import { logOf } from "../review/helpers.js";
import { json, PAGE_ROOT, startUiServer } from "../ui/helpers.js";
import { BESIDE } from "../helpers/beside.js";
import { gateIdFrom, parseJson, personEnv, present } from "./helpers.js";
import { criteriaFile, OLD, refused, waiting } from "./rework-helpers.js";

const FIRST = "Given a name, when greet is called, then the greeting names it.";
const SECOND = "Given no name, when greet is called, then it says so.";
const THIRD = "Given a name, when greet is called twice, then both greet.";
const BY = "role foreman (claude-code/sonnet)";
const PROPOSAL = "criteria.proposed";

const GATE: JsonObject = {
  criteria: {
    prompt: "Approve the criteria?",
    outputs: "approve or reject",
    "x-ofs": { answers: ["approve", "reject"] },
  },
};

const GATED: JsonObject = { gate: "criteria" };
const BACK_OR_ON: Json = [
  {
    stage: "criteria",
    when: "Rejected.",
    "x-ofs": { when: { gate: "criteria", equals: "reject" } },
  },
  { stage: "implement", when: "Otherwise." },
];

/** The stage that proposes, whose gate goes back to it on `reject`; two visits at most. */
function proposing(x: JsonObject = GATED, prompt = "Propose."): JsonObject {
  const stage: JsonObject = {
    worker: "foreman",
    prompt,
    outputs: "The acceptance criteria.",
    "x-ofs": { proposeCriteria: x, maxVisits: 2 },
    to: "implement",
  };
  if ("gate" in x) Object.assign(stage, { gates: GATE, to: BACK_OR_ON });
  return { criteria: stage };
}

/** The foreman's proposal: `lists[visit - 1]`, whatever the attempt. */
function proposes(...lists: Json[]): FakeRule {
  return {
    kind: "stage",
    stage: "criteria",
    reply: (turn) => ({
      result: {
        status: "done",
        outputs: {
          criteria: lists[Number(turn.meta.visit) - 1] ?? lists[0] ?? null,
        },
      },
    }),
  };
}

const PROPOSED = { criteria: "proposed" };

/** A task without criteria; the foreman declares the role `foreman` unless `role` says otherwise. */
const start = (
  lists: Json[] = [[FIRST, SECOND]],
  stage: JsonObject = proposing(),
  role: { foremanRole?: string; unmapped?: boolean } = {
    foremanRole: "foreman",
  },
) =>
  waiting({
    given: [],
    request: PROPOSED,
    stages: stage,
    extra: [proposes(...lists)],
    ...role,
  });

const Detail = z.looseObject({
  status: z.string(),
  criteria: z.array(z.object({ id: z.string(), text: z.string() })).optional(),
  criteriaProposal: z
    .looseObject({
      by: z.string(),
      waiting: z.boolean(),
      criteria: z.array(z.object({ id: z.string(), text: z.string() })),
    })
    .optional(),
  criteriaHistory: z
    .array(
      z.looseObject({
        id: z.string(),
        steps: z.array(z.looseObject({ what: z.string() })),
      }),
    )
    .optional(),
});

type Started = Awaited<ReturnType<typeof start>>;
const detail = async (w: Started) =>
  parseJson(Detail, (await w.run(["show", w.taskId, "--json"])).out);
const typesOf = async (w: Started) =>
  (await logOf(w.home, w.taskId)).map((e) => e.type);

describe(
  "a task started without criteria in a factory that has them proposed",
  BESIDE,
  () => {
    it("has the foreman propose them, waits for approval, and then runs and is reviewed against them", async () => {
      const w = await start();
      const log = await logOf(w.home, w.taskId);
      const proposed = present(
        log.find((e) => e.type === "criteria.proposed"),
        "the proposal",
      );
      expect(proposed).toMatchObject({
        stage: "criteria",
        worker: "foreman",
        adapter: "claude-code",
        model: "sonnet",
        payload: {
          visit: 1,
          role: "foreman",
          gate: "criteria",
          approve: ["approve"],
          criteria: [
            { id: "AC1", text: FIRST },
            { id: "AC2", text: SECOND },
          ],
        },
      });
      // The proposal is a turn like any other: its time and cost are on the task's record.
      expect(
        log.filter(
          (e) => e.type === "turn.completed" && e.stage === "criteria",
        ),
      ).toHaveLength(1);
      // Nothing is in force and no work has started while the gate is open.
      const before = await detail(w);
      expect(before.status).toBe("waiting_gate");
      expect(before.criteria).toBeUndefined();
      expect(before.criteriaProposal).toMatchObject({ by: BY, waiting: true });
      const rt = openRuntime({ env: personEnv({ OFS_HOME: w.home }) });
      try {
        // The record an agent reads carries the proposal too.
        const record = agentTaskDetail(getTask(rt, w.taskId));
        expect(record.criteriaProposal).toMatchObject({ role: "foreman" });
      } finally {
        await rt.close();
      }
      expect(w.prompts("implement")).toHaveLength(0);
      const gates = await w.run(["gates"]);
      expect(gates.out).toContain(`Acceptance criteria proposed by ${BY}:`);
      expect(gates.out).toContain(`AC2: ${SECOND}`);
      expect(w.prompts("criteria")[0]).toContain(
        "## Propose the acceptance criteria",
      );

      const answer = await w.run(["answer", w.gateId, "approve"]);
      expect(answer.code, answer.err).toBe(0);
      const after = await logOf(w.home, w.taskId);
      expect(
        after.find((e) => e.type === "gate.answered")?.payload,
      ).toMatchObject({
        choice: "approve",
        by: "human",
        criteria: proposed.payload["criteria"],
        criteriaOps: [],
      });
      const list = `- \`AC1\` ${FIRST}\n- \`AC2\` ${SECOND}`;
      expect(w.prompts("implement")[0]).toContain(list);
      expect(w.prompts("review")[0]).toContain(list);
      const now = await detail(w);
      expect(now.criteria).toEqual(proposed.payload["criteria"]);
      expect(now.criteriaProposal).toMatchObject({ waiting: false });
      expect((await w.run(["show", w.taskId])).out).toMatch(
        new RegExp(
          `acceptance criteria \\(proposed by role foreman \\(claude-code/sonnet\\) and approved at gate criteria by human at \\S+Z\\):[\\s\\S]*AC1 proposed by role foreman \\(claude-code/sonnet\\) at \\S+Z\\n {4}AC2 proposed by [^\\n]+\\n {4}AC1 approved at gate criteria by human`,
        ),
      );
    });

    it("takes an approval with changes, and the history says who proposed and who changed", async () => {
      const w = await start();
      const answer = await w.run([
        "answer",
        w.gateId,
        "approve",
        "--remove-criterion",
        "AC2",
        "--add-criterion",
        THIRD,
      ]);
      expect(answer.code, answer.err).toBe(0);
      expect(answer.out).toContain(
        `kept AC1: ${FIRST}\n  added AC3: ${THIRD}\n  removed AC2: ${SECOND}`,
      );
      const now = await detail(w);
      expect(now.criteria).toEqual([
        { id: "AC1", text: FIRST },
        { id: "AC3", text: THIRD },
      ]);
      const steps = (now.criteriaHistory ?? []).map((c) => [
        c.id,
        ...c.steps.map((s) => `${s.what} by ${String(s["by"])}`),
      ]);
      expect(steps).toEqual([
        ["AC1", `proposed by ${BY}`, "approved by human"],
        ["AC2", `proposed by ${BY}`, "removed by human"],
        ["AC3", "added by human"],
      ]);
      expect(w.prompts("review")[0]).toContain(`- \`AC3\` ${THIRD}`);
      expect(w.prompts("review")[0]).not.toContain(SECOND);
    });

    it("proposes again after a rejection with the note, under new ids, and ends at the stage's visit limit", async () => {
      const w = await start([[FIRST, SECOND], [THIRD]]);
      // Criteria go with an approval only, and nothing is logged for the refusal.
      await refused(
        w,
        ["reject", "--add-criterion", THIRD],
        "takes criteria only with an answer that approves the proposal (approve)",
      );
      const reject = await w.run([
        "answer",
        w.gateId,
        "reject",
        "--text",
        "Twice, not once.",
      ]);
      expect(reject.code, reject.err).toBe(0);
      expect(w.prompts("criteria")[1]).toContain("Twice, not once.");
      expect(w.prompts("criteria")[1]).toContain(
        "An earlier list of yours was not approved",
      );
      const again = (await logOf(w.home, w.taskId)).filter(
        (e) => e.type === "criteria.proposed",
      );
      expect(again[1]?.payload).toMatchObject({
        visit: 2,
        criteria: [{ id: "AC3", text: THIRD }],
      });
      expect((await detail(w)).criteria).toBeUndefined();
      const second = await w.run([
        "answer",
        gateIdFrom(reject.out),
        "reject",
        "--text",
        "No.",
      ]);
      expect(second.out + second.err).toContain(
        "stage criteria would be entered a 3rd time (maxVisits 2)",
      );
      expect((await detail(w)).status).toBe("failed");
      expect(w.prompts("implement")).toHaveLength(0);
    });
  },
);

/** What `GET /api/task/<id>/evidence` answers over the home as it is. */
async function evidenceOf(w: { home: string; taskId: string }) {
  const reader = new ReadHome({ env: personEnv({ OFS_HOME: w.home }) });
  const server = await startUiServer({
    home: reader,
    port: 0,
    webRoot: PAGE_ROOT,
  });
  try {
    return await json<TaskEvidenceResponse>(
      server.port,
      `/api/task/${w.taskId}/evidence`,
    );
  } finally {
    await server.close();
    reader.close();
  }
}

describe("a factory whose prompt asks for another form", BESIDE, () => {
  it("has its worker told to follow the prompt, and the list is taken", async () => {
    const story = "As a guest I am greeted by my name.";
    const prompt = "Write each criterion as a user story.";
    const w = await start([[story]], proposing(undefined, prompt));
    const [asked, ...again] = w.prompts("criteria");
    expect(asked).toContain(prompt);
    expect(asked).toContain("then follow that prompt");
    expect(again).toEqual([]);
    expect((await w.run(["gates"])).out).toContain(`AC1: ${story}`);
  });
});

describe("the control room's read of a task's criteria", BESIDE, () => {
  it("says the proposal while it waits, and after the answer the list in force with what happened to each", async () => {
    const w = await start();
    const before = await evidenceOf(w);
    expect(before.criteria).toEqual([]);
    expect(before.criteriaFrom).toBe("none");
    expect(before.proposal).toMatchObject({
      by: BY,
      stage: "criteria",
      gate: "criteria",
      waiting: true,
      criteria: [
        { id: "AC1", text: FIRST },
        { id: "AC2", text: SECOND },
      ],
    });
    expect(before.proposal?.at).toEqual(expect.any(String));
    const answer = await w.run([
      "answer",
      w.gateId,
      "approve",
      "--remove-criterion",
      "AC2",
      "--add-criterion",
      THIRD,
    ]);
    expect(answer.code, answer.err).toBe(0);
    const after = await evidenceOf(w);
    expect(after.criteria.map(({ id, text }) => ({ id, text }))).toEqual([
      { id: "AC1", text: FIRST },
      { id: "AC3", text: THIRD },
    ]);
    expect(after.criteriaFrom).toBe("answer");
    expect(after.change).toMatchObject({
      gate: "criteria",
      by: "human",
      proposedBy: BY,
    });
    expect(after.proposal).toMatchObject({ waiting: false });
    expect(
      after.history.map((one) => [
        one.id,
        one.removed,
        ...one.steps.map(({ what, gate }) => `${what}@${gate ?? "-"}`),
      ]),
    ).toEqual([
      ["AC1", false, "proposed@-", "approved@criteria"],
      ["AC2", true, "proposed@-", "removed@criteria"],
      ["AC3", false, "added@criteria"],
    ]);
    // Every step of an answer has the time the page puts its line at.
    for (const { steps } of after.history)
      for (const step of steps) expect(step.at).toEqual(expect.any(String));
  });
});

describe("the gate of a proposal", BESIDE, () => {
  it("keeps the proposal over a restart between it and the answer, and the log stays consistent", async () => {
    const w = await start();
    // Answered without running: the runtime that took the answer ends, another resumes the task.
    const answer = await w.run(["answer", w.gateId, "approve", "--no-run"]);
    expect(answer.code, answer.err).toBe(0);
    expect(w.prompts("implement")).toHaveLength(0);
    const resumed = await w.run(["resume", w.taskId]);
    expect(resumed.code, resumed.err).toBe(0);
    expect(w.prompts("implement")[0]).toContain(`- \`AC1\` ${FIRST}`);
    expect((await typesOf(w)).filter((t) => t === PROPOSAL)).toHaveLength(1);
    const verified = await w.run(["verify", w.taskId]);
    expect(verified.out).toContain(": consistent (");
  });

  it("lets a delegate the machine declares approve", async () => {
    const w = await start();
    updateConfig(personEnv({ OFS_HOME: w.home }), (config) => {
      config.delegates = {
        "criteria-bot": {
          gates: [{ factory: "review-test", gate: "criteria" }],
        },
      };
    });
    const answer = await w.run([
      "answer",
      w.gateId,
      "approve",
      "--as",
      "criteria-bot",
    ]);
    expect(answer.code, answer.err).toBe(0);
    const answered = (await logOf(w.home, w.taskId)).find(
      (e) => e.type === "gate.answered",
    );
    expect(answered?.payload).toMatchObject({
      by: "delegate",
      delegate: "criteria-bot",
      criteria: [{ id: "AC1" }, { id: "AC2" }],
    });
    expect(w.prompts("implement")[0]).toContain(`- \`AC1\` ${FIRST}`);
  });

  it("asks once more for a list it cannot take, then has the person write the criteria", async () => {
    const w = await start(["The greeting is nice."]);
    expect(w.prompts("criteria")).toHaveLength(2);
    expect(w.prompts("criteria")[1]).toContain(
      "outputs.criteria must be a list of strings",
    );
    const log = await logOf(w.home, w.taskId);
    expect(
      log.find((e) => e.type === "criteria.proposed")?.payload,
    ).toMatchObject({ criteria: [], problem: /must be a list of strings/ });
    expect((await w.run(["gates"])).out).toContain(
      `No acceptance criteria are proposed: ${BY} returned no list the task can take`,
    );
    await refused(w, ["approve"], "nothing is proposed at gate");
    const answer = await w.run([
      "answer",
      w.gateId,
      "approve",
      "--criteria",
      criteriaFile(FIRST),
    ]);
    expect(answer.code, answer.err).toBe(0);
    expect((await detail(w)).criteria).toEqual([{ id: "AC1", text: FIRST }]);
    expect(w.prompts("implement")[0]).toContain(`- \`AC1\` ${FIRST}`);
  });

  it("puts them in force with no gate when the stage says approval: none", async () => {
    // A foreman without a role runs on what the factory's files give it: one agent is enough.
    const by = "worker foreman (claude-code/test-model)";
    const w = await start([[FIRST]], proposing({ approval: "none" }), {});
    const types = await typesOf(w);
    expect(types).toContain("criteria.proposed");
    // The first gate the task stops at is the ship gate: the work ran under the proposal.
    expect((await w.run(["gates"])).out).toContain("Ship it?");
    expect(w.prompts("implement")[0]).toContain(
      `The criteria were proposed by ${by} at`,
    );
    expect(w.prompts("review")[0]).toContain(`- \`AC1\` ${FIRST}`);
    expect((await detail(w)).criteriaProposal).toMatchObject({
      by,
      waiting: false,
    });
  });

  it("proposes on a machine that maps no role: the foreman role resolves by default", async () => {
    // One signed-in agent and nothing configured (docs/config.md): the role still has a worker.
    const w = await start([[FIRST]], proposing(), {
      foremanRole: "foreman",
      unmapped: true,
    });
    const proposal = (await detail(w)).criteriaProposal;
    expect(proposal).toMatchObject({ role: "foreman", waiting: true });
    expect(proposal?.by).toBe(BY);
    const answer = await w.run(["answer", w.gateId, "approve"]);
    expect(answer.code, answer.err).toBe(0);
    expect(w.prompts("implement")[0]).toContain(`- \`AC1\` ${FIRST}`);
  });

  it("refuses to be steered past the proposing stage", async () => {
    const w = await start();
    const steered = await w.run(["run", "Another.", "--stage", "implement"]);
    expect(steered.code).toBe(2);
    expect(steered.err).toContain("starts at stage criteria, not at implement");
  });
});

describe(
  "criteria given with the request, and factories that do not have them proposed",
  BESIDE,
  () => {
    it("skips the proposal and its gate for a task that was given criteria", async () => {
      const stage = { stages: proposing(), extra: [proposes([FIRST])] };
      const given = await waiting({ ...stage, request: PROPOSED });
      const plain = await waiting({});
      // The same events as in a factory that knows nothing of proposals.
      expect(await typesOf(given)).toEqual(await typesOf(plain));
      expect(given.prompts("criteria")).toHaveLength(0);
      expect((await detail(given)).criteria).toEqual([
        { id: "AC1", text: OLD },
      ]);
    });

    it("runs a task without criteria as before where nothing is declared, and refuses it where they are required", async () => {
      const plain = await waiting({ given: [] });
      expect(await typesOf(plain)).not.toContain("criteria.proposed");
      expect((await plain.run(["gates"])).out).toContain("Ship it?");
      expect((await detail(plain)).criteriaProposal).toBeUndefined();

      const required = await waiting({ request: { criteria: "required" } });
      const none = await required.run(["run", "No criteria."]);
      expect(none.code).toBe(2);
      expect(none.err).toContain("requires acceptance criteria");
    });
  },
);
