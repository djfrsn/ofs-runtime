/** The scripted agent of the fixture: what each task's turns answer, and the clock they run on. */
import { FakeAgent, reply, type FakeReply } from "../../exec/fake-agent.js";
import type { JsonObject, TurnRequest } from "../../model/types.js";
import { agentMarker } from "../../runtime/human.js";
import type { DriverFactory } from "../../runtime/runtime.js";
import {
  DAY,
  DESIGN_DOCUMENT,
  FIXTURE_NOW,
  MARKUP_SCRIPT,
  MOCK_DOCUMENT,
  MOCK_DOCUMENT_NAME,
} from "./manifest.js";

export type Behaviour = (turn: TurnRequest) => FakeReply | undefined;

export const COST = (usd: number, input: number, output: number) => ({
  costUsd: usd,
  inputTokens: input,
  outputTokens: output,
});

const PLAN_PROOF: JsonObject = {
  criteria: [
    {
      id: "c1",
      text: "The limits page names the limit of 600 requests per minute",
      proof: {
        type: "test",
        // Not `sh`: on Windows that is Git Bash, which at times writes a warning of its own.
        run: "node tests/limits.test.cjs",
        files: ["tests/limits.test.cjs"],
      },
    },
    {
      id: "c2",
      text: "The page reads well for a first-time reader",
      proof: {
        type: "human",
        instructions: "Read docs/limits.md once, start to end.",
      },
    },
  ],
};

const DOCS_CHANGE = {
  "docs/limits.md":
    "# Rate limits\n\nEach API key may make 600 requests per minute.\n",
  "tests/limits.test.cjs":
    'process.exit(require("node:fs").readFileSync("docs/limits.md", "utf8").includes("600 requests per minute") ? 0 : 1);\n',
};

export class Script {
  /** taskId -> behaviour; unknown tasks get the defaults. */
  readonly byTask = new Map<string, Behaviour>();
  /** Tasks whose ship gate a person rejects on the first visit (the kickback). */
  readonly kickback = new Set<string>();
  private readonly sentBack = new Set<string>();
  /**
   * Which benchmark task a trial's task is, by task id. A re-ask carries only the stage's
   * complaint, not the request, so the exercise is read from the first turn and remembered: the
   * reply then depends on the trial, not on the order its turns came in.
   */
  private readonly benchTask = new Map<string, string>();

  driver: DriverFactory = (ctx) =>
    new FakeAgent((turn) => this.answer(turn), { sessions: ctx.sessions });

  answer(turn: TurnRequest): FakeReply {
    const special = this.byTask.get(turn.taskId)?.(turn);
    if (special) return special;
    const stage = turn.meta.stage;
    if (turn.kind === "judge") return judgeReply(turn);
    if (turn.kind === "edge") return this.edgeReply(turn, stage);
    switch (stage) {
      case "plan":
        return planReply(turn);
      case "implement":
        return implementReply(turn);
      case "review":
        return {
          result: {
            status: "done",
            outputs: {
              verdict: "approved",
              criteria: answeredCriteria(turn.prompt),
              findings: [],
            },
          },
          text: "The change matches the criteria.",
          usage: COST(0.0219, 3100, 120),
        };
      case "report":
        // A turn with no usage: its cost is "not reported", never zero.
        return reply.done(
          { report: "Shipped." },
          { text: "Shipped the change." },
        );
      case "benchmark":
        return this.benchmarkReply(turn);
      case "import":
        return { ...reply.done({ count: 1 }), usage: COST(0.001, 100, 10) };
      default:
        return reply.done({});
    }
  }

  private edgeReply(turn: TurnRequest, stage: string | undefined): FakeReply {
    if (stage === "implement") {
      // The kickback task's first ship answer is a rejection: back to plan once, then on.
      const back =
        this.kickback.has(turn.taskId) && !this.sentBack.has(turn.taskId);
      if (back) this.sentBack.add(turn.taskId);
      return back
        ? reply.edge(
            1,
            "The person rejected the change, so it goes back to planning.",
          )
        : reply.edge(2, "The person approved the change.");
    }
    if (stage === "review")
      return reply.edge(2, "The review approved the change.");
    return reply.edge(1);
  }

  private benchmarkReply(turn: TurnRequest): FakeReply {
    // The benchmark suite's three configurations over its two tasks: `careful` does both and
    // its adapter reports a cost; `thrifty` is cheaper and misses the second task's check;
    // `fast` is a model the account cannot use, so its second trial measured nothing at all
    // and is an error that did not run (docs/measure.md).
    const seen = this.benchTask.get(turn.taskId);
    const slug =
      seen ?? (turn.prompt.includes("greeting.md") ? "greeting" : "hello");
    if (seen === undefined) this.benchTask.set(turn.taskId, slug);
    const greeting = slug === "greeting";
    const files: Record<string, string> = greeting
      ? {
          "greeting.md": "# Hello there\n\nNew here? Start with the tour.\n",
        }
      : { "hello.md": "# Hello\n" };
    const wrote = `Wrote ${greeting ? "greeting.md" : "hello.md"}.`;
    switch (turn.worker.harness.model) {
      case "fixture-fast":
        // The provider's error passed through as the whole reply: no result block, no tool
        // call, nothing changed, so there is nothing this trial measured. Its message holds
        // markup, so the views have a run file value that must be shown as text.
        if (greeting) {
          return reply.raw(
            JSON.stringify({
              error: {
                code: "model_not_found",
                message: `the model fixture-fast is not available to this account ${MARKUP_SCRIPT}`,
              },
            }),
          );
        }
        // It did the work, but the adapter reported no usage: the cost is "not reported".
        return reply.done({ summary: wrote }, { files, text: wrote });
      case "fixture-thrifty":
        if (greeting)
          return {
            ...reply.done(
              { summary: "Left the greeting alone." },
              {
                text: "I could not tell where the greeting belongs, so I changed nothing.",
              },
            ),
            usage: COST(0.0061, 700, 40),
          };
        return {
          ...reply.done({ summary: wrote }, { files, text: wrote }),
          usage: COST(0.0074, 800, 55),
        };
      default:
        return {
          ...reply.done({ summary: wrote }, { files, text: wrote }),
          usage: COST(greeting ? 0.0214 : 0.0177, 2100, 240),
        };
    }
  }
}

/**
 * Every criterion the review prompt lists, answered as met: the ids of the task's proof plan or
 * of the criteria given with its request, else the request itself (`request`).
 */
function answeredCriteria(
  prompt: string,
): Array<{ id: string; met: boolean; evidence: string }> {
  const section = prompt.slice(
    prompt.indexOf("## Acceptance criteria"),
    prompt.indexOf("## The change"),
  );
  const ids = [...section.matchAll(/^- `([^`]+)` /gm)].flatMap((m) =>
    m[1] === undefined ? [] : [m[1]],
  );
  return (ids.length > 0 ? ids : ["request"]).map((id) => ({
    id,
    met: true,
    evidence: "The change matches it.",
  }));
}

/** A scorer's verdict: the benchmark's correctness judge reads the code checks, the others agree. */
function judgeReply(turn: TurnRequest): FakeReply {
  // The built-in correctness judge of a benchmark trial has two labels of its own, and it
  // reads the code checks: a trial whose check failed is a `fail`.
  if (turn.worker.id === "scorer:correctness") {
    const failed = turn.prompt.includes("failed, exit");
    return {
      result: {
        label: failed ? "fail" : "pass",
        reason: failed
          ? "A code check of the task failed, so a success criterion is not met."
          : "The code checks passed and the change meets every success criterion.",
      },
      usage: COST(0.0042, 900, 60),
    };
  }
  const clarity = turn.worker.id.includes("clarity");
  return {
    result: {
      label: clarity ? "clear" : "solid",
      reason: clarity
        ? "The page is short and direct."
        : "The change is correct and the check proves it.",
    },
    usage: COST(0.0042, 900, 60),
  };
}

function planReply(turn: TurnRequest): FakeReply {
  if (turn.worker.id === "planner" && turn.prompt.includes("proven"))
    return {
      ...reply.done({ "x-proof": PLAN_PROOF }),
      usage: COST(0.0311, 2400, 380),
    };
  // The storefront planner also writes the two documents its stage declares in `x-ofs.documents`.
  return {
    ...reply.done(
      { plan: "Change the template, then check the page." },
      {
        text: "Plan: change the template, then check the page.",
        files: {
          "design.html": DESIGN_DOCUMENT,
          [MOCK_DOCUMENT_NAME]: MOCK_DOCUMENT,
        },
      },
    ),
    usage: COST(0.0124, 1800, 140),
  };
}

function implementReply(turn: TurnRequest): FakeReply {
  if (turn.worker.harness.model === "fixture-author") {
    return {
      ...reply.done(
        { summary: "Documented the rate limit." },
        {
          files: DOCS_CHANGE,
          text: "Wrote docs/limits.md and a test for it.",
        },
      ),
      usage: COST(0.0587, 5200, 610),
    };
  }
  return {
    ...reply.done(
      { summary: "Changed the template and wrote change.txt." },
      {
        files: { "change.txt": "ready\n" },
        text: "Done. I changed the template and ran the page locally.",
      },
    ),
    toolCalls: [
      {
        kind: "read",
        title: "Read src/templates/product.html",
        permission: "allowed",
      },
      {
        kind: "execute",
        title: "npm test",
        command: "npm test",
        permission: "allowed",
      },
    ],
    usage: COST(0.0843, 7300, 920),
  };
}

/** `process.env` without the markers of an agent session or a coding agent (`human.ts` refuses inside one), plus `extra`. */
export function operatorEnv(extra: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (
    let marker = agentMarker(env);
    marker !== undefined;
    marker = agentMarker(env)
  )
    delete env[marker];
  delete env["OFS_AGENT_SESSION"];
  return { ...env, ...extra };
}

/** A clock that ticks one second per call; `at` moves it (to spread tasks over days). */
export class Clock {
  private t = FIXTURE_NOW - 6 * DAY;
  now = (): number => (this.t += 1000);
  at(dayOffset: number, hour: number, minute = 0): void {
    this.t = Date.UTC(2026, 2, 8 + dayOffset, hour, minute);
  }
}

/** How nearly every human action of the fixture is recorded: a script operator, never a person. */
export const NON_INTERACTIVE = { interactive: false } as const;
/** One answer is recorded as typed by a person at a terminal, so the numbers can count the two apart. */
export const INTERACTIVE = { interactive: true } as const;
