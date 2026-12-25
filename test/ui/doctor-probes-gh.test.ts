/**
 * The checks of `GET /api/doctor?probe=1` that ask a host or run a program that prints a token:
 * only when they are asked for. `gh` is the fake one, and the agent the scripted one.
 */
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { MOCK_AGENT } from "../harness/helpers.js";
import { ghCalls, setupIdentity } from "../helpers/identity.js";
import { present, useTemp } from "../runtime/helpers.js";
import { edit, serveHome } from "./doctor-home.js";

const temp = useTemp();

describe("the probes of GET /api/doctor", () => {
  it("run gh and the program that prints a token only for ?probe=1", async () => {
    const ran = join(temp("bin"), "it-ran.txt");
    const program = join(temp("bin"), "print-token.cjs");
    writeFileSync(
      program,
      `require("node:fs").writeFileSync(${JSON.stringify(ran)}, "ran");process.stdout.write("printed-token");`,
    );
    const s = await setupIdentity(temp, {
      name: "read-identity",
      as: "vault",
      declare: { source: "command", run: [process.execPath, program] },
    });
    s.gh.script([{ match: ["auth", "status"], exitCode: 1 }]);
    // No real agent is probed: the only one a worker would use is the scripted one.
    edit(s.home, (config) => {
      config.defaultHarness = "mock";
      config.adapters = {
        mock: {
          command: process.execPath,
          args: [MOCK_AGENT],
          env: { MOCK_STATE_DIR: temp("state") },
          capabilities: { modelSelection: true, permissionRequests: true },
        },
      };
      config.roles = Object.fromEntries(
        ["implementer", "reviewer", "foreman"].map((role) => [
          role,
          { adapter: "mock", model: "mock-small" },
        ]),
      );
    });
    const { ask } = await serveHome(s.home, s.opts.env);
    const plain = await ask();
    const ends = (answer: typeof plain.answer, end: string) =>
      present(
        answer.checks.find(({ name }) => name.endsWith(end)),
        `${end} in ${plain.body}`,
      );
    expect(ends(plain.answer, " delivery").message).toBe(
      "not checked (no ?probe=1): it asks the host: gh auth status, gh pr list, gh pr view",
    );
    expect(ends(plain.answer, " identity vault").message).toContain(
      "was not run (no ?probe=1)",
    );
    // Whether the default branch is green is the forge's to say: asked only with the probe.
    expect(plain.check("default branch checks")).toMatchObject({
      state: "ok",
      message: "not checked (no ?probe=1): it asks the host: gh api graphql",
    });
    expect(ghCalls(s.gh.calls())).toEqual([]);
    expect(existsSync(ran)).toBe(false);

    const probed = await ask("?probe=1");
    expect(ends(probed.answer, " delivery")).toMatchObject({
      state: "fail",
      message: "gh is not signed in",
      fix: "run: gh auth login",
    });
    expect(ends(probed.answer, " identity vault").state).toBe("ok");
    expect(probed.check("default branch checks").message).not.toContain(
      "?probe=1",
    );
    expect(existsSync(ran)).toBe(true);
    expect(probed.body).not.toContain("printed-token");

    s.gh.script([{ match: ["auth", "status"], exitCode: 0 }]);
    const { ask: askAgain } = await serveHome(s.home, s.opts.env);
    const signedIn = (await askAgain("?probe=1")).answer;
    expect(ends(signedIn, " delivery").message).toBe(
      "gh, signed in; not tried on a pull request: no checkout of its repositories has a remote on a forge",
    );
  });
});
