/**
 * `identities` in the machine config (docs/config.md): every source parses, an unknown key is an
 * error, and the file survives a write and a read.
 */
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  MachineConfigError,
  parseConfig,
  readConfig,
  writeConfig,
} from "../../src/registry/config.js";

const homes: string[] = [];
afterEach(() => {
  for (const dir of homes.splice(0))
    rmSync(dir, { recursive: true, force: true });
});

function scratchHome(): string {
  const dir = mkdtempSync(join(tmpdir(), "ofs-identities-"));
  homes.push(dir);
  return dir;
}

/** An absolute path that is not inside a home, a factory or a checkout of the test. */
const KEY_FILE = join(tmpdir(), "ofs-test-app.pem");

describe("the identities of the machine config", () => {
  it("takes one entry of each source", () => {
    const config = parseConfig({
      identities: {
        me: { source: "gh" },
        ci: { source: "env", name: "OFS_TEST_TOKEN" },
        vault: { source: "command", run: ["print-token", "--field", "token"] },
        bot: {
          source: "app",
          appId: 1,
          installationId: 2,
          keyFile: KEY_FILE,
        },
      },
    });
    expect(Object.keys(config.identities ?? {})).toEqual([
      "me",
      "ci",
      "vault",
      "bot",
    ]);
    expect(config.identities?.["vault"]).toEqual({
      source: "command",
      run: ["print-token", "--field", "token"],
    });
  });

  it("refuses an unknown key, an unknown source and a name that is not one", () => {
    expect(() =>
      parseConfig({ identities: { bot: { source: "env", name: "T", x: 1 } } }),
    ).toThrow(MachineConfigError);
    expect(() =>
      parseConfig({ identities: { bot: { source: "pat" } } }),
    ).toThrow(MachineConfigError);
    expect(() =>
      parseConfig({ identities: { "a name": { source: "gh" } } }),
    ).toThrow(/identities\.a name/);
  });

  it("refuses an App key file that is not an absolute path", () => {
    expect(() =>
      parseConfig({
        identities: {
          bot: {
            source: "app",
            appId: 1,
            installationId: 2,
            keyFile: "key.pem",
          },
        },
      }),
    ).toThrow(/absolute path/);
  });

  it("refuses a variable name that is not one, and an empty command", () => {
    expect(() =>
      parseConfig({ identities: { ci: { source: "env", name: "2TOKEN" } } }),
    ).toThrow(/variable name/);
    expect(() =>
      parseConfig({ identities: { v: { source: "command", run: [] } } }),
    ).toThrow(MachineConfigError);
  });

  it("lets the reserved name default be the machine's own gh sign-in and nothing else", () => {
    expect(
      parseConfig({ identities: { default: { source: "gh" } } }).identities?.[
        "default"
      ],
    ).toEqual({ source: "gh" });
    expect(() =>
      parseConfig({
        identities: { default: { source: "env", name: "OFS_TEST_TOKEN" } },
      }),
    ).toThrow(/reserved name default/);
  });

  it("is written and read back, and is left out when there is none", () => {
    const home = scratchHome();
    const env = { OFS_HOME: home };
    const config = parseConfig({});
    writeConfig(config, env);
    expect(readFileSync(join(home, "config.yaml"), "utf8")).not.toContain(
      "identities",
    );
    config.identities = {
      bot: { source: "app", appId: 7, installationId: 8, keyFile: KEY_FILE },
    };
    writeConfig(config, env);
    expect(readConfig(env).identities?.["bot"]).toEqual({
      source: "app",
      appId: 7,
      installationId: 8,
      keyFile: KEY_FILE,
    });
  });
});
