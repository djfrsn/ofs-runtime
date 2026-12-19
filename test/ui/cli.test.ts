/**
 * `ofs ui`: prints the address, serves until stopped, and exits 2 naming `--port` on a busy or
 * bad port. Opening the browser is left out here (OFS_NO_OPEN=1; `proof/open.ts` has its tests).
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runCli } from "../../src/cli/program.js";
import { benchPaths } from "../../src/measure/paths.js";
import { http } from "./helpers.js";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function scratchEnv(): NodeJS.ProcessEnv {
  const dir = mkdtempSync(join(tmpdir(), "ofs-ui-cli-"));
  dirs.push(dir);
  return { ...process.env, OFS_HOME: join(dir, "home"), OFS_NO_OPEN: "1" };
}

async function ui(
  args: string[],
  env: NodeJS.ProcessEnv,
  whileRunning?: (url: string) => Promise<void>,
) {
  let out = "";
  let err = "";
  const done = runCli(
    ["ui", ...args],
    { stdout: (t) => void (out += t), stderr: (t) => void (err += t) },
    { env },
  );
  if (whileRunning) {
    const deadline = Date.now() + 5000;
    while (!/http:\/\/127\.0\.0\.1:\d+\//.test(out) && Date.now() < deadline)
      await new Promise((r) => setTimeout(r, 20));
    const url = /http:\/\/127\.0\.0\.1:\d+\//.exec(out)?.[0];
    try {
      if (url) await whileRunning(url);
    } finally {
      // What Ctrl-C does: the command's own signal handler stops the server.
      process.emit("SIGTERM", "SIGTERM");
    }
  }
  const code = await done;
  return { code, out, err };
}

describe("ofs ui", () => {
  it("prints the address, serves the page, and stops cleanly", async () => {
    const result = await ui(
      ["--port", "0", "--no-open"],
      scratchEnv(),
      async (url) => {
        const port = Number(new URL(url).port);
        expect((await http(port, "/api/overview")).status).toBe(200);
      },
    );
    expect(result.code).toBe(0);
    expect(result.out).toMatch(
      /^ofs control room: http:\/\/127\.0\.0\.1:\d+\/\n {2}read-only; Ctrl-C stops it\n/,
    );
    expect(result.out).toContain("control room stopped");
  });

  it("exits 2 naming --port when the port is taken", async () => {
    const blocker = createServer();
    await new Promise<void>((r) => blocker.listen(0, "127.0.0.1", r));
    const address = blocker.address();
    // Listening on 127.0.0.1, the address is a TCP one, never the path of a pipe.
    if (!(address instanceof Object)) throw new Error("not listening");
    const port = address.port;
    try {
      const result = await ui(["--port", String(port)], scratchEnv());
      expect(result.code).toBe(2);
      expect(result.err).toContain(`port ${port} on 127.0.0.1 is in use`);
      expect(result.err).toContain("--port");
    } finally {
      blocker.close();
    }
  });

  it("exits 2 on a port that is not a number from 0 to 65535", async () => {
    for (const bad of ["abc", "70000", "-1"]) {
      const result = await ui(["--port", bad], scratchEnv());
      expect(result.code, bad).toBe(2);
      expect(result.err, bad).toMatch(/--port|option/);
    }
  });
});

describe("ofs ui --theme and --legacy-page", () => {
  function scratchDir(): string {
    const dir = mkdtempSync(join(tmpdir(), "ofs-ui-theme-"));
    dirs.push(dir);
    return dir;
  }

  it("serves the theme file at /theme.css and the themes with it as the default", async () => {
    const theme = join(scratchDir(), "mine.css");
    writeFileSync(theme, "/* theme: Mine */\n:root { --ofs-radius-md: 0; }\n");
    const result = await ui(
      ["--port", "0", "--theme", theme, "--legacy-page"],
      scratchEnv(),
      async (url) => {
        const port = Number(new URL(url).port);
        const css = await http(port, "/theme.css");
        expect(css.status).toBe(200);
        expect(css.body).toContain("--ofs-radius-md: 0");
        const themes = await http(port, "/api/themes");
        expect(JSON.parse(themes.body)).toMatchObject({ default: "custom" });
      },
    );
    expect(result.code).toBe(0);
  });

  it("serves the old page's folder with --legacy-page and the new page's without", async () => {
    // Under vitest the folders are next to the server's source: src/ui/web holds the old page's
    // static/ files; src/ui/app does not exist.
    const status = async (args: string[]) => {
      let code = 0;
      await ui(["--port", "0", ...args], scratchEnv(), async (url) => {
        code = (await http(Number(new URL(url).port), "/static/app.css"))
          .status;
      });
      return code;
    };
    expect(await status(["--legacy-page"])).toBe(200);
    expect(await status([])).toBe(404);
  });

  it("exits 2 with a message naming --theme when the file is missing, a folder or too large", async () => {
    const dir = scratchDir();
    const big = join(dir, "big.css");
    writeFileSync(big, "x".repeat(256 * 1024 + 1));
    const folder = join(dir, "folder.css");
    mkdirSync(folder);
    const cases: [string, string][] = [
      [join(dir, "missing.css"), "cannot be read"],
      [folder, "is not a regular file"],
      [big, "is larger than 256 KiB (262145 bytes)"],
    ];
    for (const [path, reason] of cases) {
      const result = await ui(["--port", "0", "--theme", path], scratchEnv());
      expect(result.code, path).toBe(2);
      expect(result.err, path).toBe(`error: --theme ${path}: ${reason}\n`);
      expect(result.out, path).toBe("");
    }
  });
});

describe("ofs bench resolves $OFS_HOME from the environment it is given", () => {
  it("puts the benchmark area under that home, not under process.env", () => {
    const env = { OFS_HOME: join(tmpdir(), "some-other-home") };
    const paths = benchPaths({ name: "f", root: join(tmpdir(), "f") }, env);
    expect(
      paths.dir.startsWith(join(tmpdir(), "some-other-home", "factories")),
    ).toBe(true);
    expect(paths.dir.endsWith("bench")).toBe(true);
  });
});
