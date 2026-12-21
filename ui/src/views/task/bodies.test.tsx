import { render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, test } from "vitest";
import type { EventView } from "../../../../src/ui/server/api-types.ts";
import { ServicesProvider } from "../../data/services.tsx";
import { fakeServices } from "../../testing/fakes.ts";
import { EventBody } from "./bodies.tsx";
import type { BodyContext } from "./event-parts.tsx";
import { eventFlag } from "./event-flags.ts";
import { isUnknown, kindOf } from "./kinds.ts";
import { KNOWN } from "./known-events.ts";
import { ev, REPLY_REF, TASK } from "./test-data.ts";

const CONTEXT: BodyContext = {
  taskId: TASK,
  openGates: new Map([["g-1", ["ofs answer g-1 approve"]]]),
};

/** The page's services around a body: its long texts are read through them. */
function wrapper(props: { readonly children: ReactNode }) {
  return (
    <ServicesProvider services={fakeServices(new Map()).services}>
      {props.children}
    </ServicesProvider>
  );
}

function shown(event: EventView): string {
  const { container } = render(<EventBody event={event} context={CONTEXT} />, {
    wrapper,
  });
  return container.textContent ?? "";
}

describe("each event type the page knows says what happened in words", () => {
  for (const [type, payload, words] of KNOWN) {
    test(type, () => {
      const event = ev(type, payload);
      expect(isUnknown(event)).toBe(false);
      const text = shown(event);
      for (const word of words) expect(text).toContain(word);
    });
  }
});

describe("a payload that is missing or of another form never hides the event", () => {
  for (const [type] of KNOWN) {
    test(type, () => {
      const text = shown(ev(type, "not an object"));
      expect(text.length).toBeGreaterThan(0);
      expect(kindOf(ev(type, null))).not.toBe("other");
    });
  }
});

test("an unknown type and a newer schema are shown as stored, with every field", () => {
  const unknown = ev(
    "deploy.announced",
    { note: "to staging" },
    {
      runId: "t-1/root",
    },
  );
  const text = shown(unknown);
  expect(text).toContain("Unknown event type deploy.announced");
  expect(text).toContain("this page does not know it; shown as stored");
  expect(text).toContain('"note": "to staging"');
  expect(text).toContain('"runId": "t-1/root"');
  expect(kindOf(unknown)).toBe("other");
  const newer = ev("stage.ended", { visit: 1 }, { schemaVersion: 2 });
  expect(shown(newer)).toContain(
    "Event stage.ended of schema version 2 · this page reads version 1; shown as stored",
  );
  const odd = ev("stage.ended", {}, { schemaVersion: "two" });
  expect(isUnknown(odd)).toBe(true);
  expect(shown(odd)).toContain("Unknown event type stage.ended");
  expect(isUnknown(ev("stage.ended", {}, { schemaVersion: 1 }))).toBe(false);
});

test("a target sync says what came of it: a conflict, a fetch that failed, nothing to merge", () => {
  const base = { visit: 1, attempt: 1, base: "main", durationMs: 10 };
  const conflict = shown(
    ev("deliver.synced", {
      ...base,
      outcome: "conflict",
      head: "1111111111aaaa",
      target: "2222222222bbbb",
      conflicts: ["a.ts", "b.ts"],
      conflictCount: 3,
    }),
  );
  expect(conflict).toContain(
    "Merging main (2222222222) conflicts: sent back through rework",
  );
  expect(conflict).toContain("3 files git could not merge");
  expect(conflict).toContain("1 more not listed in the log");
  const failed = shown(
    ev("deliver.synced", {
      ...base,
      outcome: "failed",
      head: "1111111111aaaa",
      reason: "the fetch of main from the remote origin failed",
    }),
  );
  expect(failed).toContain(
    "Target branch not synced: the delivery goes on without it",
  );
  expect(failed).toContain("the fetch of main from the remote origin failed");
  const refused = shown(
    ev("deliver.synced", {
      ...base,
      outcome: "refused",
      head: "1111111111aaaa",
      target: "2222222222bbbb",
      reason: "main and the task's branch share no history",
      recheck: true,
    }),
  );
  expect(refused).toContain(
    "Merging main (2222222222) refused: sent back through rework",
  );
  expect(refused).toContain("the last look before the push");
  expect(refused).toContain("share no history");
  const blocked = shown(
    ev("deliver.synced", {
      ...base,
      outcome: "blocked",
      head: "1111111111aaaa",
      target: "2222222222bbbb",
      reason: "git could not merge main without a worktree",
    }),
  );
  expect(blocked).toContain(
    "Merging main (2222222222) could not be done: nothing is pushed",
  );
  const current = shown(
    ev("deliver.synced", {
      ...base,
      outcome: "current",
      head: "1111111111aaaa",
      target: "2222222222bbbb",
    }),
  );
  expect(current).toContain(
    "Up to date with main (2222222222): nothing merged",
  );
  const clean = shown(
    ev("deliver.synced", {
      ...base,
      outcome: "merged",
      head: "1111111111aaaa",
      target: "2222222222bbbb",
      merged: "3333333333cccc",
      overlap: [],
    }),
  );
  expect(clean).toContain("The merge brought in no file the task changed.");
  const unread = shown(
    ev("deliver.synced", {
      ...base,
      outcome: "merged",
      head: "1111111111aaaa",
      target: "2222222222bbbb",
      merged: "3333333333cccc",
      overlap: [],
      overlapUnread: true,
    }),
  );
  expect(unread).toContain("could not list the files both sides changed");
  expect(unread).not.toContain("brought in no file");
  const overlap = shown(
    ev("deliver.synced", {
      ...base,
      outcome: "merged",
      head: "1111111111aaaa",
      target: "2222222222bbbb",
      merged: "3333333333cccc",
      overlap: ["src/shared.ts"],
      fetchMs: 420,
    }),
  );
  expect(overlap).toContain(
    "Merge made: main (2222222222) and 1111111111 as 3333333333, which the branch moves to before the checks",
  );
  expect(overlap).toContain("fetch 420 ms");
  expect(overlap).toContain("1 file both sides changed");
  expect(overlap).toContain("src/shared.ts");
  expect(isUnknown(ev("deliver.synced", {}))).toBe(false);
  expect(shown(ev("deliver.synced", "not an object")).length).toBeGreaterThan(
    0,
  );
  expect(kindOf(ev("deliver.synced", {}))).toBe("commit");
});

test("a turn with no reported cost says so, never $0.00", () => {
  const text = shown(
    ev("turn.completed", {
      kind: "stage",
      attempt: 1,
      usage: { inputTokens: 10 },
    }),
  );
  expect(text).toContain("10 in / not reported out · cost not reported");
  expect(text).toContain("0 tool calls");
  expect(text).not.toContain("$0.00");
  expect(text).toContain("stage plan");
});

test("a turn names the reasoning effort its agent reported, or that none was", () => {
  const at = shown(
    ev(
      "turn.completed",
      { kind: "stage", attempt: 1 },
      { reasoning: { level: "medium", source: "default" } },
    ),
  );
  expect(at).toContain(
    "planner · claude-code / fixture-model · effort medium (default)",
  );
  // An agent that reports none, and a turn logged before the runtime recorded it.
  expect(shown(ev("turn.completed", { kind: "stage", attempt: 1 }))).toContain(
    "effort not reported",
  );
});

test("a session the runtime opened names the effort its agent reported as it opened", () => {
  const opened = ev(
    "session.configured",
    { sessionKey: "t-1:planner", sessionId: "s-1", action: "new" },
    { reasoning: { level: "high", source: "selected" } },
  );
  expect(isUnknown(opened)).toBe(false);
  expect(kindOf(opened)).toBe("session");
  expect(shown(opened)).toContain(
    "planner · claude-code / fixture-model · effort high (selected)",
  );
  expect(
    shown(
      ev("session.configured", {
        sessionKey: "t-1:planner",
        sessionId: "s-1",
        action: "load",
      }),
    ),
  ).toContain("Session loaded t-1:planner");
  // A kept session whose level the agent changed between turns.
  expect(
    shown(
      ev("session.configured", {
        sessionKey: "t-1:planner",
        sessionId: "s-1",
        action: "reuse",
      }),
    ),
  ).toContain("Session kept, level changed t-1:planner");
  // A session that opened, but selecting its settings then failed.
  expect(
    shown(
      ev("session.configured", {
        sessionKey: "t-1:planner",
        sessionId: "s-1",
        action: "new",
        configured: false,
      }),
    ),
  ).toContain("Session opened, configuring it failed t-1:planner");
});

test("a turn whose cost the runtime estimated says it is an estimate", () => {
  const text = shown(
    ev("turn.completed", {
      kind: "stage",
      attempt: 1,
      usage: {
        inputTokens: 1900,
        outputTokens: 20,
        cachedReadTokens: 800,
        estimatedCostUsd: 0.00026,
      },
    }),
  );
  expect(text).toContain("1.9k in / 20 out · ~$0.0003 estimated");
  expect(text).not.toContain("cost not reported");
});

test("a reply's preview the server cut is marked as cut, with the way to read the rest", () => {
  const text = shown(
    ev("turn.completed", { kind: "judge", attempt: 1, reply: REPLY_REF }),
  );
  expect(text).toContain("Agent turn · judges");
  expect(text).toContain("<script>alert(1)</script> is shown as text");
  expect(text).toContain("… cut here; “Show reply” reads all 2.0 KB");
  const whole = shown(
    ev("turn.completed", {
      reply: { ...REPLY_REF, preview: "short", size: 5 },
    }),
  );
  expect(whole).toContain("short");
  expect(whole).not.toContain("cut here");
});

test("a check whose command printed nothing says no output, not a button", () => {
  render(
    <EventBody
      event={ev("check.ran", {
        name: "x",
        passed: true,
        exitCode: 0,
        output: { ...REPLY_REF, size: 0, preview: "" },
      })}
      context={CONTEXT}
    />,
    { wrapper },
  );
  expect(screen.getByText("no output")).toBeTruthy();
  expect(screen.queryByRole("button")).toBeNull();
});

test("a gate opened that is no longer open shows no commands", () => {
  const text = shown(
    ev("gate.opened", {
      gateId: "g-closed",
      gate: "ship",
      answers: ["approve"],
    }),
  );
  expect(text).toContain("Permitted answers");
  expect(text).toContain("at the end of the stage");
  expect(text).not.toContain("Open now");
});

test("an edge by code and a model gate need no worker", () => {
  expect(
    shown(
      ev("edge.chosen", {
        from: "a",
        to: "b",
        how: "code",
        options: [{ to: "b" }],
      }),
    ),
  ).toContain("Edge a → b · by code (the only edge)");
  expect(
    shown(
      ev("gate.evaluated", { gate: "g", open: true, how: "model" }, {}, [
        "worker",
      ]),
    ),
  ).toContain("Gate g opens · decided by the worker");
  expect(
    shown(ev("gate.evaluated", { gate: "g", how: "openIf", exitCode: null })),
  ).toContain("exited without a code");
  expect(shown(ev("edge.chosen", {}, {}, ["worker"]))).toContain(
    "by the scope worker: option ? of 0",
  );
});

test("the rail marks what went wrong, a kickback and a gate", () => {
  expect(eventFlag(ev("permission.decided", { decision: "denied" }))).toBe(
    "bad",
  );
  expect(
    eventFlag(ev("permission.decided", { decision: "allowed" })),
  ).toBeNull();
  expect(eventFlag(ev("check.ran", { passed: false }))).toBe("bad");
  expect(eventFlag(ev("bench.check.ran", { passed: true }))).toBeNull();
  expect(eventFlag(ev("output.rejected", {}))).toBe("bad");
  expect(eventFlag(ev("proof.evidence.collected", { status: "failed" }))).toBe(
    "bad",
  );
  expect(eventFlag(ev("edge.chosen", { kickback: true }))).toBe("kickback");
  expect(eventFlag(ev("gate.opened", {}))).toBe("gate");
  expect(eventFlag(ev("task.created", {}))).toBeNull();
});
