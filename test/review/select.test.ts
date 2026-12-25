/**
 * Reviewer selection on three machine configurations (Anthropic only, OpenAI only, mixed): the
 * fallback order family -> model -> new session, ties, the `family` override, escalation with
 * and without an escalation model.
 */
import { describe, expect, it } from "vitest";
import { deriveFamily, type RoleMapping } from "../../src/review/roles.js";
import {
  chooseReviewer,
  independence,
  reviewerCandidates,
} from "../../src/review/select.js";
import { ANTHROPIC_ONLY, MIXED, OPENAI_ONLY, type Roles } from "./machines.js";

const author = (roles: Roles) => {
  const m = roles["worker"];
  if (!m) throw new Error("the machine maps no worker role");
  return {
    adapter: m.adapter,
    model: m.model,
    family: m.family ?? deriveFamily(m.adapter, m.model),
  };
};

/** The models to choose from where Antigravity may not review. */
const modelsWithoutAntigravity = (
  mapping: RoleMapping,
  tier: "medium" | "high",
) =>
  reviewerCandidates(
    mapping,
    { type: "x", model: "x" },
    tier,
    (adapter) => adapter !== "antigravity",
  ).map(({ model }) => model);

describe("the most independent reviewer available", () => {
  it("anthropic-only: a different model of the same family", () => {
    const choice = chooseReviewer(
      reviewerCandidates(
        ANTHROPIC_ONLY["reviewer"],
        { type: "x", model: "x" },
        "medium",
      ),
      author(ANTHROPIC_ONLY),
    );
    expect(choice).toMatchObject({
      candidate: { adapter: "claude-code", model: "sonnet", escalated: false },
      independence: "different-model",
    });
  });

  it("openai-only: a different model of the same family", () => {
    const choice = chooseReviewer(
      reviewerCandidates(
        OPENAI_ONLY["reviewer"],
        { type: "x", model: "x" },
        "medium",
      ),
      author(OPENAI_ONLY),
    );
    expect(choice).toMatchObject({
      candidate: { adapter: "codex", model: "gpt-5.6-luna" },
      independence: "different-model",
    });
  });

  it("mixed: a different family wins over the first listed", () => {
    const choice = chooseReviewer(
      reviewerCandidates(
        MIXED["reviewer"],
        { type: "x", model: "x" },
        "medium",
      ),
      author(MIXED),
    );
    expect(choice).toMatchObject({
      candidate: { adapter: "codex", model: "gpt-6.1-sol", family: "openai" },
      independence: "different-family",
    });
  });

  it("falls back from family to model to the same model in a new session", () => {
    const a = { adapter: "claude-code", model: "opus", family: "anthropic" };
    expect(
      independence({ adapter: "codex", model: "opus", family: "openai" }, a),
    ).toBe("different-family");
    expect(
      independence(
        { adapter: "claude-code", model: "sonnet", family: "anthropic" },
        a,
      ),
    ).toBe("different-model");
    expect(
      independence(
        { adapter: "claude-code", model: "opus", family: "anthropic" },
        a,
      ),
    ).toBe("same-model-new-session");
    // The same model through opencode's provider/model id is the same model.
    expect(
      independence(
        { adapter: "opencode", model: "anthropic/opus", family: "anthropic" },
        a,
      ),
    ).toBe("same-model-new-session");
    // Only the author's own model on this machine: the same model, new session.
    const same = chooseReviewer(
      reviewerCandidates(
        { adapter: "claude-code", model: "opus" },
        { type: "x", model: "x" },
        "medium",
      ),
      a,
    );
    expect(same.independence).toBe("same-model-new-session");
  });

  it("breaks ties by the order listed", () => {
    const mapping = {
      adapter: "codex",
      model: "gpt-a",
      candidates: [
        { adapter: "codex", model: "gpt-b" },
        { adapter: "opencode", model: "google/g" },
      ],
    };
    const choice = chooseReviewer(
      reviewerCandidates(mapping, { type: "x", model: "x" }, "medium"),
      author(MIXED),
    );
    expect(choice).toMatchObject({
      candidate: { model: "gpt-a" },
      independence: "different-family",
    });
  });

  it("a family override changes the outcome", () => {
    // An opencode model routed to Anthropic but declared as another family on this machine.
    const mapping = {
      adapter: "claude-code",
      model: "sonnet",
      candidates: [
        {
          adapter: "opencode",
          model: "proxy/sonnet-mirror",
          family: "anthropic",
        },
      ],
    };
    const plain = chooseReviewer(
      reviewerCandidates(mapping, { type: "x", model: "x" }, "medium"),
      author(MIXED),
    );
    expect(plain).toMatchObject({
      candidate: { model: "sonnet" },
      independence: "different-model",
    });
    const declared = {
      ...mapping,
      candidates: [
        {
          adapter: "opencode",
          model: "proxy/sonnet-mirror",
          family: "example-provider",
        },
      ],
    };
    expect(
      chooseReviewer(
        reviewerCandidates(declared, { type: "x", model: "x" }, "medium"),
        author(MIXED),
      ),
    ).toMatchObject({
      candidate: { model: "proxy/sonnet-mirror" },
      independence: "different-family",
    });
  });
});

describe("the most independent reviewer available", () => {
  it("high risk uses the escalation model, and says so when there is none", () => {
    const high = chooseReviewer(
      reviewerCandidates(
        ANTHROPIC_ONLY["reviewer"],
        { type: "x", model: "x" },
        "high",
      ),
      author(ANTHROPIC_ONLY),
    );
    expect(high).toMatchObject({
      candidate: {
        adapter: "claude-code",
        model: "claude-fable-5",
        escalated: true,
        escalationMissing: false,
      },
      independence: "different-model",
    });
    const none = chooseReviewer(
      reviewerCandidates(
        { adapter: "claude-code", model: "sonnet" },
        { type: "x", model: "x" },
        "high",
      ),
      author(ANTHROPIC_ONLY),
    );
    expect(none).toMatchObject({
      candidate: { model: "sonnet", escalated: false, escalationMissing: true },
    });
    // Mixed: at high risk an escalation model reviews. The codex candidate has none, so the role's own does.
    const mixed = chooseReviewer(
      reviewerCandidates(MIXED["reviewer"], { type: "x", model: "x" }, "high"),
      author(MIXED),
    );
    expect(mixed).toMatchObject({
      candidate: {
        adapter: "claude-code",
        model: "claude-fable-5",
        escalated: true,
        escalationMissing: false,
      },
      independence: "different-model",
    });
    // With an escalation model on the candidate too, the most independent escalation model wins.
    const both: RoleMapping = {
      ...MIXED.reviewer,
      candidates: [
        {
          adapter: "codex",
          model: "gpt-5.6-luna",
          escalation: { model: "gpt-6.1-sol" },
        },
      ],
    };
    expect(
      chooseReviewer(
        reviewerCandidates(both, { type: "x", model: "x" }, "high"),
        author(MIXED),
      ),
    ).toMatchObject({
      candidate: { adapter: "codex", model: "gpt-6.1-sol", escalated: true },
      independence: "different-family",
    });
    // At medium the same mapping gives the candidate's standard model.
    expect(
      chooseReviewer(
        reviewerCandidates(both, { type: "x", model: "x" }, "medium"),
        author(MIXED),
      ),
    ).toMatchObject({
      candidate: {
        adapter: "codex",
        model: "gpt-5.6-luna",
        escalated: false,
        escalationMissing: false,
      },
      independence: "different-family",
    });
    // Independence describes the model that runs after the swap: escalating to the author's own model.
    const toAuthor = chooseReviewer(
      reviewerCandidates(
        {
          adapter: "claude-code",
          model: "sonnet",
          escalation: { model: "opus" },
        },
        { type: "x", model: "x" },
        "high",
      ),
      author(ANTHROPIC_ONLY),
    );
    expect(toAuthor).toMatchObject({
      candidate: { model: "opus", escalated: true },
      independence: "same-model-new-session",
    });
  });

  it("leaves out an agent that may not review, as an entry's own and as its escalation", () => {
    const mapping: RoleMapping = {
      adapter: "antigravity",
      model: "gemini-4-neon",
      escalation: { adapter: "codex", model: "gpt-6.1-sol" },
      candidates: [
        {
          adapter: "claude-code",
          model: "sonnet",
          escalation: { adapter: "antigravity", model: "gemini-4-carbon" },
        },
      ],
    };
    const models = modelsWithoutAntigravity;
    expect(models(mapping, "medium")).toEqual(["sonnet"]);
    expect(models(mapping, "high")).toEqual(["gpt-6.1-sol"]);
    // No escalation is left: the entries that may review do, on their standard models.
    const { escalation: _, ...standard } = mapping;
    expect(models(standard, "high")).toEqual(["sonnet"]);
    expect(models({ ...standard, candidates: [] }, "medium")).toEqual([]);
  });

  it("without a mapping, the review worker reviews with its own harness", () => {
    const list = reviewerCandidates(
      undefined,
      { type: "claude-code", model: "haiku", reasoningLevel: "low" },
      "high",
    );
    expect(list).toEqual([
      {
        adapter: "claude-code",
        model: "haiku",
        reasoningLevel: "low",
        family: "anthropic",
        escalated: false,
        escalationMissing: true,
      },
    ]);
  });
});
