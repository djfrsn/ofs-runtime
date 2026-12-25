/**
 * How the reasoning level a turn reports reads (`src/exec/turn-cost.ts`): on the turn's line in
 * `ofs log` beside its adapter and model, never in the deterministic trace, and counted for
 * `ofs show`. The level is carried on the envelope through the store like the model; a turn
 * without one reads "not reported".
 */
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  newEvent,
  type EventContext,
  type OfsEvent,
} from "../../src/exec/events.js";
import { rootRunId } from "../../src/exec/ids.js";
import { renderLogText } from "../../src/exec/log.js";
import { Store } from "../../src/exec/store.js";
import {
  reportedContext,
  sessionConfigured,
  type TurnEffort,
  turnEffortLine,
  turnEfforts,
  turnEffortsText,
} from "../../src/exec/turn-cost.js";

const root = realpathSync.native(
  mkdtempSync(join(tmpdir(), "ofs-turn-effort-")),
);
const store = Store.open(
  { name: "effort-factory", root: join(root, "factory") },
  { env: { OFS_HOME: join(root, "home") } },
);
afterAll(() => {
  store.close();
  rmSync(root, { recursive: true, force: true });
});

const ref = { sha256: "0".repeat(64), size: 0 };

let n = 0;
/** One `turn.completed` per context, stored in a new task's log. */
function turns(contexts: Array<Partial<EventContext>>): OfsEvent[] {
  n += 1;
  const taskId = `t-eff${String(n).padStart(3, "0")}`;
  return store.append(
    taskId,
    contexts.map((context, i) =>
      newEvent(
        "turn.completed",
        {
          kind: "stage",
          sessionKey: `${taskId}:builder`,
          attempt: i + 1,
          prompt: ref,
          reply: ref,
          toolCalls: 0,
        },
        context,
      ),
    ),
    { runId: rootRunId(taskId), stage: "build", worker: "builder" },
  );
}

const lines = (events: OfsEvent[], deterministic: boolean) =>
  renderLogText(events, { deterministic })
    .trimEnd()
    .split("\n")
    .map((l) => l.replace(/^\S+ #\d+ /, ""));

describe("the effort on a turn's line", () => {
  it("is named beside the adapter and model, and says who decided it", () => {
    const events = turns([
      {
        adapter: "claude-code",
        model: "opus",
        reasoning: { level: "medium", source: "default" },
      },
      {
        adapter: "codex",
        model: "gpt",
        reasoning: { level: "high", source: "selected" },
      },
      { adapter: "opencode", model: "m" },
      {},
    ]);
    expect(events[0]?.reasoning).toEqual({
      level: "medium",
      source: "default",
    });
    expect(events[2]).not.toHaveProperty("reasoning");
    expect(lines(events, false)).toEqual([
      'turn stage build by builder, attempt 1: "" · claude-code/opus, effort medium (default) · cost not reported',
      'turn stage build by builder, attempt 2: "" · codex/gpt, effort high (selected) · cost not reported',
      'turn stage build by builder, attempt 3: "" · opencode/m, effort not reported · cost not reported',
      'turn stage build by builder, attempt 4: "" · effort not reported · cost not reported',
    ]);
  });

  // Like the cost (decision 363): the level depends on the agent's defaults on the machine, not
  // on the work, and two traces of the same run must be identical.
  it("is left out of the deterministic trace", () => {
    const events = turns([
      {
        adapter: "claude-code",
        reasoning: { level: "low", source: "default" },
      },
    ]);
    expect(lines(events, true)).toEqual([
      'turn stage build by builder, attempt 1: ""',
    ]);
  });

  // The level is the agent's own word: a line break in it must not split the record of a turn.
  it("is put on one line in the text, and kept as reported in the event", () => {
    const events = turns([
      {
        adapter: "x",
        model: "m",
        reasoning: { level: "a\nb\t c", source: "default" },
      },
    ]);
    expect(events[0]?.reasoning?.level).toBe("a\nb\t c");
    expect(lines(events, false)).toEqual([
      'turn stage build by builder, attempt 1: "" · x/m, effort a b c (default) · cost not reported',
    ]);
    const turn = turnEfforts(events)[0] ?? fail();
    expect(turnEffortLine(turn)).toBe(
      `#${turn.seq} stage build, attempt 1: x/m, effort a b c (default)`,
    );
    expect(turn.seq).toBe(events[0]?.seq);
  });
});

/** A gate turn deciding gate `name` at attempt 1 of visit 2 of stage `review`. */
const gate = (name: string, seq: number): TurnEffort => ({
  event: name,
  seq,
  kind: "gate",
  stage: "review",
  visit: 2,
  gate: name,
  session: "reviewer",
  attempt: 1,
  place: "local",
  adapter: "x",
  model: "m",
  effort: "low (default)",
});

/** A judge turn at attempt 1 of the judgement whose conversation is `session`. */
const judge = (session: string, seq: number): TurnEffort => ({
  event: session,
  seq,
  kind: "judge",
  session,
  attempt: 1,
  place: "local",
  effort: "x",
});

/** An edge turn from stage `build`, attempt 1, written as event `seq`. */
const edge = (seq: number): TurnEffort => ({
  event: `e${seq}`,
  seq,
  kind: "edge",
  stage: "build",
  session: "foreman",
  attempt: 1,
  place: "local",
  effort: "low (default)",
});

describe("one line per turn", () => {
  // Two gates decided at attempt 1 on the same agent must not read as the same turn.
  it("names the gate a gate turn decided and the visit of the turn", () => {
    expect(turnEffortLine(gate("ship", 7))).toBe(
      "#7 gate ship at stage review, visit 2, attempt 1: x/m, effort low (default)",
    );
    expect(turnEffortLine(gate("merge", 9))).toBe(
      "#9 gate merge at stage review, visit 2, attempt 1: x/m, effort low (default)",
    );
    const stage: TurnEffort = {
      event: "e",
      seq: 3,
      kind: "stage",
      stage: "build",
      visit: 3,
      session: "builder",
      attempt: 2,
      place: "local",
      effort: "not reported",
    };
    expect(turnEffortLine(stage)).toBe(
      "#3 stage build, visit 3, attempt 2: effort not reported",
    );
  });

  // Two judgements at attempt 1 on the same agent (a rescore, or two targets of one scorer).
  it("names a judge turn by its judgement's conversation", () => {
    expect(turnEffortLine(judge("score:quality:task:j-1", 20))).toBe(
      "#20 judge score:quality:task:j-1, attempt 1: effort x",
    );
    expect(turnEffortLine(judge("score:quality:task:j-2", 31))).toBe(
      "#31 judge score:quality:task:j-2, attempt 1: effort x",
    );
  });

  // An edge turn has no visit, and its attempts start at 1 on every visit of its stage: the
  // number of its event in the log is what tells two of them apart.
  it("numbers every turn by its event in the log", () => {
    expect([edge(12), edge(40)].map(turnEffortLine)).toEqual([
      "#12 edge at stage build, attempt 1: effort low (default)",
      "#40 edge at stage build, attempt 1: effort low (default)",
    ]);
  });
});

describe("a session configured as it opened", () => {
  // Bookkeeping like `turn.started`: whether a session was opened or loaded, and a crash before a
  // turn returned, depend on process restarts, so the deterministic trace leaves it out.
  it("says how it opened and what it ran on, outside the deterministic trace", () => {
    n += 1;
    const taskId = `t-eff${String(n).padStart(3, "0")}`;
    const opened = { sessionId: "s-1", action: "new" as const };
    const turn = { kind: "stage" as const, sessionKey: `${taskId}:builder` };
    const events = store.append(
      taskId,
      [
        sessionConfigured(turn, opened),
        sessionConfigured(turn, { ...opened, action: "load" }),
        sessionConfigured(turn, opened, false),
        sessionConfigured(turn, { ...opened, action: "reuse" }),
      ],
      reportedContext(
        { runId: rootRunId(taskId), worker: "builder", adapter: "codex" },
        { model: "gpt", reasoning: { level: "high", source: "selected" } },
      ),
    );
    expect(lines(events, false)).toEqual([
      "session builder opened and configured · codex/gpt, effort high (selected)",
      "session builder loaded and configured · codex/gpt, effort high (selected)",
      "session builder opened, configuring it failed · codex/gpt, effort high (selected)",
      "session builder kept, its level changed · codex/gpt, effort high (selected)",
    ]);
    expect(
      events[2]?.type === "session.configured" && events[2].payload,
    ).toEqual({
      kind: "stage",
      sessionKey: `${taskId}:builder`,
      sessionId: "s-1",
      action: "new",
      configured: false,
    });
    expect(renderLogText(events, { deterministic: true })).toBe("");
    // Not a turn: it is not counted as one.
    expect(turnEfforts(events)).toEqual([]);
  });
});

function fail(): never {
  throw new Error("expected a turn");
}

describe("the efforts of a task's turns", () => {
  it("lists every turn in order and counts them, most turns first", () => {
    const events = turns([
      { reasoning: { level: "medium", source: "default" } },
      {},
      { reasoning: { level: "medium", source: "default" } },
      { reasoning: { level: "high", source: "selected" } },
    ]);
    const listed = turnEfforts(events);
    expect(listed.map((t) => [t.attempt, t.effort])).toEqual([
      [1, "medium (default)"],
      [2, "not reported"],
      [3, "medium (default)"],
      [4, "high (selected)"],
    ]);
    expect(listed[1]).not.toHaveProperty("reasoning");
    expect(turnEffortsText(listed)).toBe(
      "medium (default) on 2 turns, high (selected) on 1 turn, not reported on 1 turn",
    );
    expect(turnEffortsText([])).toBe("");
  });
});

describe("the context of a returned turn's events", () => {
  it("takes the model and level the agent reported over what the runtime knew", () => {
    const before: EventContext = { runId: "t-x/root", model: "asked" };
    expect(
      reportedContext(before, {
        model: "answered",
        reasoning: { level: "low", source: "default" },
      }),
    ).toEqual({
      runId: "t-x/root",
      model: "answered",
      reasoning: { level: "low", source: "default" },
    });
    expect(reportedContext(before, {})).toEqual(before);
  });
});
