/**
 * What a theme file of `ofs ui --next` may hold: colour tokens with a colour, under the custom
 * theme's selector. Everything else is refused with its line, at `/theme.css` too, because the
 * file is read again for each request.
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { startAppServer } from "../../src/app/server/server.js";
import { themeProblem } from "../../src/app/server/theme.js";
import { ReadHome } from "../../src/runtime/read.js";
import { http } from "../ui/helpers.js";

const root = mkdtempSync(join(tmpdir(), "ofs-app-theme-"));
afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

const GOOD = `/* theme: Teal */
:root[data-theme="custom"] {
  --ofs-accent: light-dark(#0f766e, #2DD4BF); /* links; { and } */
  --ofs-surface-card:
    #fff
}

:root[data-theme="custom"]{--ofs-heat-1:#f6f3fa;;}
`;

/** The rule with `line` as its second line. */
const withLine = (line: string) =>
  `:root[data-theme="custom"] {\n  ${line}\n}\n`;

describe("a theme file", () => {
  it("may set colour tokens, in any number of rules, with comments", () => {
    expect(themeProblem(GOOD)).toBeUndefined();
    expect(themeProblem("")).toBeUndefined();
    expect(themeProblem("/* only a comment */\n")).toBeUndefined();
  });

  it.each([
    ["--ofs-radius-md: 0;", "--ofs-radius-md is not a colour token"],
    ["--ofs-grey-0: #ffffff;", "--ofs-grey-0 is not a colour token"],
    ["--ofs-text-body-size: 2rem;", "--ofs-text-body-size is not"],
    ["background: #ffffff;", "background is not a colour token"],
    ["--ofs-accent: 12px;", "--ofs-accent needs a colour"],
    ["--ofs-accent: ;", "--ofs-accent needs a colour"],
    ["--ofs-accent: #1c68f780;", "--ofs-accent needs a colour"],
    ["--ofs-accent: var(--ofs-ink-900);", "--ofs-accent needs a colour"],
    ["--ofs-accent: #1c68f7 !important;", "--ofs-accent needs a colour"],
    ["--ofs-accent: light-dark(#fff);", "--ofs-accent needs a colour"],
    ["--ofs-accent: url(//a.example/x);", "--ofs-accent needs a colour"],
    ["--ofs-accent", "is not a colour token with a colour"],
    ["a { color: red; }", "is not a colour token with a colour"],
  ])("is refused with the line of %s", (line, reason) => {
    expect(themeProblem(withLine(line))).toMatch(/^line 2: /);
    expect(themeProblem(withLine(line))).toContain(reason);
  });

  it.each([
    [":root { --ofs-accent: #fff; }", 1],
    [`${withLine("--ofs-accent: #fff;")}@import "x.css";`, 4],
    [`${withLine("--ofs-accent: #fff;")}\nbody { margin: 0; }`, 5],
    ['\n:root[data-theme="custom"] {\n  --ofs-accent: #fff;\n', 2],
    ["/* one\ntwo */\n/* never closed", 3],
    [':root[data-theme="custom/* "]{} */"]{ }', 1],
  ])("is refused for text outside such a rule: %s", (css, line) => {
    expect(themeProblem(css)).toBe(
      `line ${line}: only rules of the form :root[data-theme="custom"] { … } may stand here`,
    );
  });

  it("counts lines through comments, and shortens a long value", () => {
    const css = withLine(
      `/* a\n b */ --ofs-accent: #fff;\n --ofs-ink-900: ${"x".repeat(200)};`,
    );
    expect(themeProblem(css)).toMatch(/^line 4: --ofs-ink-900 .*…"$/);
  });
});

describe("/theme.css of ofs ui --next", () => {
  it("serves a good file, and answers 500 with the line once an edit breaks it", async () => {
    const themeFile = join(root, "mine.css");
    writeFileSync(themeFile, GOOD);
    const home = new ReadHome({
      env: { ...process.env, OFS_HOME: join(root, "home") },
    });
    const server = await startAppServer({ home, port: 0, themeFile });
    try {
      const good = await http(server.port, "/theme.css");
      expect([good.status, good.body]).toEqual([200, GOOD]);
      writeFileSync(themeFile, withLine("--ofs-size-topbar: 0;"));
      const broken = await http(server.port, "/theme.css");
      expect(broken.status).toBe(500);
      expect(JSON.parse(broken.body)).toEqual({
        error:
          "the theme file line 2: --ofs-size-topbar is not a colour token; a theme sets colours only",
      });
      writeFileSync(themeFile, GOOD);
      expect((await http(server.port, "/theme.css")).status).toBe(200);
    } finally {
      await server.close();
      home.close();
    }
  });
});
