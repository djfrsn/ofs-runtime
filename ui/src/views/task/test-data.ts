/**
 * Test data for the task page: a task's header and events in the form the server sends them,
 * taken from the fixture home (`npm run ui:fixture`) and cut down. Used by the tests only.
 */
import type {
  EventView,
  TaskDetailView,
  TaskResponse,
  TextRefView,
} from "../../../../src/ui/server/api-types.ts";

const NOW = "2026-03-08T12:00:00.000Z";
export const TASK = "t-be6cyb";

function detail(over: Partial<TaskDetailView> = {}): TaskDetailView {
  return {
    factory: { id: "storefront-1", name: "storefront" },
    id: TASK,
    title: "Add a gift message field to checkout",
    status: "waiting_gate",
    stage: "implement",
    createdAt: "2026-03-08T08:15:01.000Z",
    statusSince: "2026-03-08T08:15:23.000Z",
    cost: {
      usd: 0.0836,
      reported: 2,
      estimatedUsd: null,
      estimated: 0,
      notReported: 1,
      inputTokens: 8200,
      outputTokens: 970,
    },
    rework: 0,
    request: "Add a gift message field to checkout",
    position: { scopes: ["root"], phase: "wait", stage: "implement" },
    workspace: "/home/factories/storefront/workspaces/t-be6cyb",
    repositories: [
      {
        repository: "example-org/storefront",
        branch: "ofs/t-be6cyb",
        path: "/home/workspaces/t-be6cyb/storefront",
        present: true,
        baseCommit: "65e7b5e78d151eaefe428886cfbdf5b0c06ae413",
        headCommit: "678e17a5fc175752ac108422ec374e19eb8c26fc",
      },
    ],
    durationMs: 22_000,
    visits: { plan: 1, implement: 1 },
    stageVisits: [
      {
        stage: "plan",
        visit: 1,
        eventId: "e-plan1",
        startedAt: "2026-03-08T08:15:07.000Z",
        endedAt: "2026-03-08T08:15:11.000Z",
        worker: "planner",
        adapter: "claude-code",
        model: "fixture-model",
        checks: [],
        cost: {
          usd: null,
          reported: 0,
          estimatedUsd: null,
          estimated: 0,
          notReported: 1,
          inputTokens: null,
          outputTokens: null,
        },
        turns: 1,
      },
    ],
    openGates: [
      {
        factory: { id: "storefront-1", name: "storefront" },
        id: "g-jvhbwf",
        taskId: TASK,
        taskTitle: "Add a gift message field to checkout",
        stage: "implement",
        gate: "ship",
        question: "Ship this change to the storefront?",
        presented: "",
        expectedOutputs: "approve or reject",
        answers: ["approve", "reject"],
        mode: "completion",
        openedAt: "2026-03-08T08:15:23.000Z",
        answerCommands: [
          "ofs answer g-jvhbwf approve",
          "ofs answer g-jvhbwf reject",
        ],
      },
    ],
    finallyProblems: [],
    eventCount: 6,
    documents: [
      {
        name: "design.html",
        title: "Gift message field",
        kind: "html",
        size: 412,
        version: 2,
        by: { kind: "stage", stage: "plan", visit: 1 },
        at: "2026-03-08T08:15:11.000Z",
      },
      {
        name: "notes.md",
        title: "Open questions",
        kind: "markdown",
        size: 96,
        version: 1,
        by: { kind: "person" },
        at: "2026-03-08T08:15:01.000Z",
      },
    ],
    runtimeAlive: true,
    ...over,
  };
}

export function response(over: Partial<TaskDetailView> = {}): TaskResponse {
  return { now: NOW, task: detail(over) };
}

let seq = 0;

/** One event, as the server sends it. */
export function ev(
  type: string,
  payload: unknown,
  over: Partial<EventView> = {},
  drop: ReadonlyArray<"stage" | "worker"> = [],
): EventView {
  seq += 1;
  const event: EventView = {
    id: `e-${type.replaceAll(".", "")}${seq}`,
    seq,
    time: "2026-03-08T08:15:07.000Z",
    stage: "plan",
    worker: "planner",
    adapter: "claude-code",
    model: "fixture-model",
    type,
    payload,
    ...over,
  };
  for (const key of drop) delete event[key];
  return event;
}

/** A reply the server reduced to a reference: its preview cut at 160 characters. */
export const REPLY_REF: TextRefView = {
  sha256: "ab".repeat(32),
  size: 2048,
  blob: true,
  preview: "Added the field. <script>alert(1)</script> is shown as text",
  $text: true,
};

export function eventsPage(
  events: readonly EventView[],
  after: number,
  done = true,
  total = events.length,
) {
  return {
    events,
    next: events.at(-1)?.seq ?? after,
    done,
    total,
  };
}
