/**
 * The precedence of a reasoning level, each step: the level the task asked for for the worker's
 * role (`ofs run --effort`), the role's `reasoningLevel` in the machine config, the worker's own
 * `harness.reasoningLevel` from the factory files, then the agent's own default. For a reviewer
 * the chosen entry of the mapping stands in for the role, and `review.assigned` says the level
 * the turns of that visit run at (docs/review.md, decision 398). Fake agent; no model.
 */
import { describe, expect, it } from "vitest";
import { BESIDE } from "../helpers/beside.js";
import { logOf } from "../review/helpers.js";
import { ANTHROPIC_ONLY, type Roles } from "../review/machines.js";
import {
  assignedLevel,
  effortRunner,
  FACTORY_LEVEL,
  levels,
  withLevels,
} from "./effort-helpers.js";
import { useTemp } from "./helpers.js";

// The tests run beside each other: most of their time is spent waiting for programs.
const temp = useTemp("file");
const runTask = effortRunner(temp);

describe("the precedence of a reasoning level", BESIDE, () => {
  it("1. the task's level for the role wins over the role's configured level", async () => {
    const { calls } = await runTask(withLevels({ worker: "low" }), [
      "--effort",
      "high",
    ]);
    expect(levels(calls, "implementer")).toEqual(["high"]);
  });

  it("2. the role's configured level wins over the worker's own", async () => {
    const { calls } = await runTask(
      withLevels({ worker: "low" }),
      [],
      FACTORY_LEVEL,
    );
    expect(levels(calls, "implementer")).toEqual(["low"]);
  });

  it("3. the worker's own level stands when neither names one", async () => {
    const { calls } = await runTask(ANTHROPIC_ONLY, [], FACTORY_LEVEL);
    expect(levels(calls, "implementer")).toEqual(["medium"]);
  });

  it("4. no level at all: the agent's own default", async () => {
    const { calls } = await runTask(ANTHROPIC_ONLY, []);
    expect(levels(calls, "implementer")).toEqual([null]);
  });

  // The same four steps for the reviewer, whose harness is rebuilt from `review.assigned`: the
  // level of the entry the reviewer came from, and the worker's own as the fallback under it.
  // The mapped case carries the factory level too (`medium`), so `low` winning is the mapping
  // winning, and not just the only level there was.
  it("holds for the reviewer too, and `review.assigned` says the level its turns use", async () => {
    const mapped = await runTask(
      withLevels({ reviewer: "low" }),
      [],
      FACTORY_LEVEL,
    );
    expect(levels(mapped.calls, "reviewer")).toEqual(["low"]);
    expect(await assignedLevel(mapped.home, mapped.taskId)).toBe("low");

    const ownLevel = await runTask(ANTHROPIC_ONLY, [], FACTORY_LEVEL);
    expect(levels(ownLevel.calls, "reviewer")).toEqual(["medium"]);
    expect(await assignedLevel(ownLevel.home, ownLevel.taskId)).toBe("medium");

    const none = await runTask(ANTHROPIC_ONLY, []);
    expect(levels(none.calls, "reviewer")).toEqual([null]);
    expect(await assignedLevel(none.home, none.taskId)).toBeUndefined();

    // The task's level wins over both of the levels under it, not just over one.
    const asked = await runTask(
      withLevels({ reviewer: "low" }),
      ["--effort", "reviewer=high"],
      FACTORY_LEVEL,
    );
    expect(levels(asked.calls, "reviewer")).toEqual(["high"]);
    expect(await assignedLevel(asked.home, asked.taskId)).toBe("high");
  });
});

describe("the level of a reviewer that escalates", BESIDE, () => {
  // The escalation model of a high-risk review is another entry: it does not take the level of
  // the role's own mapping, but the level the worker declares in the factory is the worker's and
  // follows it, and an effort the task asks for wins over both.
  it("an escalation model takes the factory's level, not the role mapping's", async () => {
    const roles = {
      ...ANTHROPIC_ONLY,
      reviewer: {
        adapter: "claude-code",
        model: "sonnet",
        reasoningLevel: "low",
        escalation: { model: "claude-fable-5" },
      },
    } satisfies Roles;
    const high = { risk: { default: "high" } };
    const declared = { ...high, ...FACTORY_LEVEL };

    const withFactory = await runTask(roles, [], declared);
    expect(await assignedLevel(withFactory.home, withFactory.taskId)).toBe(
      "medium",
    );
    expect(levels(withFactory.calls, "reviewer")).toEqual(["medium"]);

    const neither = await runTask(roles, [], high);
    expect(await assignedLevel(neither.home, neither.taskId)).toBeUndefined();
    expect(levels(neither.calls, "reviewer")).toEqual([null]);

    const asked = await runTask(roles, ["--effort", "reviewer=high"], declared);
    expect(await assignedLevel(asked.home, asked.taskId)).toBe("high");
    expect(levels(asked.calls, "reviewer")).toEqual(["high"]);
  });

  // The same, for an escalation on the **same model** as the role's own mapping: it is still
  // another entry, so the mapping's `low` is not lent to it — the level that follows the worker
  // to whichever model reviews is the one its factory files declare.
  it("an escalation on the role's own model does not inherit the mapping's level", async () => {
    const roles = {
      ...ANTHROPIC_ONLY,
      reviewer: {
        adapter: "claude-code",
        model: "sonnet",
        reasoningLevel: "low",
        escalation: { model: "sonnet" },
      },
    } satisfies Roles;
    const high = { risk: { default: "high" } };

    const withFactory = await runTask(roles, [], { ...high, ...FACTORY_LEVEL });
    const assigned = (await logOf(withFactory.home, withFactory.taskId)).find(
      (e) => e.type === "review.assigned",
    );
    expect(assigned?.payload["model"]).toBe("sonnet");
    expect(assigned?.payload["escalated"]).toBe(true);
    expect(assigned?.payload["reasoningLevel"]).toBe("medium");
    expect(levels(withFactory.calls, "reviewer")).toEqual(["medium"]);

    // Without a level in the factory files there is nothing under the entry: the agent's own
    // default stands, and `low` stays with the model the mapping chose it for.
    const neither = await runTask(roles, [], high);
    expect(await assignedLevel(neither.home, neither.taskId)).toBeUndefined();
    expect(levels(neither.calls, "reviewer")).toEqual([null]);

    const asked = await runTask(roles, ["--effort", "reviewer=high"], {
      ...high,
      ...FACTORY_LEVEL,
    });
    expect(await assignedLevel(asked.home, asked.taskId)).toBe("high");
    expect(levels(asked.calls, "reviewer")).toEqual(["high"]);
  });
});
