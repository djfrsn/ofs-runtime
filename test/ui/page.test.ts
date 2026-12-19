/**
 * The page the control room serves: the new page at `/` from its build folder, the old page when
 * asked, the asset names it accepts, a person's own theme at `/theme.css` (read on every request,
 * refused when too large or not a file), `/api/themes`, and that no request reads any other path.
 */
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ReadHome } from "../../src/runtime/read.js";
import { pageRoot, startUiServer } from "../../src/ui/server/server.js";
import {
  BUILT_IN_THEME_IDS,
  THEME_MAX_BYTES,
  themeLabel,
} from "../../src/ui/server/theme.js";
import type { ThemesResponse } from "../../src/ui/web/api-types.js";
import {
  http,
  json,
  makeFixture,
  type Fixture,
  type Reply,
  STATIC_ROOT,
} from "./helpers.js";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

/** What a Vite build of the new page looks like: hashed, lower-case names under `assets/`. */
const NEW_INDEX = `<!doctype html>
<html lang="en"><head><title>new page</title>
<script type="module" crossorigin src="/assets/app-0f3a9c.js"></script>
<link rel="stylesheet" crossorigin href="/assets/app-7b21de.css">
<link rel="stylesheet" href="/theme.css">
</head><body><div id="root"></div></body></html>
`;

const THEME = `/* theme: Square amber */
:root[data-theme="custom"] { --ofs-radius-md: 0; --ofs-accent: #c2410c; }
`;

let fixture: Fixture;
let scratch: string;
let appRoot: string;
let themeFile: string;
let secret: string;
let home: ReadHome;

beforeAll(async () => {
  fixture = await makeFixture();
  scratch = mkdtempSync(join(tmpdir(), "ofs-ui-page-"));
  appRoot = join(scratch, "app");
  mkdirSync(join(appRoot, "assets"), { recursive: true });
  writeFileSync(join(appRoot, "index.html"), NEW_INDEX);
  writeFileSync(join(appRoot, "assets", "app-0f3a9c.js"), "export {};\n");
  writeFileSync(join(appRoot, "assets", "app-7b21de.css"), "body{}\n");
  // A file the default Vite names would produce: upper case in the hash. It must never be served.
  writeFileSync(join(appRoot, "assets", "index-CYER4ltS.js"), "export {};\n");
  writeFileSync(join(appRoot, "assets", "app_x.js"), "export {};\n");
  writeFileSync(join(appRoot, "assets", "app.min.js"), "export {};\n");
  themeFile = join(scratch, "mine.css");
  writeFileSync(themeFile, THEME);
  secret = join(scratch, "secret.css");
  writeFileSync(secret, "/* secret */ body { color: red; }\n");
  home = new ReadHome({ env: fixture.env });
}, 60_000);

afterAll(() => {
  home?.close();
  if (scratch) rmSync(scratch, { recursive: true, force: true });
  fixture?.cleanup();
});

async function withServer(
  options: { webRoot: string; themeFile?: string },
  body: (port: number) => Promise<void>,
): Promise<void> {
  const server = await startUiServer({ home, port: 0, ...options });
  try {
    await body(server.port);
  } finally {
    await server.close();
  }
}

function expectPolicy(r: Reply, what: string): void {
  const csp = String(r.headers["content-security-policy"]);
  expect(csp, what).toContain("default-src 'self'");
  expect(csp, what).toContain("script-src 'self'");
  expect(csp, what).toContain("style-src 'self'");
  expect(csp, what).toContain("frame-ancestors 'none'");
  expect(csp, what).not.toContain("unsafe-inline");
  expect(r.headers["x-content-type-options"], what).toBe("nosniff");
  expect(r.headers["cache-control"], what).toBe("no-store");
  expect(r.headers["referrer-policy"], what).toBe("no-referrer");
  expect(
    Object.keys(r.headers).filter((h) => h.startsWith("access-control-")),
    what,
  ).toEqual([]);
}

describe("the page", () => {
  it("serves the new page at / with the policy, and its hashed files", async () => {
    await withServer({ webRoot: appRoot }, async (port) => {
      const page = await http(port, "/");
      expect(page.status).toBe(200);
      expect(page.headers["content-type"]).toBe("text/html; charset=utf-8");
      expect(page.body).toBe(NEW_INDEX);
      expectPolicy(page, "/");
      const script = await http(port, "/assets/app-0f3a9c.js");
      expect(script.status).toBe(200);
      expect(script.headers["content-type"]).toBe(
        "text/javascript; charset=utf-8",
      );
      expectPolicy(script, "script");
      const style = await http(port, "/assets/app-7b21de.css");
      expect(style.headers["content-type"]).toBe("text/css; charset=utf-8");
    });
  });

  it("refuses an asset name outside the pattern, even when the file exists", async () => {
    await withServer({ webRoot: appRoot }, async (port) => {
      for (const path of [
        "/assets/index-CYER4ltS.js",
        "/assets/app_x.js",
        "/assets/app.min.js",
        "/assets/app-0f3a9c.JS",
        "/assets/app-0f3a9c.js.map",
        "/index.html",
        "/a/b/c/d/e.js",
      ]) {
        const r = await http(port, path);
        expect(r.status, path).toBe(404);
        expectPolicy(r, path);
      }
    });
  });

  it("serves the old page when asked (ofs ui --legacy-page)", async () => {
    await withServer({ webRoot: STATIC_ROOT }, async (port) => {
      const page = await http(port, "/");
      expect(page.status).toBe(200);
      expect(page.body).toBe(
        readFileSync(join(STATIC_ROOT, "index.html"), "utf8"),
      );
      expect(page.body).not.toBe(NEW_INDEX);
      expect((await http(port, "/app.css")).status).toBe(200);
    });
  });

  it("finds the new page in dist/ui/app and the old one in dist/ui/web, next to the server", () => {
    expect(pageRoot(false)).toBe(join(ROOT, "src/ui/app"));
    expect(pageRoot(true)).toBe(join(ROOT, "src/ui/web"));
  });
});

describe("a person's own theme", () => {
  it("is an empty stylesheet at /theme.css when none was given", async () => {
    await withServer({ webRoot: appRoot }, async (port) => {
      const r = await http(port, "/theme.css");
      expect(r.status).toBe(200);
      expect(r.headers["content-type"]).toBe("text/css; charset=utf-8");
      expect(r.headers["content-length"]).toBe("0");
      expect(r.body).toBe("");
      expectPolicy(r, "/theme.css");
    });
  });

  it("serves the file at /theme.css with nosniff and no-store, and an edit without a restart", async () => {
    const file = join(scratch, "edited.css");
    writeFileSync(file, THEME);
    await withServer({ webRoot: appRoot, themeFile: file }, async (port) => {
      const first = await http(port, "/theme.css");
      expect(first.status).toBe(200);
      expect(first.headers["content-type"]).toBe("text/css; charset=utf-8");
      expect(first.body).toBe(THEME);
      expectPolicy(first, "/theme.css");
      // A query names no file: the route serves the one from the command line.
      const asked = await http(port, `/theme.css?path=${secret}`);
      expect(asked.body).toBe(THEME);
      const edited = `${THEME}:root { --ofs-radius-lg: 0; }\n`;
      writeFileSync(file, edited);
      expect((await http(port, "/theme.css")).body).toBe(edited);
    });
  });

  it("refuses a file that grew over 256 KiB, one that is gone and one that is not a file, naming no path", async () => {
    const file = join(scratch, "growing.css");
    writeFileSync(file, THEME);
    await withServer({ webRoot: appRoot, themeFile: file }, async (port) => {
      writeFileSync(file, `/*${"x".repeat(THEME_MAX_BYTES)}*/`);
      const big = await http(port, "/theme.css");
      expect(big.status).toBe(500);
      expect(big.headers["content-type"]).toBe(
        "application/json; charset=utf-8",
      );
      expect(big.body).toContain("larger than 256 KiB");
      expectPolicy(big, "oversized");
      writeFileSync(file, `/*${"x".repeat(THEME_MAX_BYTES - 4)}*/`);
      expect((await http(port, "/theme.css")).status).toBe(200);
      rmSync(file);
      const gone = await http(port, "/theme.css");
      expect(gone.status).toBe(500);
      expect(gone.body).toContain("cannot be read");
      mkdirSync(file);
      const folder = await http(port, "/theme.css");
      expect(folder.status).toBe(500);
      expect(folder.body).toContain("not a regular file");
      for (const r of [big, gone, folder]) {
        expect(r.body).not.toContain(scratch);
        expect(r.body).not.toContain("growing.css");
      }
      // The switcher still offers it, under the default label.
      const themes = await json<ThemesResponse>(port, "/api/themes");
      expect(themes.themes.at(-1)).toEqual({ id: "custom", label: "Custom" });
    });
  });

  // chmod cannot take read access away on Windows, so there the file stays readable.
  it.skipIf(process.platform === "win32")(
    "refuses a file the server cannot read (POSIX only: Windows ignores chmod's read bits)",
    async () => {
      if (process.getuid?.() === 0) return; // root reads any file.
      const file = join(scratch, "locked.css");
      writeFileSync(file, THEME);
      await withServer({ webRoot: appRoot, themeFile: file }, async (port) => {
        chmodSync(file, 0o000);
        try {
          const r = await http(port, "/theme.css");
          expect(r.status).toBe(500);
          expect(r.body).toContain("cannot be read");
        } finally {
          chmodSync(file, 0o600);
        }
      });
    },
  );
});

describe("/api/themes", () => {
  it("lists the built-in themes with the default first when no theme was given", async () => {
    await withServer({ webRoot: appRoot }, async (port) => {
      const r = await http(port, "/api/themes");
      expectPolicy(r, "/api/themes");
      const body = await json<ThemesResponse>(port, "/api/themes");
      expect(body).toEqual({
        themes: [
          { id: "default", label: "Default" },
          { id: "terminal", label: "Terminal" },
          { id: "soft", label: "Soft" },
        ],
        default: "default",
      });
    });
  });

  it("adds the person's theme, labelled by its first line, as the default", async () => {
    await withServer({ webRoot: appRoot, themeFile }, async (port) => {
      const body = await json<ThemesResponse>(port, "/api/themes");
      expect(body.default).toBe("custom");
      expect(body.themes.map((t) => t.id)).toEqual([
        "default",
        "terminal",
        "soft",
        "custom",
      ]);
      expect(body.themes.at(-1)).toEqual({
        id: "custom",
        label: "Square amber",
      });
    });
  });

  it("reads the label from a comment on the first line only, at most 40 characters", () => {
    expect(themeLabel("/* theme: Mine */\n")).toBe("Mine");
    expect(themeLabel("/*theme:Mine*/")).toBe("Mine");
    expect(themeLabel(":root {}\n/* theme: Late */")).toBe("Custom");
    expect(themeLabel("/* a theme: no */")).toBe("Custom");
    expect(themeLabel("/* theme:   */")).toBe("Custom");
    expect(themeLabel(`/* theme: ${"x".repeat(41)} */`)).toBe("Custom");
    expect(themeLabel(`/* theme: ${"x".repeat(40)} */`)).toBe("x".repeat(40));
    expect(themeLabel("/* theme: two\nlines */")).toBe("Custom");
  });

  it("names the same built-in themes, with the same labels, as the page's own list", () => {
    const page = readFileSync(join(ROOT, "ui/src/theme/themes.ts"), "utf8");
    const listed = [
      ...page.matchAll(/id: "([a-z]+)",\s*label: "([^"]+)"/g),
    ].map((m) => [m[1], m[2]]);
    expect(listed.map(([id]) => id)).toEqual([...BUILT_IN_THEME_IDS]);
    expect(listed).toEqual([
      ["default", "Default"],
      ["terminal", "Terminal"],
      ["soft", "Soft"],
    ]);
  });
});

describe("no request reads another path", () => {
  it("answers 404 or 400 to every traversal attempt, on every route, and never with another file", async () => {
    await withServer({ webRoot: appRoot, themeFile }, async (port) => {
      const others = [
        readFileSync(secret, "utf8"),
        readFileSync(join(ROOT, "package.json"), "utf8"),
      ];
      for (const path of [
        "/../secret.css",
        "/%2e%2e/secret.css",
        "/..%2fsecret.css",
        "/assets/../../secret.css",
        "/assets/%2e%2e/%2e%2e/secret.css",
        "/theme.css/../secret.css",
        "/theme.css/..%2fsecret.css",
        "/theme.css%2f..%2fsecret.css",
        "/theme.css%00",
        "/theme.css/",
        "/theme.css.css",
        "/secret.css",
        "/mine.css",
        "/api/themes/../../secret.css",
        "/api/themes/..%2f..%2fsecret.css",
        "/api/themes/x",
        "/api/../../secret.css",
        "/api/live/../../package.json",
        "/api/task/..%2f..%2fpackage.json",
        "/api/blob/..%2f..%2f/package.json",
        "/favicon.ico/../package.json",
        "/./package.json",
        "/package.json",
      ]) {
        const r = await http(port, path);
        expect([400, 404], `${path}: ${r.status}`).toContain(r.status);
        for (const other of others) expect(r.body, path).not.toBe(other);
        expectPolicy(r, path);
      }
      // The one known exception: `//x` is read as a URL with host `x` and path `/`, so it is
      // the page itself (as before this route existed), never the file it names.
      const slashes = await http(port, "//package.json");
      expect(slashes.status).toBe(200);
      expect(slashes.body).toBe(NEW_INDEX);
    });
  });

  it("keeps the new routes read-only and on its own host", async () => {
    await withServer({ webRoot: appRoot, themeFile }, async (port) => {
      for (const path of ["/theme.css", "/api/themes"]) {
        for (const method of ["POST", "PUT", "DELETE"]) {
          const r = await http(port, path, { method });
          expect(r.status, `${method} ${path}`).toBe(405);
          expect(r.headers["allow"]).toBe("GET");
        }
        expect(
          (await http(port, path, { host: "evil.example" })).status,
          path,
        ).toBe(403);
      }
    });
  });
});
