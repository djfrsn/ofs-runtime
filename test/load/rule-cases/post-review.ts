/**
 * Rule cases of `x-ofs.postReview`, the step that posts a review on the task's pull request
 * (docs/review.md, docs/validation.md): it belongs on a review stage, and the factory has to be
 * able to have delivered a pull request before that review. The last case is of `x-ofs.review`: the
 * key it no longer reads.
 *
 * In the `full` fixture the stage named `deliver` is a nested scope holding `code` and `check`;
 * a delivery on `check` is therefore passed on the way out of that scope and before `wrapup`.
 */
import type { Fixture } from "../../helpers/fixture.js";
import { CHECK, F, STAGES, allRoles, type Case } from "./support.js";

/** A delivery needs one repository a task works in; the `full` fixture drives two. */
function oneRepository(f: Fixture): Fixture {
  return f.set(F, ["repositories", 2, "deferred"], true);
}

/** `check` delivers, so every stage after the `deliver` scope has a pull request. */
function deliversFirst(f: Fixture): Fixture {
  return oneRepository(allRoles(f)).set(
    F,
    [...CHECK, "x-ofs", "deliver"],
    true,
  );
}

/** `x-ofs` of the `wrapup` stage, the one stage after the scope that delivers. */
const WRAPUP = [...STAGES, "wrapup", "x-ofs"];

export const POST_REVIEW_CASES: Case[] = [
  {
    name: "postReview: a review stage that posts, after a delivering stage, is valid",
    base: "full",
    mutate: (f) =>
      deliversFirst(f).set(F, WRAPUP, {
        review: true,
        postReview: { as: "review-bot" },
      }),
    expect: [],
  },
  {
    name: "postReview: true is the same as a mapping with nothing in it",
    base: "full",
    mutate: (f) =>
      deliversFirst(f).set(F, WRAPUP, { review: true, postReview: true }),
    expect: [],
  },
  {
    name: "postReview: an unknown key",
    base: "full",
    mutate: (f) =>
      deliversFirst(f).set(F, WRAPUP, {
        review: true,
        postReview: { as: "review-bot", mode: "last" },
      }),
    expect: [["schema/unknown-property", F]],
  },
  {
    name: "postReview: on a stage that is not a review stage",
    base: "full",
    mutate: (f) =>
      deliversFirst(f).set(F, WRAPUP, { postReview: { as: "review-bot" } }),
    expect: [["x-ofs/post-review-without-review", F]],
  },
  {
    name: "postReview: in a factory where no delivering stage can have run before the review",
    base: "full",
    mutate: (f) =>
      allRoles(f).set(F, WRAPUP, { review: true, postReview: true }),
    expect: [["x-ofs/post-review-without-delivery", F]],
  },
  {
    name: "deliver: ready is a known key of x-ofs.deliver",
    base: "full",
    mutate: (f) =>
      oneRepository(f).set(F, WRAPUP, { deliver: { ready: true } }),
    expect: [],
  },
  {
    name: "review: the removed maxDiffBytes is accepted and reported",
    base: "full",
    mutate: (f) =>
      allRoles(f).set(F, [...CHECK, "x-ofs", "review"], { maxDiffBytes: 10 }),
    expect: [["x-ofs/removed-setting", F]],
  },
];
