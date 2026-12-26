// @module-tag protection
/**
 * The two environments of a delivery that acts as a named identity (docs/delivery.md): the one
 * `git` runs with, which holds nothing the identity could speak through, and the one the `gh`
 * processes of that step run with, which holds the token. The push is git's own and never acts as
 * the identity (decision 330).
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { gitEnvironment } from "../../src/deliver/identity.js";
import { buildCommandEnv } from "../../src/exec/command-env.js";
import type { IdentityMap } from "../../src/identity/config.js";
import { Identities } from "../../src/identity/tokens.js";

const made: string[] = [];
afterEach(() => {
  for (const dir of made.splice(0))
    rmSync(dir, { recursive: true, force: true });
});

/** The identities of a machine that declares these and nothing else. */
function identities(declared: IdentityMap): Identities {
  const home = mkdtempSync(join(tmpdir(), "ofs-identity-env-"));
  made.push(home);
  return new Identities({
    declared,
    configFile: join(home, "config.yaml"),
    env: {},
    places: { home, factories: [], checkouts: {} },
  });
}

/**
 * The cleaned environment of the commands the runtime runs on a machine that passes its own
 * `GH_TOKEN` and one more variable through (`commands.env.pass`, docs/config.md).
 */
function cleaned(pass: readonly string[], own: NodeJS.ProcessEnv) {
  return buildCommandEnv(
    { parent: { PATH: "/usr/bin", HOME: "/home/person", ...own }, pass },
    { GIT_TERMINAL_PROMPT: "0" },
  );
}

describe("the environment the git of a delivery runs with", () => {
  it("is the cleaned environment itself when the stage names no identity", () => {
    const env = cleaned(["GH_TOKEN"], { GH_TOKEN: "the-machine's-own" });
    expect(env["GH_TOKEN"]).toBe("the-machine's-own");
    expect(gitEnvironment({ env })).toBe(env);
    expect(gitEnvironment({ env, as: "default" })).toBe(env);
  });

  it("drops the two variables the runtime sets for gh when the stage names one", () => {
    const env = cleaned(["GH_TOKEN", "GH_HOST"], {
      GH_TOKEN: "the-machine's-own",
      GH_HOST: "git.example.com",
    });
    const forGit = gitEnvironment({
      env,
      as: "team-bot",
      identities: identities({
        "team-bot": {
          source: "app",
          appId: 1,
          installationId: 2,
          keyFile: join(tmpdir(), "nothing-is-read-here.pem"),
        },
      }),
    });
    expect(forGit["GH_TOKEN"]).toBeUndefined();
    expect(forGit["GH_HOST"]).toBeUndefined();
    // Everything else of the cleaned environment is there, so the push keeps git's own
    // credentials: `HOME` holds them, and `PATH` finds the credential helper. Compared with what
    // the cleaned environment held, because which names it keeps depends on the platform (`HOME`
    // is not one of them on Windows).
    expect(forGit["HOME"]).toBe(env["HOME"]);
    const dropped = new Set(["GH_TOKEN", "GH_HOST"]);
    expect(Object.keys(forGit).toSorted()).toEqual(
      Object.keys(env)
        .filter((name) => !dropped.has(name.toUpperCase()))
        .toSorted(),
    );
    expect(forGit["PATH"]).toBe("/usr/bin");
    expect(forGit["GIT_TERMINAL_PROMPT"]).toBe("0");
  });

  it("drops the variable an env source reads its token from, whatever it is named", () => {
    const env = cleaned(["OFS_TEAM_TOKEN", "KEEP_ME"], {
      OFS_TEAM_TOKEN: "the-identity's-token",
      KEEP_ME: "nothing of an identity",
    });
    expect(env["OFS_TEAM_TOKEN"]).toBe("the-identity's-token");
    const forGit = gitEnvironment({
      env,
      as: "ci",
      identities: identities({
        ci: { source: "env", name: "OFS_TEAM_TOKEN" },
      }),
    });
    expect(forGit["OFS_TEAM_TOKEN"]).toBeUndefined();
    expect(forGit["KEEP_ME"]).toBe("nothing of an identity");
  });

  it("drops a variable of that name whatever its case, as Windows reads it", () => {
    const env = cleaned(["gh_token"], { gh_token: "the-machine's-own" });
    const forGit = gitEnvironment({
      env,
      as: "me",
      identities: identities({ me: { source: "gh" } }),
    });
    expect(Object.keys(forGit)).not.toContain("gh_token");
  });

  it("drops them for a name this machine does not declare at all", () => {
    // The delivery has already failed by then (`unknownIdentity`); the rule still holds.
    const env = cleaned(["GH_TOKEN"], { GH_TOKEN: "the-machine's-own" });
    expect(
      gitEnvironment({ env, as: "team-bot", identities: identities({}) })[
        "GH_TOKEN"
      ],
    ).toBeUndefined();
    expect(gitEnvironment({ env, as: "team-bot" })["GH_TOKEN"]).toBeUndefined();
  });
});
