/**
 * The setup of the tests of a delivery that acts as a named GitHub identity
 * (docs/delivery.md): the delivery setup of `delivery.ts`, an identity declared in the machine
 * config, and a fake forge transport. No test reaches a forge or the network, and every key is
 * generated at run time.
 */
import { generateKeyPairSync } from "node:crypto";
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect } from "vitest";
import { reply, type FakeRule } from "../../src/exec/fake-agent.js";
import type { IdentitySource } from "../../src/identity/config.js";
import type { ForgeFetch } from "../../src/identity/forge.js";
import { readConfig, writeConfig } from "../../src/registry/config.js";
import {
  cloneCheckout,
  makeRemote,
  setupGh,
  writeDeliverFactory,
} from "./delivery.js";
import { createsPr, NO_OPEN_PR, type GhCall, type GhReply } from "./fake-gh.js";
import { cli, fakeDrivers } from "../runtime/helpers.js";

/** The URL the fake `gh` says it opened the pull request at. */
export const IDENTITY_PR_URL = "https://github.com/example/demo-app/pull/5";

/** The installation token the fake forge answers with. Nothing of a real one. */
export const IDENTITY_TOKEN = "ghs_fake_installation_token_for_the_test";

/** The check of the `implement` stage writes the names of its own environment to a file. */
const DUMP_SCRIPT = `const fs = require("node:fs");
const out = process.env.OFS_ENV_DUMP;
if (out) fs.writeFileSync(out, Object.keys(process.env).sort().join("\\n"));
`;

/** implement writes the change, deliver writes the description's words, verify ends the task. */
const RULES: FakeRule[] = [
  {
    kind: "stage",
    stage: "implement",
    reply: reply.done(
      { summary: "added a greeting" },
      { files: { "greet.js": "export const greet = () => 'hi';\n" } },
    ),
  },
  {
    kind: "stage",
    stage: "deliver",
    reply: reply.done({
      title: "Add the greeting",
      summary: "Adds greet().",
      approach: "Start at greet.js; nothing else calls it yet.",
      keyFunctions: [
        { path: "greet.js", name: "greet", why: "the greeting itself" },
      ],
    }),
  },
  { kind: "stage", stage: "verify", reply: reply.done({ status: "done" }) },
];

/** Every request the fake forge was given. */
export interface FakeForge {
  fetch: ForgeFetch;
  calls: Array<{ url: string; token: string; body: string }>;
}

/** A forge that answers every installation-token request with the same token. */
export function fakeForge(token = IDENTITY_TOKEN): FakeForge {
  const forge: FakeForge = {
    calls: [],
    fetch: async (request) => {
      forge.calls.push(request);
      return {
        status: 201,
        body: JSON.stringify({
          token,
          expires_at: new Date(Date.now() + 3_600_000).toISOString(),
        }),
      };
    },
  };
  return forge;
}

/** A private key written at run time, never a fixture of the repository. */
export function keyFile(dir: string): string {
  const { privateKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
    privateKeyEncoding: { type: "pkcs1", format: "pem" },
    publicKeyEncoding: { type: "spki", format: "pem" },
  });
  const path = join(dir, "app.pem");
  writeFileSync(path, privateKey);
  return path;
}

/** Declares one identity in the machine config, as a person would by hand. */
export function declareIdentity(
  home: string,
  name: string,
  source: IdentitySource,
): void {
  const env = { OFS_HOME: home };
  const config = readConfig(env);
  config.identities = { ...config.identities, [name]: source };
  writeConfig(config, env);
}

/** Lets the commands the runtime runs see these names of its own environment (`commands.env.pass`). */
function passNames(home: string, names: readonly string[]): void {
  const env = { OFS_HOME: home };
  const config = readConfig(env);
  config.commands.env.pass = [...config.commands.env.pass, ...names];
  writeConfig(config, env);
}

/** Every file under `dir`, as bytes: how a test searches a whole home for a secret. */
function filesUnder(dir: string): Array<{ path: string; bytes: Buffer }> {
  const out: Array<{ path: string; bytes: Buffer }> = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...filesUnder(path));
    else out.push({ path, bytes: readFileSync(path) });
  }
  return out;
}

/** The files under `dir` that hold `secret` anywhere in them. */
export function holding(dir: string, secret: string): string[] {
  return filesUnder(dir)
    .filter((file) => file.bytes.includes(secret))
    .map((file) => file.path);
}

/** The calls of the fake `gh`, without the marks a re-scripting writes. */
export function ghCalls(calls: readonly GhCall[]): GhCall[] {
  return calls.filter((c) => c.args.length > 0);
}

export interface IdentitySetupOptions {
  /** The factory's name, which names its state folder. */
  name: string;
  /** `x-ofs.deliver.as` of the delivering stage. */
  as?: string;
  /** The identity to declare in the machine config under that name; `app` builds one with a key. */
  declare?: IdentitySource | "app";
  replies?: readonly GhReply[];
  /** `x-ofs.deliver.artifacts`: the documents the delivery publishes on the pull request. */
  artifacts?: Parameters<typeof writeDeliverFactory>[1]["artifacts"];
  /**
   * Variables of the runtime's own environment that this machine passes to the commands it runs
   * (`commands.env.pass`, docs/config.md): how a test says that a token lives in a variable the
   * machine has made visible to its commands.
   */
  pass?: Record<string, string>;
}

/**
 * A factory that delivers as the identity the options name, its checkout, its remote, the fake
 * `gh` and the fake forge. The `implement` stage has a check that records the names of its own
 * environment, so a test can say that a command the runtime runs is given nothing of a token.
 */
export async function setupIdentity(
  temp: (prefix: string) => string,
  options: IdentitySetupOptions,
) {
  const home = temp("home");
  const spec: Parameters<typeof writeDeliverFactory>[1] = {
    name: options.name,
    check: "node check-env.cjs",
  };
  if (options.as !== undefined) spec.as = options.as;
  if (options.artifacts !== undefined) spec.artifacts = options.artifacts;
  const factory = writeDeliverFactory(
    join(temp("factory"), options.name),
    spec,
  );
  const remote = makeRemote(temp("remote"), {
    "README.md": "# demo app\n",
    "check-env.cjs": DUMP_SCRIPT,
  });
  const checkout = cloneCheckout(temp("checkout"), remote);
  const registered = await cli(
    ["register", factory, "--checkout", `example/demo-app=${checkout}`],
    { home },
  );
  expect(registered.code, registered.out + registered.err).toBe(0);
  const forge = fakeForge();
  if (options.declare !== undefined && options.as !== undefined) {
    declareIdentity(
      home,
      options.as,
      options.declare === "app"
        ? {
            source: "app",
            appId: 123,
            installationId: 456,
            keyFile: keyFile(temp("keys")),
          }
        : options.declare,
    );
  }
  const gh = setupGh(
    temp("gh"),
    home,
    options.replies ?? [NO_OPEN_PR, createsPr(IDENTITY_PR_URL)],
  );
  const passed = options.pass ?? {};
  passNames(home, ["OFS_ENV_DUMP", ...Object.keys(passed)]);
  const envDump = join(temp("dump"), "env-names.txt");
  const drivers = fakeDrivers(RULES);
  return {
    home,
    factory,
    name: options.name,
    remote,
    checkout,
    gh,
    forge,
    envDump,
    opts: {
      home,
      cwd: checkout,
      driverFactory: drivers.factory,
      env: { ...gh.env, ...passed, OFS_ENV_DUMP: envDump },
      runtime: { forge: forge.fetch },
    },
  };
}
