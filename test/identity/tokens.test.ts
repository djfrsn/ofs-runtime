// @module-tag protection
/**
 * What a named identity gives the one `gh` process of a step (docs/delivery.md): the token of
 * each source, what each failure says, the request an App makes, and the cache and its expiry
 * read with a clock this test owns. No test here reaches a forge or the network.
 */
import { generateKeyPairSync } from "node:crypto";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";
import type { ForgeFetch } from "../../src/identity/forge.js";
import type { IdentityMap } from "../../src/identity/config.js";
import {
  Identities,
  IdentityError,
  type IdentityScope,
} from "../../src/identity/tokens.js";

const made: string[] = [];
afterEach(() => {
  for (const dir of made.splice(0))
    rmSync(dir, { recursive: true, force: true });
});

function scratch(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), `ofs-${prefix}-`));
  made.push(dir);
  return dir;
}

/** The permissions a delivery asks for. */
const SCOPE: IdentityScope = {
  repository: "demo-app",
  permissions: { pull_requests: "write", contents: "read" },
};

const NOW_MS = Date.parse("2026-05-01T12:00:00.000Z");

/** A private key written to a file of this test, generated here and never committed. */
function keyFile(): string {
  const { privateKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
    privateKeyEncoding: { type: "pkcs1", format: "pem" },
    publicKeyEncoding: { type: "spki", format: "pem" },
  });
  const path = join(scratch("keys"), "app.pem");
  writeFileSync(path, privateKey);
  return path;
}

/** Every request the fake forge was given, and what it answers. */
interface FakeForge {
  fetch: ForgeFetch;
  calls: Array<{ url: string; token: string; body: string }>;
  /** What the next answer is; a test replaces it. */
  answer: { status: number; body: string };
}

function fakeForge(
  token = "ghs_installation_token",
  expiresAtMs = NOW_MS + 3_600_000,
): FakeForge {
  const forge: FakeForge = {
    calls: [],
    answer: {
      status: 201,
      body: JSON.stringify({
        token,
        expires_at: new Date(expiresAtMs).toISOString(),
      }),
    },
    fetch: async (request) => {
      forge.calls.push(request);
      return forge.answer;
    },
  };
  return forge;
}

/** The identities of a machine with nothing of its own in the way. */
function identities(input: {
  declared: IdentityMap;
  env?: NodeJS.ProcessEnv;
  forge?: ForgeFetch;
  now?: () => number;
}): Identities {
  return new Identities({
    declared: input.declared,
    configFile: "/machine/config.yaml",
    env: input.env ?? {},
    places: { home: scratch("home"), factories: [], checkouts: {} },
    forge: input.forge,
    now: input.now,
  });
}

/** The program of a `command` source: a node script that prints what the test asked for. */
function tokenProgram(out: string, code = 0): string[] {
  const path = join(scratch("bin"), "print-token.cjs");
  writeFileSync(
    path,
    `process.stdout.write(${JSON.stringify(out)});process.exit(${code});`,
  );
  chmodSync(path, 0o755);
  return [process.execPath, path];
}

const Body = z.object({
  repositories: z.array(z.string()),
  permissions: z.record(z.string(), z.string()),
});

describe("an identity a step acts as", () => {
  it("sets nothing for the reserved default, declared or not", async () => {
    const machine = identities({ declared: {} });
    expect(await machine.acting(undefined, SCOPE)).toEqual({
      name: "default",
      env: {},
      secrets: [],
    });
    expect(await machine.acting("default", SCOPE)).toEqual({
      name: "default",
      env: {},
      secrets: [],
    });
  });

  it("sets nothing for an identity the machine declares as its own gh sign-in", async () => {
    const machine = identities({ declared: { me: { source: "gh" } } });
    expect(await machine.acting("me", SCOPE)).toEqual({
      name: "me",
      env: {},
      secrets: [],
    });
  });

  it("says which file to declare a name the machine does not know in", () => {
    const machine = identities({ declared: { me: { source: "gh" } } });
    const error = (() => {
      try {
        machine.named("bot");
        return undefined;
      } catch (thrown) {
        return thrown;
      }
    })();
    expect(error).toBeInstanceOf(IdentityError);
    expect(error instanceof IdentityError ? error.kind : "").toBe("unknown");
    expect(String(error)).toContain("no identity named bot");
    expect(String(error)).toContain("/machine/config.yaml");
    expect(String(error)).toContain("me");
  });

  it("reads an env source from the runtime's own environment", async () => {
    const machine = identities({
      declared: { ci: { source: "env", name: "OFS_TEST_TOKEN" } },
      env: { OFS_TEST_TOKEN: " token-from-the-environment \n" },
    });
    const acting = await machine.acting("ci", SCOPE);
    expect(acting.env).toEqual({ GH_TOKEN: "token-from-the-environment" });
    expect(acting.secrets).toEqual(["token-from-the-environment"]);
  });

  it("fails an env source whose variable is not set or is empty", async () => {
    const machine = identities({
      declared: { ci: { source: "env", name: "OFS_TEST_TOKEN" } },
      env: { OFS_TEST_TOKEN: "   " },
    });
    await expect(machine.acting("ci", SCOPE)).rejects.toThrow(
      /identity ci reads its token from the environment variable OFS_TEST_TOKEN/,
    );
    const unset = identities({
      declared: { ci: { source: "env", name: "OFS_TEST_TOKEN" } },
    });
    await expect(unset.acting("ci", SCOPE)).rejects.toThrow(IdentityError);
  });

  it("takes the trimmed standard output of a command source", async () => {
    const machine = identities({
      declared: {
        vault: { source: "command", run: tokenProgram("printed-token\n") },
      },
    });
    const acting = await machine.acting("vault", SCOPE);
    expect(acting.env).toEqual({ GH_TOKEN: "printed-token" });
    expect(acting.secrets).toEqual(["printed-token"]);
  });

  it("fails a command source that exits non-zero or prints nothing, and never its output", async () => {
    const failing = identities({
      declared: {
        vault: { source: "command", run: tokenProgram("secret-anyway\n", 3) },
      },
    });
    const error = await failing.acting("vault", SCOPE).catch((e: unknown) => e);
    expect(String(error)).toContain("identity vault");
    expect(String(error)).toContain("exit code 3");
    expect(String(error)).not.toContain("secret-anyway");
    const silent = identities({
      declared: { vault: { source: "command", run: tokenProgram("  \n") } },
    });
    await expect(silent.acting("vault", SCOPE)).rejects.toThrow(
      /printed nothing/,
    );
  });

  it("fails a command source whose program is not on the PATH", async () => {
    const machine = identities({
      declared: { vault: { source: "command", run: ["ofs-no-such-program"] } },
    });
    await expect(machine.acting("vault", SCOPE)).rejects.toThrow(
      /is not on the PATH of this runtime/,
    );
  });
});

describe("an identity that is a GitHub App", () => {
  it("asks for a token of one repository and the permissions the step names", async () => {
    const forge = fakeForge();
    const machine = identities({
      declared: {
        bot: {
          source: "app",
          appId: 42,
          installationId: 99,
          keyFile: keyFile(),
        },
      },
      forge: forge.fetch,
      now: () => NOW_MS,
    });
    const acting = await machine.acting("bot", SCOPE);
    expect(acting.env).toEqual({ GH_TOKEN: "ghs_installation_token" });
    expect(acting.secrets[0]).toBe("ghs_installation_token");
    // The JSON Web Token is a secret too: it is scrubbed from every text of that `gh` run.
    expect(acting.secrets).toHaveLength(2);
    expect(forge.calls).toHaveLength(1);
    const call = forge.calls[0];
    expect(call?.url).toBe(
      "https://api.github.com/app/installations/99/access_tokens",
    );
    expect(call?.token).toBe(acting.secrets[1]);
    expect(Body.parse(JSON.parse(call?.body ?? "{}"))).toEqual({
      repositories: ["demo-app"],
      permissions: { pull_requests: "write", contents: "read" },
    });
  });

  it("asks the API of another host at its enterprise address", async () => {
    const forge = fakeForge();
    const machine = identities({
      declared: {
        bot: { source: "app", appId: 1, installationId: 2, keyFile: keyFile() },
      },
      forge: forge.fetch,
      now: () => NOW_MS,
    });
    const acting = await machine.acting("bot", {
      ...SCOPE,
      host: "git.example.com",
    });
    expect(acting.env).toEqual({
      GH_TOKEN: "ghs_installation_token",
      GH_HOST: "git.example.com",
    });
    expect(forge.calls[0]?.url).toBe(
      "https://git.example.com/api/v3/app/installations/2/access_tokens",
    );
  });

  it("keeps the token per identity, repository and permissions until shortly before it expires", async () => {
    const forge = fakeForge("ghs_first", NOW_MS + 600_000);
    let now = NOW_MS;
    const machine = identities({
      declared: {
        bot: { source: "app", appId: 1, installationId: 2, keyFile: keyFile() },
      },
      forge: forge.fetch,
      now: () => now,
    });
    await machine.acting("bot", SCOPE);
    await machine.acting("bot", SCOPE);
    expect(forge.calls).toHaveLength(1);
    // Another repository and another set of permissions each get their own token.
    await machine.acting("bot", { ...SCOPE, repository: "other-app" });
    await machine.acting("bot", {
      ...SCOPE,
      permissions: { contents: "read" },
    });
    expect(forge.calls).toHaveLength(3);
    // A minute before the expiry the held token is dropped and asked for again.
    now = NOW_MS + 600_000 - 59_000;
    forge.answer = {
      status: 201,
      body: JSON.stringify({
        token: "ghs_second",
        expires_at: new Date(now + 600_000).toISOString(),
      }),
    };
    const again = await machine.acting("bot", SCOPE);
    expect(forge.calls).toHaveLength(4);
    expect(again.env["GH_TOKEN"]).toBe("ghs_second");
  });
});

describe("a GitHub App identity that cannot be used", () => {
  it("says so when its key file is gone, is not a key, or its request is refused", async () => {
    const forge = fakeForge();
    const gone = identities({
      declared: {
        bot: {
          source: "app",
          appId: 1,
          installationId: 2,
          keyFile: join(scratch("keys"), "gone.pem"),
        },
      },
      forge: forge.fetch,
      now: () => NOW_MS,
    });
    await expect(gone.acting("bot", SCOPE)).rejects.toThrow(/does not exist/);

    const notAKey = join(scratch("keys"), "app.pem");
    writeFileSync(notAKey, "this is not a key\n");
    const wrong = identities({
      declared: {
        bot: { source: "app", appId: 1, installationId: 2, keyFile: notAKey },
      },
      forge: forge.fetch,
      now: () => NOW_MS,
    });
    await expect(wrong.acting("bot", SCOPE)).rejects.toThrow(
      /does not parse as a private key/,
    );

    forge.answer = { status: 401, body: '{"message":"Bad credentials"}' };
    const refused = identities({
      declared: {
        bot: { source: "app", appId: 1, installationId: 2, keyFile: keyFile() },
      },
      forge: forge.fetch,
      now: () => NOW_MS,
    });
    const error = await refused.acting("bot", SCOPE).catch((e: unknown) => e);
    expect(String(error)).toContain("the forge answered 401");
    expect(String(error)).not.toContain("Bad credentials");
    expect(error instanceof IdentityError ? error.kind : "").toBe("failed");
  });

  it("fails an App whose request could not be made at all", async () => {
    const machine = identities({
      declared: {
        bot: { source: "app", appId: 1, installationId: 2, keyFile: keyFile() },
      },
      forge: () => Promise.reject(new Error("getaddrinfo ENOTFOUND")),
      now: () => NOW_MS,
    });
    await expect(machine.acting("bot", SCOPE)).rejects.toThrow(
      /could not be made/,
    );
  });

  it("fails an App whose answer does not hold a token", async () => {
    const forge = fakeForge();
    forge.answer = { status: 201, body: "not json at all" };
    const machine = identities({
      declared: {
        bot: { source: "app", appId: 1, installationId: 2, keyFile: keyFile() },
      },
      forge: forge.fetch,
      now: () => NOW_MS,
    });
    await expect(machine.acting("bot", SCOPE)).rejects.toThrow(
      /the forge answered 201/,
    );
  });
});
