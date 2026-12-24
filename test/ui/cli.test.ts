/**
 * `ofs ui`: prints the address, serves the control room until stopped (the page before it with
 * `--classic`), and exits 2 naming the option on a busy or bad port and on what it refuses. Opening the browser is left out here (OFS_NO_OPEN=1; `proof/open.ts` has its tests).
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
  return {
    ...process.env,
    OFS_HOME: join(dir, "home"),
    OFS_NO_OPEN: "1",
    // The person of these tests: the name of no user of the machine they run on.
    OFS_ACTOR: "sam",
  };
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
    // Waits for the line the server prints when it listens. The deadline only finds a server that
    // never starts; a loaded machine takes longer to start one, and waiting costs nothing.
    const deadline = Date.now() + 45_000;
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
        // A route only the control room's own server has.
        const session = await http(port, "/api/session");
        expect(JSON.parse(session.body)).toMatchObject({
          acts: { kind: "person", name: "sam" },
        });
      },
    );
    expect([result.code, result.err]).toEqual([0, ""]);
    expect(result.out).toMatch(
      /^ofs control room: http:\/\/127\.0\.0\.1:\d+\/\n {2}answers gates as sam; Ctrl-C stops it\n/,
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

describe("ofs ui --classic", () => {
  const classic = ["--classic", "--port", "0", "--no-open"];

  it("serves the page before, which only reads, and takes --read-only as it did", async () => {
    for (const args of [classic, [...classic, "--read-only"]]) {
      const result = await ui(args, scratchEnv(), async (url) => {
        const port = Number(new URL(url).port);
        expect((await http(port, "/api/overview")).status).toBe(200);
        expect((await http(port, "/api/session")).status).toBe(404);
        const act = await http(port, "/api/act/answer", { method: "POST" });
        expect(act.status).toBe(405);
      });
      expect([result.code, result.err]).toEqual([0, ""]);
      expect(result.out).toMatch(
        /^ofs control room \(classic\): http:\/\/127\.0\.0\.1:\d+\/\n {2}read-only; Ctrl-C stops it\n/,
      );
    }
  });

  it("refuses --next and --host, and starts nothing", async () => {
    for (const [args, message] of [
      [["--next"], "--classic and --next ask for two different pages"],
      [
        ["--host", "127.0.0.1"],
        "--host is not an option of ofs ui --classic, which listens only on this machine",
      ],
      [["--host", "0.0.0.0"], "--host is not an option of ofs ui --classic"],
    ] as const) {
      const result = await ui([...classic, ...args], scratchEnv());
      expect([result.code, result.out], args.join(" ")).toEqual([2, ""]);
      expect(result.err, args.join(" ")).toContain(`error: ${message}`);
    }
  });
});

describe("the options of ofs ui", () => {
  it("serves on loopback by any of its names, and takes --next as nothing", async () => {
    for (const more of [
      ["--next"],
      ["--host", "127.0.0.1"],
      ["--next", "--host", "localhost"],
    ]) {
      const result = await ui(
        ["--port", "0", "--no-open", ...more],
        scratchEnv(),
        async (url) => {
          const port = Number(new URL(url).port);
          expect((await http(port, "/api/overview")).status).toBe(200);
        },
      );
      expect(result.code).toBe(0);
      expect(result.out).toMatch(
        /^ofs control room: http:\/\/127\.0\.0\.1:\d+\/\n {2}answers gates as sam; Ctrl-C stops it\n/,
      );
    }
  });

  it("says as whom it answers gates, and with --read-only that it answers none", async () => {
    const plain = ["--port", "0", "--no-open"];
    const agent = { ...scratchEnv(), CLAUDECODE: "1", OFS_ACTOR: "" };
    for (const [args, env, line, session] of [
      [
        plain,
        agent,
        "answers no gate, may start tasks",
        { acts: { kind: "none" }, start: { may: true } },
      ],
      [
        plain,
        { ...agent, OFS_ACTOR: "foreman-bot" },
        "answers gates as foreman-bot (delegate)",
        { acts: { kind: "delegate", name: "foreman-bot" } },
      ],
      [
        [...plain, "--read-only"],
        scratchEnv(),
        "read-only",
        { acts: { kind: "none" }, start: { may: false } },
      ],
    ] as const) {
      const result = await ui([...args], env, async (url) => {
        const reply = await http(Number(new URL(url).port), "/api/session");
        expect(JSON.parse(reply.body)).toMatchObject(session);
      });
      expect(result.code, line).toBe(0);
      expect(result.out).toContain(`\n  ${line}; Ctrl-C stops it\n`);
    }
  });

  it("refuses any other address: serving on a network needs sign-in", async () => {
    for (const host of ["0.0.0.0", "::", "192.168.1.20", "example.com"]) {
      const result = await ui(
        ["--port", "0", "--no-open", "--host", host],
        scratchEnv(),
      );
      expect(result.code, host).toBe(2);
      expect(result.err, host).toContain(`--host ${host}`);
      expect(result.err, host).toContain(
        "ofs start --serve --host serves it on a network, behind an access token",
      );
      expect(result.out, host).toBe("");
    }
  });

  it("takes a theme of colours, and exits 2 with the line of anything else in it", async () => {
    const env = scratchEnv();
    const theme = join(dirs.at(-1) ?? "", "mine.css");
    const css = ':root[data-theme="custom"] {\n  --ofs-accent: #0f766e;\n}\n';
    writeFileSync(theme, css);
    const args = ["--port", "0", "--theme", theme];
    const taken = await ui(args, env, async (url) => {
      const served = await http(Number(new URL(url).port), "/theme.css");
      expect(served.body).toBe(css);
    });
    expect([taken.code, taken.err]).toEqual([0, ""]);

    writeFileSync(theme, css.replace("--ofs-accent: #0f766e", "color: red"));
    const refused = await ui(args, env);
    expect([refused.code, refused.out, refused.err]).toEqual([
      2,
      "",
      `error: --theme ${theme}: line 2: color is not a colour token; a theme sets colours only (ofs ui --classic takes any theme file)\n`,
    ]);

    rmSync(theme);
    const missing = await ui(args, env);
    expect([missing.code, missing.err]).toEqual([
      2,
      `error: --theme ${theme}: cannot be read\n`,
    ]);
  });
});

describe("ofs ui --classic --theme", () => {
  function scratchDir(): string {
    const dir = mkdtempSync(join(tmpdir(), "ofs-ui-theme-"));
    dirs.push(dir);
    return dir;
  }

  it("serves the theme file at /theme.css and the themes with it as the default", async () => {
    const theme = join(scratchDir(), "mine.css");
    writeFileSync(theme, "/* theme: Mine */\n:root { --ofs-radius-md: 0; }\n");
    const result = await ui(
      ["--classic", "--port", "0", "--theme", theme],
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
      // The control room says the same of such a file, without the hint about its text.
      for (const page of [["--classic"], []]) {
        const args = [...page, "--port", "0", "--theme", path];
        const result = await ui(args, scratchEnv());
        expect(result.code, path).toBe(2);
        expect(result.err, path).toBe(`error: --theme ${path}: ${reason}\n`);
        expect(result.out, path).toBe("");
      }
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
