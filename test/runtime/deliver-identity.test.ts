// @module-tag protection
/**
 * A delivery that acts as a named GitHub identity (docs/delivery.md), end to end with the
 * scripted agent, a fake `gh`, a local bare repository as the remote and a fake forge transport:
 * the token reaches the one `gh` process and nothing else, the events carry the name and never a
 * token, and a name this machine does not declare fails the attempt before anything is pushed.
 *
 * What `ofs doctor` says about those identities is in `doctor-identity.test.ts`.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { OfsEvent } from "../../src/exec/events.js";
import { readTaskLog } from "../../src/exec/log.js";
import { Store } from "../../src/exec/store.js";
import { BESIDE } from "../helpers/beside.js";
import { git, refsOf } from "../helpers/delivery.js";
import {
  declareIdentity,
  ghCalls,
  holding,
  IDENTITY_PR_URL,
  IDENTITY_TOKEN,
  setupIdentity,
  type IdentitySetupOptions,
} from "../helpers/identity.js";
import { cli, present, taskIdFrom, useTemp, saysOf } from "./helpers.js";

// The tests run beside each other: most of their time is spent waiting for programs.
const temp = useTemp("file");
const FACTORY = "deliver-identity";

function setup(options: Omit<IdentitySetupOptions, "name">) {
  return setupIdentity(temp, { name: FACTORY, ...options });
}

function logOf(home: string, factory: string, taskId: string): OfsEvent[] {
  const store = Store.open(
    { name: FACTORY, root: factory },
    { env: { OFS_HOME: home } },
  );
  try {
    return readTaskLog(store, taskId);
  } finally {
    store.close();
  }
}

describe("a delivery that acts as a named identity", BESIDE, () => {
  it("gives the App's token to the gh processes of that delivery and to nothing else", async () => {
    const s = await setup({ as: "team-bot", declare: "app" });
    const run = await cli(["run", "Add a greeting."], s.opts);
    expect(run.err).toBe("");
    const taskId = taskIdFrom(run.out);
    expect(run.out).toMatch(saysOf(taskId, "completed"));

    // One installation token, for the one repository and the two permissions of a delivery.
    expect(s.forge.calls).toHaveLength(1);
    const asked = present(s.forge.calls[0], "the installation token request");
    expect(asked.url).toBe(
      "https://api.github.com/app/installations/456/access_tokens",
    );
    expect(JSON.parse(asked.body)).toEqual({
      repositories: ["demo-app"],
      permissions: { pull_requests: "write", contents: "read" },
    });

    // Every `gh` of the delivery ran with the token, and with no GH_HOST (the host is github.com).
    const calls = ghCalls(s.gh.calls());
    expect(calls.map((c) => c.args.slice(0, 2))).toEqual([
      ["pr", "list"],
      ["pr", "create"],
    ]);
    for (const call of calls)
      expect(call.env).toEqual({ GH_TOKEN: IDENTITY_TOKEN });

    // The check of the stage before it is a command the runtime runs: it got nothing of this.
    const seen = readFileSync(s.envDump, "utf8").split("\n");
    expect(seen).toContain("OFS_ENV_DUMP");
    expect(seen).not.toContain("GH_TOKEN");
    expect(seen).not.toContain("GH_HOST");

    // The task's branch reached the remote: `git push` ran with the machine's own credentials.
    const branch = `ofs/${taskId}`;
    expect(refsOf(s.remote)).toContain(
      `refs/heads/${branch} ${git(s.checkout, "rev-parse", `refs/heads/${branch}`)}`,
    );

    // The events carry the name, and `ofs log` says it; neither holds a token.
    const events = logOf(s.home, s.factory, taskId);
    const started = present(
      events.find((e) => e.type === "deliver.started"),
      "deliver.started",
    );
    expect(started.type === "deliver.started" && started.payload).toMatchObject(
      {
        identity: "team-bot",
      },
    );
    const opened = present(
      events.find((e) => e.type === "deliver.pull_request"),
      "deliver.pull_request",
    );
    expect(
      opened.type === "deliver.pull_request" && opened.payload,
    ).toMatchObject({ identity: "team-bot", url: IDENTITY_PR_URL });
    const log = await cli(["log", taskId], s.opts);
    expect(log.out).toContain("delivery started as team-bot");
    expect(log.out).toContain("pull request #5 opened as team-bot");

    // Nothing of the home, of `ofs log` or of the key holds the token or the JSON Web Token.
    const jwt = asked.token;
    expect(holding(s.home, IDENTITY_TOKEN)).toEqual([]);
    expect(holding(s.home, jwt)).toEqual([]);
    expect(log.out).not.toContain(IDENTITY_TOKEN);
    expect(log.out).not.toContain(jwt);
    expect(run.out).not.toContain(IDENTITY_TOKEN);
  });

  it("gives gh nothing when the stage names no identity", async () => {
    const s = await setup({});
    const run = await cli(["run", "Add a greeting."], s.opts);
    expect(run.err).toBe("");
    const taskId = taskIdFrom(run.out);
    for (const call of ghCalls(s.gh.calls())) expect(call.env).toEqual({});
    expect(s.forge.calls).toEqual([]);
    const events = logOf(s.home, s.factory, taskId);
    const started = present(
      events.find((e) => e.type === "deliver.started"),
      "deliver.started",
    );
    expect(
      started.type === "deliver.started" && "identity" in started.payload,
    ).toBe(false);
  });

  it("takes the token of a command source and gives it to gh", async () => {
    const program = join(temp("bin"), "print-token.cjs");
    writeFileSync(program, 'process.stdout.write("printed-token\\n");');
    const s = await setup({
      as: "vault",
      declare: { source: "command", run: [process.execPath, program] },
    });
    const run = await cli(["run", "Add a greeting."], s.opts);
    expect(run.err).toBe("");
    for (const call of ghCalls(s.gh.calls()))
      expect(call.env).toEqual({ GH_TOKEN: "printed-token" });
    expect(holding(s.home, "printed-token")).toEqual([]);
  });

  it("keeps the token out of a message gh itself printed it in", async () => {
    const s = await setup({
      as: "team-bot",
      declare: "app",
      replies: [
        {
          match: ["pr", "list"],
          stderr: `HTTP 401: Bad credentials (the token ${IDENTITY_TOKEN} was refused)\n`,
          exitCode: 1,
        },
      ],
    });
    const run = await cli(["run", "Add a greeting."], s.opts);
    const taskId = taskIdFrom(run.out);
    const failed = logOf(s.home, s.factory, taskId).filter(
      (e) => e.type === "deliver.failed",
    );
    const first = present(failed[0], "deliver.failed");
    const reason = first.type === "deliver.failed" ? first.payload.reason : "";
    expect(reason).toContain("Bad credentials");
    expect(reason).not.toContain(IDENTITY_TOKEN);
    expect(reason).toContain("***");
    // Not in the log, in `ofs log`, in the error of the run, or anywhere in the home.
    const log = await cli(["log", taskId], s.opts);
    expect(log.out).not.toContain(IDENTITY_TOKEN);
    expect(run.out + run.err).not.toContain(IDENTITY_TOKEN);
    expect(holding(s.home, IDENTITY_TOKEN)).toEqual([]);
  });
});

/**
 * The case a token of an `env` source makes: the variable it names is a variable of the runtime's
 * own environment, and the machine may well pass that same name to the commands the runtime runs
 * (`commands.env.pass`). The push still has to be git's own, so the `git` of this delivery runs
 * without that variable, and the task's branch reaches the remote on git's own credentials.
 * Which names are taken away is `test/deliver/identity-env.test.ts`.
 */
describe("the git of a delivery that names an identity", BESIDE, () => {
  it("delivers with the token in gh and pushes without it in git", async () => {
    const token = "token-from-the-machines-own-environment";
    const s = await setup({
      as: "ci",
      declare: { source: "env", name: "GH_TOKEN" },
      pass: { GH_TOKEN: token },
    });
    const run = await cli(["run", "Add a greeting."], s.opts);
    expect(run.err).toBe("");
    const taskId = taskIdFrom(run.out);
    expect(run.out).toMatch(saysOf(taskId, "completed"));
    // The `gh` of the delivery acts as the identity...
    for (const call of ghCalls(s.gh.calls()))
      expect(call.env).toEqual({ GH_TOKEN: token });
    // ...and the push went through on git's own credentials, without that variable.
    const branch = `ofs/${taskId}`;
    expect(refsOf(s.remote)).toContain(
      `refs/heads/${branch} ${git(s.checkout, "rev-parse", `refs/heads/${branch}`)}`,
    );
    // The check of the stage before it does see the variable, because this machine listed it in
    // `commands.env.pass`: that is the machine's own statement about its own environment, and the
    // runtime neither takes it back nor adds a token of its own to a command (docs/delivery.md).
    expect(readFileSync(s.envDump, "utf8").split("\n")).toContain("GH_TOKEN");
    // Nothing the runtime wrote holds it.
    expect(holding(join(s.home, "factories"), token)).toEqual([]);
  });
});

describe("an identity a delivery cannot act as", BESIDE, () => {
  it("fails the attempt before anything is pushed when the machine declares no such name", async () => {
    const s = await setup({ as: "team-bot" });
    const before = refsOf(s.remote);
    const run = await cli(["run", "Add a greeting."], s.opts);
    const taskId = taskIdFrom(run.out);
    expect(run.out).toContain("failed");
    // Nothing was pushed and `gh` was never called.
    expect(refsOf(s.remote)).toEqual(before);
    expect(ghCalls(s.gh.calls())).toEqual([]);
    const failed = logOf(s.home, s.factory, taskId).filter(
      (e) => e.type === "deliver.failed",
    );
    expect(failed.length).toBeGreaterThan(0);
    const first = present(failed[0], "deliver.failed");
    expect(first.type === "deliver.failed" && first.payload.cause).toBe(
      "unknown-identity",
    );
    expect(first.type === "deliver.failed" && first.payload.reason).toContain(
      "team-bot",
    );
    expect(first.type === "deliver.failed" && first.payload.reason).toContain(
      "config.yaml",
    );
    // There is no `deliver.started`: the name is checked before the delivery begins.
    expect(
      logOf(s.home, s.factory, taskId).some(
        (e) => e.type === "deliver.started",
      ),
    ).toBe(false);
  });

  it("is reported by ofs validate on this machine", async () => {
    const s = await setup({ as: "team-bot" });
    const validated = await cli(["validate", s.factory], s.opts);
    expect(validated.code).not.toBe(0);
    expect(validated.out + validated.err).toContain("identity/unmapped");
    expect(validated.out + validated.err).toContain("team-bot");
  });

  it("refuses an App whose key file is inside a checkout, and names no path", async () => {
    const s = await setup({ as: "team-bot" });
    const key = join(s.checkout, "app.pem");
    writeFileSync(key, "whatever is in here is never read\n");
    declareIdentity(s.home, "team-bot", {
      source: "app",
      appId: 123,
      installationId: 456,
      keyFile: key,
    });
    const before = refsOf(s.remote);
    const run = await cli(["run", "Add a greeting."], s.opts);
    const taskId = taskIdFrom(run.out);
    expect(refsOf(s.remote)).toEqual(before);
    expect(s.forge.calls).toEqual([]);
    const failed = logOf(s.home, s.factory, taskId).filter(
      (e) => e.type === "deliver.failed",
    );
    const first = present(failed[0], "deliver.failed");
    const reason = first.type === "deliver.failed" ? first.payload.reason : "";
    expect(first.type === "deliver.failed" && first.payload.cause).toBe(
      "identity-failed",
    );
    expect(reason).toContain("inside the checkout of example/demo-app");
    // The key's own path is no more part of an event than the key is. It is in the machine
    // config, where the person who declared the identity wrote it, and nowhere else.
    expect(reason).not.toContain(key);
    expect(holding(join(s.home, "factories"), key)).toEqual([]);
  });
});
