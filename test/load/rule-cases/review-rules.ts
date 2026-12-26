/** Rule cases of `x-ofs.review.rules`, the file a review is judged by (docs/review.md). */
import { CHECK, F, allRoles, type Case } from "./support.js";

export const REVIEW_RULES_CASES: Case[] = [
  {
    name: "review: rules outside the factory",
    base: "full",
    mutate: (f) =>
      allRoles(f).set(F, [...CHECK, "x-ofs", "review"], { rules: "../r.md" }),
    expect: [["x-ofs/invalid-review-rules", F]],
  },
  {
    name: "review: rules without a list",
    base: "full",
    mutate: (f) =>
      allRoles(f)
        .write("rules.md", "---\n---\nJudge.\n")
        .set(F, [...CHECK, "x-ofs", "review"], { rules: "rules.md" }),
    expect: [["x-ofs/invalid-review-rules", "rules.md"]],
  },
];
