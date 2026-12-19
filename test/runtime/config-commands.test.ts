/**
 * `commands.env.pass` of the machine config: the names of this machine's own environment that a
 * command the runtime runs for a factory may see, besides the fixed list (docs/config.md).
 */
import { writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  configPath,
  defaultConfig,
  MachineConfigError,
  readConfig,
  writeConfig,
} from "../../src/registry/config.js";
import { useTemp } from "./helpers.js";

const temp = useTemp();

describe("commands.env.pass", () => {
  it("rejects anything that is not a list of variable names or prefixes", () => {
    const home = temp("home");
    const env = { OFS_HOME: home };
    writeFileSync(
      configPath(env),
      "commands:\n  env:\n    pass:\n      - NPM_CONFIG_*\n      - 2BAD\n      - not a name\n",
    );
    let message = "";
    try {
      readConfig(env);
    } catch (error) {
      expect(error).toBeInstanceOf(MachineConfigError);
      if (error instanceof Error) message = error.message;
    }
    expect(message).toContain("config.yaml is invalid");
    expect(message).toContain("commands.env.pass.1");
    expect(message).toContain("commands.env.pass.2");
    expect(message).toContain(
      "must be a variable name, or a prefix ending in *",
    );
    // The first entry is a prefix, which is allowed.
    expect(message).not.toContain("commands.env.pass.0");
  });

  it("rejects an unknown key under commands", () => {
    const home = temp("home");
    const env = { OFS_HOME: home };
    writeFileSync(configPath(env), "commands:\n  shell: pwsh\n");
    expect(() => readConfig(env)).toThrow(MachineConfigError);
  });

  it("survives a write and a read, and is left out when empty", () => {
    const home = temp("home");
    const env = { OFS_HOME: home };
    const config = defaultConfig();
    writeConfig(config, env);
    expect(readConfig(env).commands.env.pass).toEqual([]);
    config.commands.env.pass = ["NPM_CONFIG_*", "SSH_AUTH_SOCK"];
    writeConfig(config, env);
    expect(readConfig(env).commands.env.pass).toEqual([
      "NPM_CONFIG_*",
      "SSH_AUTH_SOCK",
    ]);
  });
});
