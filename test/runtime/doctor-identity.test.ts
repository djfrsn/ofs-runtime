/**
 * What `ofs doctor` says about the identities a factory uses (docs/cli.md): the name, the kind of
 * source and `ok` or the reason, never a token; and `--offline`, the run that reaches nothing
 * outside this machine — no `gh` process, no installation token, and not the program of a
 * `command` identity (decision 328).
 */
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  ghCalls,
  IDENTITY_TOKEN,
  setupIdentity,
  type IdentitySetupOptions,
} from "../helpers/identity.js";
import { cli, useTemp } from "./helpers.js";

const temp = useTemp();
const FACTORY = "doctor-identity";

/** `gh auth status` answers that the machine is signed in, which is all doctor asks it. */
const SIGNED_IN = {
  match: ["auth", "status"],
  stdout: "Logged in to github.com\n",
};

function setup(options: Omit<IdentitySetupOptions, "name">) {
  return setupIdentity(temp, { name: FACTORY, ...options });
}

describe("ofs doctor and the identities a factory uses", () => {
  it("checks an App identity, asks the forge once and prints no token", async () => {
    const s = await setup({ as: "team-bot", declare: "app" });
    s.gh.script([SIGNED_IN]);
    // `--offline` reaches nothing outside this machine: the key file is checked, no token is
    // asked for, and no `gh` is started at all — `gh auth status` asks the host.
    const offline = await cli(["doctor", "--offline"], s.opts);
    expect(offline.out).toMatch(
      /identity team-bot: source app: the key file is readable/,
    );
    expect(offline.out).toContain("sign-in: not checked (--offline)");
    expect(offline.out).toMatch(/delivery: not checked \(--offline\)/);
    expect(s.forge.calls).toEqual([]);
    expect(ghCalls(s.gh.calls())).toEqual([]);
    expect(offline.out).not.toContain(IDENTITY_TOKEN);

    const online = await cli(["doctor", "--no-sessions"], s.opts);
    expect(s.forge.calls).toHaveLength(1);
    expect(online.out).toContain("identity team-bot: source app: ok");
    expect(online.out).not.toContain(IDENTITY_TOKEN);
    // Without `--offline` the sign-in of `gh` is checked, as it always was.
    expect(ghCalls(s.gh.calls()).map((c) => c.args)).toEqual([
      ["auth", "status"],
    ]);
  });

  it("reports an env source whose variable this machine does not have", async () => {
    const s = await setup({
      as: "ci",
      declare: { source: "env", name: "OFS_TEST_IDENTITY_TOKEN" },
    });
    s.gh.script([SIGNED_IN]);
    const doctor = await cli(["doctor", "--no-sessions"], s.opts);
    expect(doctor.out).toContain("identity ci: source env:");
    expect(doctor.out).toContain("OFS_TEST_IDENTITY_TOKEN");
    expect(doctor.code).not.toBe(0);
  });

  it("does not run the program of a command identity with --offline", async () => {
    const ran = join(temp("bin"), "it-ran.txt");
    const program = join(temp("bin"), "print-token.cjs");
    writeFileSync(
      program,
      `require("node:fs").writeFileSync(${JSON.stringify(ran)}, "ran\\n");` +
        'process.stdout.write("printed-token\\n");',
    );
    const s = await setup({
      as: "vault",
      declare: { source: "command", run: [process.execPath, program] },
    });
    s.gh.script([SIGNED_IN]);
    const offline = await cli(["doctor", "--offline"], s.opts);
    expect(offline.out).toContain(
      "identity vault: source command: the program that prints the token was not run (--offline)",
    );
    expect(existsSync(ran)).toBe(false);
    expect(ghCalls(s.gh.calls())).toEqual([]);

    const online = await cli(["doctor", "--no-sessions"], s.opts);
    expect(online.out).toContain("identity vault: source command: ok");
    expect(existsSync(ran)).toBe(true);
    expect(online.out).not.toContain("printed-token");
  });

  it("reports a name this machine does not declare, offline as well", async () => {
    const s = await setup({ as: "team-bot" });
    s.gh.script([SIGNED_IN]);
    const doctor = await cli(["doctor", "--no-sessions"], s.opts);
    expect(doctor.out).toContain("identity team-bot");
    expect(doctor.out).toContain("no identity named team-bot");
    expect(doctor.code).not.toBe(0);

    const offline = await cli(["doctor", "--offline"], s.opts);
    expect(offline.out).toContain("no identity named team-bot");
    expect(offline.code).not.toBe(0);
    expect(ghCalls(s.gh.calls()).map((c) => c.args)).toEqual([
      ["auth", "status"],
    ]);
  });
});
