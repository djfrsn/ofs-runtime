/**
 * The review policy's view of models: the author's family comes from the machine's role mapping
 * only when the mapping is the model the author ran on; the reviewer runs on the assigned model
 * and keeps the review worker's own auth source.
 */
import { describe, expect, it } from "vitest";
import type { ReviewAssignment } from "../../src/review/assign.js";
import { ReviewPolicy } from "../../src/review/policy.js";
import { makeFactory } from "../exec/helpers.js";
import { present } from "../runtime/helpers.js";

const factory = makeFactory({
  name: "policy-models",
  root: "/tmp/policy-models",
  workers: { foreman: { role: "foreman" }, author: {}, reviewer: {} },
  blueprint: {
    worker: "foreman",
    start: "build",
    stages: { build: { worker: "author", to: "end" } },
  },
});
const author = {
  ...present(factory.workers["author"], "author"),
  ext: { "x-role": "worker" },
};
const reviewer = {
  ...present(factory.workers["reviewer"], "reviewer"),
  harness: {
    type: "fake",
    model: "fake-model-1",
    auth: { source: "environment" },
  },
};

describe("the author's model family", () => {
  it("an unknown author is unknown in every field", () => {
    expect(new ReviewPolicy().authorModel(undefined)).toEqual({
      adapter: "unknown",
      model: "unknown",
      family: "unknown",
    });
  });

  it("a mapping's family applies when the author ran on the mapped model", () => {
    const policy = new ReviewPolicy({
      roles: {
        worker: { adapter: "fake", model: "fake-model-1", family: "house" },
      },
    });
    expect(policy.authorModel(author)).toEqual({
      adapter: "fake",
      model: "fake-model-1",
      family: "house",
    });
  });

  it("a mapping's family does not apply to an author that ran on another model", () => {
    const policy = new ReviewPolicy({
      roles: {
        worker: { adapter: "fake", model: "other-model", family: "house" },
      },
    });
    expect(policy.authorModel(author).family).toBe("fake");
  });
});

describe("the reviewer's harness", () => {
  const assigned: ReviewAssignment = {
    visit: 1,
    role: "reviewer",
    adapter: "codex",
    model: "gpt-x",
    author: "author",
    authorAdapter: "fake",
    authorModel: "fake-model-1",
    independence: "different-family",
    escalated: true,
    escalationMissing: false,
  };

  it("runs on the assigned adapter, model and reasoning level, with the worker's own auth and prompt", () => {
    const out = new ReviewPolicy().reviewer(reviewer, {
      ...assigned,
      reasoningLevel: "high",
    });
    expect(out.harness).toEqual({
      type: "codex",
      model: "gpt-x",
      reasoningLevel: "high",
      auth: { source: "environment" },
    });
    expect(out.prompt).toBe(reviewer.prompt);
  });

  it("has no reasoning level or auth when neither is set", () => {
    const plain = present(factory.workers["reviewer"], "reviewer");
    expect(new ReviewPolicy().reviewer(plain, assigned).harness).toEqual({
      type: "codex",
      model: "gpt-x",
    });
  });
});
