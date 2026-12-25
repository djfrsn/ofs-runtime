/**
 * `roles/no-escalation`: `ofs doctor` and `ofs validate` say that a factory has a rule for high
 * risk and this machine no stronger reviewer for it, and are silent for any other.
 */
import { rmSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { cli, useTemp } from "../runtime/helpers.js";
import { registered, writeReviewFactory } from "./helpers.js";
import { ANTHROPIC_ONLY, MIXED, type Roles } from "./machines.js";

const temp = useTemp();

const HIGH = {
  default: "low",
  rules: [{ tier: "high", paths: ["src/pay/**"] }],
};
const SONNET = { adapter: "claude-code", model: "sonnet" };
const PLAIN: Roles = { ...ANTHROPIC_ONLY, reviewer: SONNET };

/** The lines of the warning that the doctor prints, and those of `ofs validate`. */
async function warned(roles: Roles, spec: Parameters<typeof registered>[2]) {
  const { home, factory } = await registered(temp, roles, spec);
  const doctor = await cli(["doctor", "--no-sessions", "--offline"], { home });
  const validate = await cli(["validate", factory], { home });
  // A warning: the factory is valid and runs.
  expect(validate.code, validate.out).toBe(0);
  return [doctor, validate].map(({ out }) =>
    out.split("\n").filter((line) => line.includes("roles/no-escalation")),
  );
}

describe("a rule for high risk and a reviewer without an escalation", () => {
  it("is warned of by doctor and validate, with the role and what to add", async () => {
    for (const lines of await warned(PLAIN, { risk: HIGH })) {
      expect(lines).toHaveLength(1);
      expect(lines[0]).toContain("warning roles/no-escalation");
      expect(lines[0]).toContain("role `reviewer` has no `escalation`");
      expect(lines[0]).toContain(
        "Add `escalation: { model: <a stronger model> }` under `roles.reviewer`",
      );
    }
  });

  it("gives the whole mapping to add where the config maps no reviewer", async () => {
    const { reviewer: _, ...roles } = ANTHROPIC_ONLY;
    for (const lines of await warned(roles, { risk: HIGH })) {
      expect(lines).toHaveLength(1);
      expect(lines[0]).toMatch(
        /Add `roles\.reviewer: \{ adapter: claude-code, model: \S+, escalation: \{ model: <a stronger model> \} \}`/,
      );
    }
  });

  it("names the role the reviewing worker declares", async () => {
    const roles = { ...ANTHROPIC_ONLY, checker: SONNET };
    const spec = { risk: HIGH, reviewerRole: "checker" };
    for (const lines of await warned(roles, spec))
      expect(lines.join("\n")).toContain("role `checker`");
  });
});

describe("no warning", () => {
  it.each<[string, Roles, Parameters<typeof registered>[2]]>([
    ["without a rule for high risk", PLAIN, {}],
    [
      "with rules for other levels only",
      PLAIN,
      { risk: { rules: [{ tier: "medium", minDiffLines: 20 }] } },
    ],
    ["with an escalation", MIXED, { risk: HIGH }],
    [
      "with an escalation of a candidate",
      {
        ...PLAIN,
        reviewer: {
          ...SONNET,
          candidates: [{ ...SONNET, escalation: { model: "opus" } }],
        },
      },
      { risk: HIGH },
    ],
    [
      "in a factory that reviews nothing",
      PLAIN,
      { risk: HIGH, reviewXofs: {} },
    ],
  ])("%s", async (_name, roles, spec) => {
    expect(await warned(roles, spec)).toEqual([[], []]);
  });

  it("from validate on a machine without a config, which checks the files alone", async () => {
    const home = temp("home");
    rmSync(join(home, "config.yaml"), { force: true });
    const factory = writeReviewFactory(temp("factory"), { risk: HIGH });
    const { out } = await cli(["validate", factory], { home });
    expect(out).not.toContain("roles/no-escalation");
  });
});
