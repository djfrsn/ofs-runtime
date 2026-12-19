/**
 * Replacing the checkout mapping of a repository, through `ofs checkout` and
 * `ofs register --checkout`: the warning that names the factory and both folders, and the two
 * cases that say nothing.
 */
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { readConfig } from "../../src/registry/config.js";
import { cli, makeRepo, parseJson, useTemp, writeFactory } from "./helpers.js";

const temp = useTemp();

const WIDGET_REMOTE = "git@github.com:acme-test/widget.git";

/** The warning lines of a command's output. */
function warningsOf(text: string): string[] {
  return text.split("\n").filter((l) => l.includes("warning:"));
}

/** A home with `other-factory` registered, which declares `acme-test/widget`, mapped to `first`. */
async function twoCheckouts(): Promise<{
  home: string;
  first: string;
  second: string;
}> {
  const home = temp("home");
  const dir = writeFactory(temp("other"), {
    name: "other-factory",
    repositories: [{ owner: "acme-test", name: "widget" }],
  });
  expect((await cli(["register", dir], { home })).code).toBe(0);
  const first = makeRepo(join(temp("first"), "widget"), WIDGET_REMOTE);
  const second = makeRepo(join(temp("second"), "widget"), WIDGET_REMOTE);
  expect(
    (await cli(["checkout", "acme-test/widget", first], { home })).out,
  ).toBe(`acme-test/widget -> ${first}\n`);
  return { home, first, second };
}

describe("replacing a checkout mapping", () => {
  it("warns, naming the factory and both folders, and replaces it all the same", async () => {
    const { home, first, second } = await twoCheckouts();
    const replaced = await cli(["checkout", "acme-test/widget", second], {
      home,
    });
    expect(replaced.code).toBe(0);
    expect(replaced.out).toContain(
      `warning: acme-test/widget was mapped to ${first}, which the registered factory other-factory (`,
    );
    expect(replaced.out).toContain(`it now points at ${second}`);
    expect(readConfig({ OFS_HOME: home }).checkouts).toEqual({
      "acme-test/widget": second,
    });
  });

  it("carries the warning as a field of --json", async () => {
    const { home, second } = await twoCheckouts();
    const result = parseJson(
      z.looseObject({
        key: z.string(),
        path: z.string(),
        warnings: z.array(z.string()),
      }),
      (await cli(["checkout", "acme-test/widget", second, "--json"], { home }))
        .out,
    );
    expect([result.key, result.path]).toEqual(["acme-test/widget", second]);
    expect(result.warnings).toEqual([
      expect.stringContaining("which the registered factory other-factory ("),
    ]);
  });

  it("says nothing when the same folder is given again", async () => {
    const { home, first } = await twoCheckouts();
    const again = await cli(["checkout", "acme-test/widget", first], { home });
    expect(again.code).toBe(0);
    expect(again.out).toBe(`acme-test/widget -> ${first}\n`);
  });

  it("says nothing when no registered factory declares the repository", async () => {
    const { home } = await twoCheckouts();
    const remote = "git@github.com:acme-test/undeclared.git";
    const one = makeRepo(join(temp("one"), "undeclared"), remote);
    expect(
      (await cli(["checkout", "acme-test/undeclared", one], { home })).out,
    ).toBe(`acme-test/undeclared -> ${one}\n`);
    const two = makeRepo(join(temp("two"), "undeclared"), remote);
    const replaced = await cli(["checkout", "acme-test/undeclared", two], {
      home,
    });
    expect(replaced.out).toBe(`acme-test/undeclared -> ${two}\n`);
  });

  it("does not name the factory `ofs register --checkout` is registering", async () => {
    const { home, first, second } = await twoCheckouts();
    const mine = writeFactory(temp("mine"), {
      name: "mine-factory",
      repositories: [{ owner: "acme-test", name: "widget" }],
    });
    const registered = await cli(
      ["register", mine, "--checkout", `acme-test/widget=${second}`],
      { home },
    );
    expect(registered.code).toBe(0);
    expect(warningsOf(registered.out)).toEqual([
      expect.stringContaining("the registered factory other-factory ("),
    ]);
    expect(warningsOf(registered.out)[0]).toContain(`was mapped to ${first}`);
    expect(warningsOf(registered.out)[0]).not.toContain("mine-factory");
    // Registering it again onto a third folder names other-factory, never itself.
    const third = makeRepo(join(temp("third"), "widget"), WIDGET_REMOTE);
    const again = await cli(
      ["register", mine, "--checkout", `acme-test/widget=${third}`],
      { home },
    );
    expect(warningsOf(again.out)).toEqual([
      expect.stringContaining("the registered factory other-factory ("),
    ]);
  });
});
