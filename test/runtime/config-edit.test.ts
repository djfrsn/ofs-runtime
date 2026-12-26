// @module-tag data
/**
 * One setting of `config.yaml` is changed in place (`src/registry/config-edit.ts`): the rest of
 * the file stays as the person wrote it, character by character.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { editedText } from "../../src/registry/config-edit.js";
import { readConfig, updateConfig } from "../../src/registry/config.js";
import { useTemp } from "./helpers.js";

const temp = useTemp();

const WRITTEN = `# My machine.
limits: # keep this low on battery
    parallelRuns: 2   # two is plenty
    factories: { web: 1 }

factories:
    # the shop
  - id: web-1
    path: "/srv/web"   # beside the shop
    name: 'web'

  - { id: api-1, name: api, path: /srv/api }
checkouts: {}   # none yet
`;

const runs = (text: string, to = 5) =>
  editedText(text, { set: "parallelRuns", to });
const source = (text: string, factory: number, branch?: string) =>
  editedText(text, { set: "source", factory, branch });

describe("how many tasks run at once", () => {
  it("changes the number and nothing else", () => {
    expect(runs(WRITTEN)).toBe(
      WRITTEN.replace("parallelRuns: 2 ", "parallelRuns: 5 "),
    );
  });

  it.each([
    ["an empty file", "", "limits:\n  parallelRuns: 5\n"],
    ["a file of comments", "# mine", "# mine\nlimits:\n  parallelRuns: 5\n"],
    [
      "no limits",
      "actor: Sam # me\n",
      "actor: Sam # me\nlimits:\n  parallelRuns: 5\n",
    ],
    [
      "limits without the number",
      "limits:\n  # shares\n  factories:\n    web: 1\n",
      "limits:\n  # shares\n  parallelRuns: 5\n  factories:\n    web: 1\n",
    ],
    ["empty limits", "limits: {} # x\n", "limits: { parallelRuns: 5 } # x\n"],
    [
      "limits in braces",
      "limits: {factories: {web: 1}}\n",
      "limits: { parallelRuns: 5,factories: {web: 1}}\n",
    ],
    [
      "a file in braces",
      '{"actor": "Sam"}\n',
      '{ limits: { parallelRuns: 5 },"actor": "Sam"}\n',
    ],
    [
      "Windows line ends",
      "actor: Sam\r\n",
      "actor: Sam\r\nlimits:\r\n  parallelRuns: 5\r\n",
    ],
  ])("adds the number to %s", (_, before, after) => {
    expect(runs(before)).toBe(after);
  });

  it.each([
    ["an alias", "x: &n 2\nlimits:\n  parallelRuns: *n\n"],
    ["a number other places take", "limits:\n  parallelRuns: &n 2\nx: *n\n"],
    ["a file that is no YAML", "limits: [\n"],
    ["a file that ends itself", "actor: Sam\n...\n"],
  ])("refuses %s rather than change more than the number", (_, text) => {
    expect(runs(text)).toBeUndefined();
  });
});

describe("where a factory is read from", () => {
  const SHOP = '    path: "/srv/web"   # beside the shop\n';
  const ON_MAIN = WRITTEN.replace(
    SHOP,
    `${SHOP}    source:\n      branch: origin/main\n`,
  );

  it("adds a branch after the factory's path, and takes it out again", () => {
    expect(source(WRITTEN, 0, "origin/main")).toBe(ON_MAIN);
    expect(source(ON_MAIN, 0)).toBe(WRITTEN);
  });

  it("changes a branch for another", () => {
    expect(source(ON_MAIN, 0, "next")).toBe(
      ON_MAIN.replace("origin/main", "next"),
    );
  });

  it("does the same in an entry written in braces", () => {
    const added = WRITTEN.replace(
      "path: /srv/api }",
      "path: /srv/api, source: { branch: main } }",
    );
    expect(source(WRITTEN, 1, "main")).toBe(added);
    expect(source(added, 1)).toBe(WRITTEN);
  });

  it("quotes a branch that YAML would read as something else", () => {
    expect(source(WRITTEN, 1, "true")).toContain('{ branch: "true" }');
    expect(source(WRITTEN, 1, "a,b")).toContain('{ branch: "a,b" }');
  });

  it("keeps the comments that stand among the lines it takes out", () => {
    const text = `factories:
  - source:
      # released work only
      branch: main # moves weekly
    # its id
    id: web-1
    name: web
    path: /srv/web`;
    expect(source(text, 0)).toBe(`factories:
  - 
      # released work only
    # its id
    id: web-1
    name: web
    path: /srv/web`);
  });

  it("works on a file with Windows line ends, and one that ends without a line end", () => {
    const windows = WRITTEN.replaceAll("\n", "\r\n");
    const added = source(windows, 0, "main");
    expect(added).not.toMatch(/[^\r]\n/);
    expect(source(added ?? "", 0)).toBe(windows);
    const open = "factories:\n  - id: a\n    name: a\n    path: /a";
    expect(source(open, 0, "main")).toBe(
      `${open}\n    source:\n      branch: main`,
    );
  });
});

describe("updateConfig", () => {
  const homeOf = (text: string) => {
    const home = temp("home");
    const file = join(home, "config.yaml");
    writeFileSync(file, text);
    return { env: { OFS_HOME: home }, text: () => readFileSync(file, "utf8") };
  };

  it("keeps the file around one changed setting, which the next reader sees", () => {
    const home = homeOf(WRITTEN);
    updateConfig(home.env, (config) => {
      config.limits.parallelRuns = 7;
    });
    expect(home.text()).toBe(
      WRITTEN.replace("parallelRuns: 2 ", "parallelRuns: 7 "),
    );
    expect(readConfig(home.env).limits.parallelRuns).toBe(7);
  });

  it("writes nothing for a change of nothing", () => {
    const home = homeOf(WRITTEN);
    updateConfig(home.env, (config) => {
      config.limits.parallelRuns = 2;
    });
    expect(home.text()).toBe(WRITTEN);
  });

  it("refuses a file it cannot change in place, and leaves it", () => {
    const text = "limits: &l { parallelRuns: 2 }\ncheckouts: {}\n";
    const aliased = `${text}roles:\n  one: &r { adapter: a, model: m }\n  two: *r\n`;
    const fine = homeOf(aliased);
    updateConfig(fine.env, (config) => {
      config.limits.parallelRuns = 3;
    });
    expect(fine.text()).toBe(aliased.replace("Runs: 2", "Runs: 3"));
    const home = homeOf("checkouts: {}\n...\n");
    expect(() =>
      updateConfig(home.env, (config) => {
        config.limits.parallelRuns = 3;
      }),
    ).toThrow(/change it by hand/);
    expect(home.text()).toBe("checkouts: {}\n...\n");
  });
});
