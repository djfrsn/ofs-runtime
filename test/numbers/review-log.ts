/**
 * Logs of reviewed tasks, written step by step in the order and the shape the executor gives them,
 * with a clock that moves by the minutes a step says. The tests of the numbers fold them as they
 * are, and those of `ofs reviews` write them into a store.
 */
import type { JsonObject } from "../../src/model/types.js";

export interface LogStep {
  type: string;
  /** In ms. */
  at: number;
  stage?: string;
  adapter?: string;
  model?: string;
  payload: JsonObject;
}

export const OPUS = "claude-opus-5-5";
export const LUNA = "gpt-5.6-luna";
/** Where the clock of a log begins, unless it says otherwise. */
export const START = Date.parse("2026-03-02T09:00:00.000Z");
const MINUTE = 60_000;

interface ReviewSpec {
  /** Minutes from the start of the stage to its end. */
  minutes: number;
  findings?: JsonObject[];
  model?: string;
  adapter?: string;
  tier?: string;
  /** What gave it that tier, as `risk.computed` says it. */
  reasons?: string[];
  /** Whether a review at high risk had an escalation to run on. */
  escalated?: boolean;
  usage?: JsonObject;
  stage?: string;
}

/** A log that is written by saying what happened. */
export class ReviewLog {
  readonly steps: LogStep[] = [];
  private at: number;
  private readonly visits = new Map<string, number>();

  constructor(start = START) {
    this.at = start;
    this.add("task.created", undefined, { request: "Add a gift message" });
  }

  add(type: string, stage: string | undefined, payload: JsonObject = {}): this {
    this.steps.push({
      type,
      at: this.at,
      payload,
      ...(stage !== undefined && { stage }),
    });
    return this;
  }

  wait(minutes: number): this {
    this.at += minutes * MINUTE;
    return this;
  }

  enter(stage: string): this {
    const visit = (this.visits.get(stage) ?? 0) + 1;
    this.visits.set(stage, visit);
    this.add("visit.counted", stage, { visit, maxVisits: 9 });
    return this.add("stage.started", stage, { visit });
  }

  leave(stage: string): this {
    return this.add("stage.ended", stage, {
      visit: this.visits.get(stage) ?? 1,
    });
  }

  /** A stage that is no review, entered, worked in and left. */
  work(stage: string, minutes = 10): this {
    return this.enter(stage).wait(minutes).leave(stage);
  }

  /** Enters the review stage, up to where its agent works. */
  startReview(spec: Partial<ReviewSpec> = {}): this {
    const { stage = "review", tier = "medium" } = spec;
    const { adapter = "claude-code", model = OPUS, reasons = [] } = spec;
    const { escalated = false } = spec;
    return this.enter(stage)
      .add("risk.computed", stage, { visit: 1, tier, reasons })
      .add("review.assigned", stage, {
        visit: 1,
        adapter,
        model,
        escalated,
        escalationMissing: tier === "high" && !escalated,
      });
  }

  review(verdict: "approved" | "changes_requested", spec: ReviewSpec): this {
    const { stage = "review" } = spec;
    this.startReview(spec).wait(spec.minutes).turn(spec);
    const outputs = { verdict, criteria: [], findings: spec.findings ?? [] };
    return this.add("output.accepted", stage, {
      visit: 1,
      attempt: 1,
      outputs,
    }).leave(stage);
  }

  /** A turn of the reviewer that ends now. */
  turn(spec: Partial<ReviewSpec>): this {
    const { stage = "review", adapter = "claude-code", model = OPUS } = spec;
    this.steps.push({
      type: "turn.completed",
      at: this.at,
      stage,
      adapter,
      model,
      payload: {
        kind: "stage",
        sessionKey: `review-${this.steps.length}`,
        ...(spec.usage !== undefined && { usage: spec.usage }),
      },
    });
    return this;
  }

  /** A person answers the gate `ship` of a stage and, with `back`, sends the work back. */
  answer(stage: string, back: boolean): this {
    const gate = { gateId: `g-${this.at}`, gate: "ship" };
    return this.add("gate.opened", stage, {
      ...gate,
      mode: "completion",
      prompt: "Ship it?",
      expectedOutputs: "An answer",
      presented: "",
    })
      .add("gate.answered", stage, { ...gate, by: "human", channel: "cli" })
      .add("edge.chosen", stage, {
        from: stage,
        kickback: back,
        afterGates: [`${stage}/ship`],
      });
  }

  end(status = "completed"): this {
    return this.add("step.committed", undefined, {
      step: "end",
      status,
      position: { stack: [], phase: { kind: "done" } },
    });
  }
}

export const finding = (
  line: number,
  severity: string,
  blocks?: string,
  category?: string,
): JsonObject => ({
  file: "src/cart.ts",
  line,
  severity,
  description: "The total is wrong.",
  ...(blocks !== undefined && { blocks }),
  ...(category !== undefined && { category }),
});

/**
 * Two tasks. `gift`: reviewed by Opus at medium risk (changes, 12 minutes, $0.40), again 30 minutes
 * after (approved, 4 minutes, $0.10), then sent back by a person at the gate, and approved by Luna at
 * high risk (6 minutes, estimated $0.20). It took 100 minutes. `totals`: approved by Opus at once
 * (8 minutes, $0.20), a day later. It took 20.
 */
export const GIFT = new ReviewLog()
  .work("implement", 18)
  .review("changes_requested", {
    minutes: 12,
    usage: { costUsd: 0.4 },
    findings: [
      finding(3, "high", "criterion"),
      finding(9, "low", "none"),
      finding(12, "medium", "regression", "wrong-result"),
    ],
  })
  .work("implement", 30)
  .review("approved", {
    minutes: 4,
    usage: { costUsd: 0.1 },
    findings: [finding(9, "low", "none")],
  })
  .answer("review", true)
  .work("implement", 25)
  .review("approved", {
    minutes: 6,
    tier: "high",
    reasons: [
      "rule 1 (medium) matched: 40 changed lines >= 20",
      "rule 2 (high) matched: src/pay/card.ts matches src/pay/**; 40 changed lines >= 30",
    ],
    adapter: "codex",
    model: LUNA,
    usage: { estimatedCostUsd: 0.2 },
  })
  .answer("review", false)
  .work("deliver", 5)
  .end();

export const TOTALS = new ReviewLog(START + 24 * 60 * MINUTE)
  .work("implement", 7)
  .review("approved", { minutes: 8, usage: { costUsd: 0.2 } })
  .answer("review", false)
  .work("deliver", 5)
  .end();
