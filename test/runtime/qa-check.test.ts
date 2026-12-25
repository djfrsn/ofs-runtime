/**
 * `ofs qa check`: after a change was merged, an agent that did not review it tries to break it
 * (docs/review.md, "An agent that checks after the merge"). What it finds is written into the log
 * of the finished task before it sees the review, and only marks are added afterwards.
 */
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { newEvent } from "../../src/exec/events.js";
import { reply } from "../../src/exec/fake-agent.js";
import { rootRunId } from "../../src/exec/ids.js";
import { IMPLEMENTER_CHAT, IMPLEMENTER_SUMMARY } from "../review/helpers.js";
import { ANTHROPIC_ONLY, MIXED } from "../review/machines.js";
import { gitIn, present, taskIdFrom, useTemp } from "./helpers.js";
import {
  BLOCKED,
  checker,
  CRITERION,
  FOUND,
  GATE_TEXT,
  marks,
  NOTED,
  qaCheckHome,
  REQUEST,
  returns,
} from "./qa-check-kit.js";

const temp = useTemp();
type Home = Awaited<ReturnType<typeof qaCheckHome>>;

const landedCommit = (h: Home, id: string) =>
  present(
    h
      .eventsOf(id, "workspace.committed")
      .map(({ payload }) => payload.commit)
      .at(-1),
    "the commit of the task",
  );

/** What the QA task was asked to check. */
const asked = (h: Home, qa: string) =>
  present(h.eventsOf(qa, "qa.asked")[0], "what was asked").payload;

describe("starting a check (AC1)", () => {
  it("starts one task on the merged code, by the task's id, ticket, commit or pull request", async () => {
    const h = await qaCheckHome(temp, { rules: [checker(returns())] });
    const id = await h.finished("--ticket", "WEB-7");
    const commit = landedCommit(h, id);
    h.read((store) =>
      store.append(
        id,
        [
          newEvent("deliver.pull_request", {
            visit: 1,
            attempt: 1,
            action: "opened",
            url: "https://github.com/example-test/app/pull/41",
            number: 41,
            base: "main",
            head: "ofs/x",
            commit,
            draft: false,
          }),
        ],
        { runId: rootRunId(id) },
      ),
    );
    const before = h.read((store) => store.getTask(id));
    for (const named of [id, "WEB-7", commit.slice(0, 10), "#41"]) {
      const known = h.tasks().length;
      const qa = await h.checked(named);
      expect(h.tasks()).toHaveLength(known + 1);
      expect(asked(h, qa)).toMatchObject({
        task: id,
        commit,
        before: gitIn(h.repo, "rev-parse", `${commit}^`),
        by: "human",
        actor: { name: "sam" },
      });
      const [prepared] = h.eventsOf(qa, "workspace.prepared");
      expect(prepared?.payload.baseCommit).toBe(commit);
      expect(h.eventsOf(qa, "stage.started").map((e) => e.stage)).toEqual([
        "qa",
      ]);
      expect(h.read((store) => store.getTask(qa)?.status)).toBe("completed");
    }
    expect(h.read((store) => store.getTask(id))).toEqual(before);
  });

  it("says what it queued, and that the checked task is unchanged", async () => {
    const h = await qaCheckHome(temp);
    const id = await h.finished();
    const out = await h.ok("qa", "check", id);
    expect(out).toMatch(/queued task t-\w+ "Check: .*" in review-test/);
    expect(out).toContain("no runner is running");
    expect(out).toContain("the checked task is unchanged (completed)");
  });

  it("names what to add in a factory without the stage", async () => {
    const h = await qaCheckHome(temp, { withoutStage: true });
    const id = await h.finished();
    const refused = await h.run("qa", "check", id);
    expect(refused.code).toBe(2);
    expect(refused.err).toContain("x-ofs.checkMerged");
    expect(refused.err).toContain("docs/review.md");
    expect(h.tasks()).toHaveLength(1);
  });

  it("is the only way into the stage", async () => {
    const h = await qaCheckHome(temp);
    const refused = await h.run("run", REQUEST, "--stage", "qa", "--detach");
    expect(refused.code).toBe(2);
    expect(refused.err).toContain("ofs qa check");
    expect(h.tasks()).toHaveLength(0);
  });

  it("refuses the options of a record a person makes", async () => {
    const h = await qaCheckHome(temp);
    const id = await h.finished();
    const refused = await h.run("qa", "check", id, "--fix");
    expect(refused.code).toBe(2);
    expect(refused.err).toContain("--fix");
    expect(h.tasks()).toHaveLength(1);
  });
});

describe("what cannot be checked (AC8)", () => {
  it("refuses a QA task, and a second check while one is open", async () => {
    const h = await qaCheckHome(temp, { rules: [checker(returns())] });
    const id = await h.finished();
    const { task: qa } = JSON.parse(await h.ok("qa", "check", id, "--json"));
    const second = await h.run("qa", "check", id);
    expect(second.code).toBe(2);
    expect(second.err).toContain(`being checked already, by task ${qa}`);
    await h.ok("start", "--drain");
    const again = await h.run("qa", "check", qa);
    expect(again.code).toBe(2);
    expect(again.err).toContain("is itself a check of a merged change");
    expect(h.tasks()).toHaveLength(2);
  });

  it("refuses a task that landed nothing, and one that has not ended", async () => {
    const h = await qaCheckHome(temp);
    const file = join(h.factory, "factory.yaml");
    writeFileSync(
      file,
      readFileSync(file, "utf8").replace("LANDS: merged", "LANDS: nothing"),
    );
    const open = taskIdFrom(await h.ok("run", REQUEST, "--detach"));
    const running = await h.run("qa", "check", open);
    expect(running.code).toBe(2);
    expect(running.err).toContain("has not ended");
    await h.ok("cancel", open);
    const id = await h.finished();
    const nothing = await h.run("qa", "check", id);
    expect(nothing.code).toBe(2);
    expect(nothing.err).toContain("landed nothing as far as its log says");
    expect(h.tasks()).toHaveLength(2);
  });

  it("asks for the commit when the log names none this machine has", async () => {
    const h = await qaCheckHome(temp);
    const id = await h.finished();
    const refused = await h.run("qa", "check", id, "--commit", "abcdef1234");
    expect(refused.code).toBe(2);
    expect(refused.err).toContain("after a git fetch");
    expect(h.tasks()).toHaveLength(1);
  });
});

describe("the first step (AC2, AC3)", () => {
  it("holds the request, the criteria and both commits, and nothing of the review", async () => {
    const h = await qaCheckHome(temp, { rules: [checker(returns())] });
    const id = await h.finished();
    const qa = await h.checked(id);
    const { commit, before } = asked(h, qa);
    const [first, second, ...more] = h.turns();
    expect(more).toEqual([]);
    const sent = JSON.stringify(first);
    for (const text of [REQUEST, CRITERION, commit, before])
      expect(sent).toContain(text);
    const secrets = [
      BLOCKED,
      NOTED,
      GATE_TEXT,
      IMPLEMENTER_SUMMARY,
      IMPLEMENTER_CHAT,
    ];
    for (const secret of secrets) expect(sent).not.toContain(secret);
    expect(first?.prompt).toContain("Do not look for the review");
    expect(first?.readOnly).toBe(true);
    // The review, and nothing else of them, is in the second step of the same conversation.
    expect(second?.sessionKey).toBe(first?.sessionKey);
    expect(second?.prompt).toContain(BLOCKED);
    expect(second?.prompt).toContain(NOTED);
    expect(second?.prompt).not.toContain(GATE_TEXT);
  });

  it("refuses a finding that shows no failure and says what is missing", async () => {
    const unseen = { how: "", printed: "" };
    const h = await qaCheckHome(temp, {
      rules: [
        {
          kind: "stage",
          stage: "qa",
          attempt: 2,
          reply: reply.done({
            result: "accepted",
            suspicions: [FOUND.what],
            note: "I read it and ran it once.",
          }),
        },
        checker(returns(unseen), marks([])),
      ],
    });
    const id = await h.finished();
    const qa = await h.checked(id);
    const [refused] = h.eventsOf(qa, "output.rejected");
    expect(refused?.payload.reason).toContain("`how`");
    expect(refused?.payload.reason).toContain("`printed`");
    expect(refused?.payload.reason).toContain("`suspicions`");
    // The same words as a suspicion are recorded and return nothing.
    const [check] = await h.checks(id);
    expect(check).toMatchObject({ result: "accepted", findings: [] });
    expect(check.note).toContain(`Suspected, not shown:\n- ${FOUND.what}`);
  });

  it("records what the same steps did on the commit before", async () => {
    const h = await qaCheckHome(temp, {
      rules: [
        checker(
          reply.done({
            result: "returned",
            findings: [FOUND, { ...FOUND, what: "older", before: "fails" }],
          }),
          marks([
            { finding: 1, review: "silent" },
            { finding: 2, review: "noted" },
          ]),
        ),
      ],
    });
    const id = await h.finished();
    const { before } = asked(h, await h.checked(id));
    const [check] = await h.checks(id);
    const [broken, older] = check.findings;
    expect(broken).toMatchObject({ cause: "reproduced", before });
    expect(older.cause).toBeUndefined();
    expect(older.shown).toContain("it was there before this change");
  });

  it("needs the reason of a change that could not be checked", async () => {
    const h = await qaCheckHome(temp, {
      rules: [
        {
          kind: "stage",
          stage: "qa",
          attempt: 2,
          reply: reply.done({ result: "not-checked", note: "No network." }),
        },
        checker(reply.done({ result: "not-checked" }), marks([])),
      ],
    });
    const id = await h.finished();
    await h.checked(id);
    const [check] = await h.checks(id);
    expect(check).toMatchObject({ result: "not-checked", note: "No network." });
  });
});

describe("who checks (AC5)", () => {
  const roles = {
    ...MIXED,
    worker: { adapter: "claude-code", model: "opus" },
    reviewer: {
      adapter: "codex",
      model: "gpt-6.1-sol",
      candidates: [{ adapter: "claude-code", model: "claude-fable-5" }],
    },
  };

  it("is the strong agent that did not review the task", async () => {
    const h = await qaCheckHome(temp, { roles, rules: [checker(returns())] });
    const id = await h.finished();
    expect(h.eventsOf(id, "review.assigned")[0]?.payload.adapter).toBe("codex");
    const qa = await h.checked(id);
    const other = { adapter: "claude-code", model: "claude-fable-5" };
    expect(h.eventsOf(qa, "qa.assigned")[0]?.payload).toMatchObject({
      ...other,
      role: "qa",
      reviewed: false,
      independence: "different-model",
    });
    expect(h.turns()[0]?.worker.harness).toMatchObject({
      type: other.adapter,
      model: other.model,
    });
    const [check] = await h.checks(id);
    expect(check.checker).toEqual({
      ...other,
      task: qa,
      reviewed: false,
      independence: "different-model",
    });
  });

  it("is the other one also where only the reviewer's entry names a stronger model", async () => {
    const [codex, claude] = [
      { adapter: "codex", model: "gpt-6.1-sol" },
      { adapter: "claude-code", model: "sonnet" },
    ];
    const h = await qaCheckHome(temp, {
      roles: {
        ...roles,
        reviewer: {
          ...codex,
          escalation: { model: "gpt-6.3-astra" },
          candidates: [claude],
        },
      },
      rules: [checker(returns())],
    });
    const id = await h.finished();
    expect(h.eventsOf(id, "review.assigned")[0]?.payload).toMatchObject(codex);
    await h.checked(id);
    const [check] = await h.checks(id);
    expect(check.checker).toMatchObject({ ...claude, reviewed: false });
  });

  it("is one of the role qa's own candidates where the machine names them", async () => {
    const h = await qaCheckHome(temp, {
      roles: { ...roles, qa: { adapter: "opencode", model: "acme/strong" } },
      rules: [checker(returns())],
    });
    const id = await h.finished();
    await h.checked(id);
    const [check] = await h.checks(id);
    expect(check.checker).toMatchObject({
      adapter: "opencode",
      model: "acme/strong",
      independence: "different-family",
    });
  });

  it("is a strong model in a new conversation where there is one agent only", async () => {
    const one = {
      ...ANTHROPIC_ONLY,
      reviewer: { adapter: "claude-code", model: "opus" },
    };
    const h = await qaCheckHome(temp, {
      roles: one,
      rules: [checker(returns())],
    });
    const id = await h.finished();
    await h.checked(id);
    const [check] = await h.checks(id);
    expect(check.checker).toMatchObject({
      adapter: "claude-code",
      model: "opus",
      reviewed: true,
      independence: "same-model-new-session",
    });
    expect(await h.ok("qa", id)).toContain(
      "the author's model, in a new conversation; it had reviewed the task too",
    );
  });
});

describe("the list of a task's checks (AC6)", () => {
  it("has the finding, how it was shown, the review's word and the fix, which nobody started", async () => {
    const h = await qaCheckHome(temp, {
      rules: [
        checker(
          returns(),
          marks(
            [{ finding: 1, review: "silent" }],
            [{ finding: 1, verdict: "real", shown: "It lacked one." }],
          ),
        ),
      ],
    });
    const id = await h.finished();
    await h.checked(id);
    const out = await h.ok("qa", id);
    for (const text of [
      FOUND.what,
      FOUND.how,
      FOUND.printed,
      "the review had said nothing of it",
      "returned by qa (agent) (compared with the review)",
      "a real problem: It lacked one.",
      `ofs qa ${id} --replaces 1 --fix`,
    ])
      expect(out).toContain(text);
    expect(h.tasks()).toHaveLength(2);
    // A fix somebody starts keeps who checked, and is offered no second time.
    await h.ok("qa", id, "--replaces", "1", "--fix");
    const [check] = await h.checks(id);
    expect(check).toMatchObject({
      checker: { reviewed: false },
      reviewed: [{}],
    });
    expect(await h.ok("qa", id)).not.toContain("--fix");
  });
});

it("checks after the workspace of the task is gone", async () => {
  const h = await qaCheckHome(temp, { rules: [checker(returns())] });
  const id = await h.finished();
  const commit = landedCommit(h, id);
  const [prepared] = h.eventsOf(id, "workspace.prepared");
  const dir = h.read((store) => join(store.paths.workspaces, id));
  expect(prepared?.payload.repos).toHaveLength(1);
  rmSync(dir, { recursive: true, force: true });
  const qa = await h.checked(id);
  expect(asked(h, qa).commit).toBe(commit);
});
