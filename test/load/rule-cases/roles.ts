/** Rule cases: the role a worker declares, `x-role`, and its old spellings (docs/review.md). */
import { allRoles, F, IMPL, REVIEWER, type Case } from "./support.js";

export const ROLE_CASES: Case[] = [
  {
    name: "review: roles on some workers but not on all",
    base: "full",
    mutate: (f) =>
      f
        .set(IMPL, ["x-role"], "implementer")
        .set(REVIEWER, ["x-role"], "reviewer"),
    expect: [["roles/partial", F]],
    warningsOnly: true,
  },
  {
    name: "review: the older name of the implementer",
    base: "full",
    mutate: (f) => allRoles(f).set(IMPL, ["x-role"], "worker"),
    expect: [["x-ofs/old-role", IMPL]],
    warningsOnly: true,
  },
  {
    name: "review: a role in x-ofs.role, beside the same x-role",
    base: "full",
    mutate: (f) => allRoles(f).set(REVIEWER, ["x-ofs"], { role: "reviewer" }),
    expect: [["x-ofs/old-role", REVIEWER]],
    warningsOnly: true,
  },
  {
    name: "review: x-role is not a role name",
    base: "full",
    mutate: (f) => allRoles(f).set(REVIEWER, ["x-role"], "code reviewer"),
    expect: [["x-ofs/invalid-role", REVIEWER]],
  },
  {
    name: "review: x-role and x-ofs.role disagree",
    base: "full",
    mutate: (f) => allRoles(f).set(REVIEWER, ["x-ofs"], { role: "worker" }),
    expect: [["x-ofs/invalid-role", REVIEWER]],
  },
];
