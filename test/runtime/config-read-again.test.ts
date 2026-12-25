/**
 * The machine config is read from its file every time and its text is parsed when it changed
 * (D-fast-processes-1): a change is seen at once, and no reader sees what another did to its value.
 */
import { statSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { readConfig } from "../../src/registry/config.js";
import { useTemp } from "./helpers.js";

const temp = useTemp();

function homeWith(text: string) {
  const home = temp("home");
  const file = join(home, "config.yaml");
  writeFileSync(file, text);
  return { file, env: { OFS_HOME: home } };
}

const roles = (adapter: string) =>
  `roles:\n  reviewer:\n    adapter: ${adapter}\n    model: some-model\n`;

it("sees a file of the same length and the same time that says something else", () => {
  const { file, env } = homeWith(roles("one"));
  expect(readConfig(env).roles?.["reviewer"]?.adapter).toBe("one");
  const { atime, mtime } = statSync(file);
  writeFileSync(file, roles("two"));
  utimesSync(file, atime, mtime);
  expect(readConfig(env).roles?.["reviewer"]?.adapter).toBe("two");
});

it("gives each reader a config of its own", () => {
  const { env } = homeWith(
    `${roles("one")}adapters:\n  mine:\n    command: agent\n`,
  );
  const before = structuredClone(readConfig(env));
  const mine = readConfig(env);
  Object.assign(mine.adapters?.["mine"] ?? {}, { command: "changed" });
  delete mine.roles;
  expect(readConfig(env)).toEqual(before);
});

it("says every time that a file cannot be parsed, and reads it once it can", () => {
  const { file, env } = homeWith("roles: [");
  for (let time = 0; time < 2; time++)
    expect(() => readConfig(env)).toThrow("config.yaml cannot be parsed");
  writeFileSync(file, roles("one"));
  expect(readConfig(env).roles?.["reviewer"]?.adapter).toBe("one");
});
