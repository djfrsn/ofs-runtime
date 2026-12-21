import { writeFileSync } from "node:fs";
import { it, expect } from "vitest";
import { configPath } from "../../src/registry/config.js";
import { cli, useTemp } from "../runtime/helpers.js";

const temp = useTemp();

it.each(
  [
    ["list"],
    ["inbox"],
    ["tasks"],
    ["verify", "t-000000"],
    ["log", "t-000000"],
    ["show", "t-000000"],
    ["evidence", "t-000000", "--no-open"],
    ["validate", "missing-factory"],
    ["resolve", "missing-factory"],
    ["doctor", "--offline"],
  ].map((args) => ({ command: args.join(" "), args })),
)(
  "reports bad machine config first (exit 2) for ofs $command",
  async ({ args }) => {
    const home = temp("home");
    writeFileSync(
      configPath({ OFS_HOME: home }),
      "limits: { parallelRuns: 0 }\nidentities: { broken: 123 }\nunknown: true\n",
    );
    const r = await cli(args, { home, cwd: home });
    const prefix =
      args[0] === "validate" || args[0] === "resolve" ? "" : "error: ";
    expect(r.code).toBe(2);
    expect(r.out).toBe("");
    expect(r.err).toBe(
      `${prefix}config.yaml is invalid:\n` +
        "  limits.parallelRuns: Too small: expected number to be >=1\n" +
        "  identities.broken: Invalid input: expected object, received number\n" +
        '  (root): Unrecognized key: "unknown"\n',
    );
  },
);
