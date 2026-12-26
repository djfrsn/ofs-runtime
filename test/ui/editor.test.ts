/**
 * The files of a task in the person's editor (`GET /api/task/<id>/editor` and `/editor/open`): which
 * can be opened, what the machine is handed, what is refused, and that no answer says where a file is.
 */
import { createHash } from "node:crypto";
import { realpathSync, rmSync, writeFileSync } from "node:fs";
import { join, sep } from "node:path";
import { describe, expect, it } from "vitest";
import { tokenAccess } from "../../src/app/server/access.js";
import { openAddress } from "../../src/proof/open.js";
import type { TaskEditorResponse } from "../../src/ui/server/api/editor-types.js";
import {
  changed,
  found,
  prepared,
  shown,
  useEditorHome,
} from "./editor-home.js";
import { http } from "./helpers.js";
import {
  FIRST,
  forge,
  OPENED,
  pulled,
  PULL_URL,
  pushed,
  type PullHome,
} from "./pull-home.js";

const editorHome = useEditorHome();

type Asked = Parameters<typeof http>[2];

async function filesOf(home: PullHome, asked?: Asked) {
  const reply = await http(home.port, `/api/task/${home.task}/editor`, asked);
  expect(reply.status, reply.body).toBe(200);
  // The rule of `no-paths.test.ts`, for a home with files to open.
  expect(reply.body).not.toContain(home.dir);
  const { files }: TaskEditorResponse = JSON.parse(reply.body);
  return files;
}

const open = (home: PullHome, file: string, line?: string, asked?: Asked) =>
  http(
    home.port,
    `/api/task/${home.task}/editor/open?${new URLSearchParams({ file, ...(line !== undefined && { line }) })}`,
    asked,
  );

/** The address VS Code has for a file of the workspace. */
const vscode = (home: PullHome, ...names: string[]) => {
  const path = [realpathSync(home.workspace), ...names]
    .join(sep)
    .split(sep)
    .map(encodeURIComponent)
    .join("/");
  return `vscode://file${path.startsWith("/") ? "" : "/"}${path}`;
};

const anchor = (file: string) =>
  `${PULL_URL}/files#diff-${createHash("sha256").update(file).digest("hex")}`;

const REMOVED = "The task's workspace was removed.";
const MISSING = "The task's workspace has no such file now.";
const OUTSIDE = "This name leads outside the task's workspace.";

describe("a file of the task's workspace", () => {
  it("is handed to VS Code by its place in the worktree, at the line of the finding, and the answer is empty", async () => {
    const home = await editorHome(
      [
        prepared("storefront"),
        changed(["src/a b#1.ts"]),
        found(["docs/x.md", 7]),
      ],
      { files: ["storefront/src/a b#1.ts", "storefront/docs/x.md"] },
    );
    expect(await filesOf(home)).toEqual([
      { file: "src/a b#1.ts" },
      { file: "docs/x.md" },
    ]);
    // To ask which can be opened opens none.
    expect(home.opened).toEqual([]);
    const atLine = await open(home, "docs/x.md", "7");
    const whole = await open(home, "src/a b#1.ts");
    for (const reply of [atLine, whole]) {
      expect([reply.status, reply.body]).toEqual([204, ""]);
      expect(JSON.stringify(reply.headers)).not.toContain(home.dir);
      expect(reply.headers["content-security-policy"]).toBeDefined();
    }
    expect(home.opened).toEqual([
      `${vscode(home, "storefront", "docs", "x.md")}:7`,
      vscode(home, "storefront", "src", "a b#1.ts"),
    ]);
  });

  it("is one a review names as the place that shows a criterion, at its line, though the task never changed it", async () => {
    const home = await editorHome(
      [
        prepared("storefront"),
        shown(
          { file: "test/a.test.ts", line: 8 },
          { file: "gone.ts", line: 2 },
        ),
      ],
      { files: ["storefront/test/a.test.ts", "storefront/other.ts"] },
    );
    expect(await filesOf(home)).toEqual([
      { file: "test/a.test.ts" },
      { file: "gone.ts", why: MISSING },
    ]);
    expect((await open(home, "test/a.test.ts", "8")).status).toBe(204);
    expect((await open(home, "other.ts", "1")).status).toBe(403);
    expect(home.opened).toEqual([
      `${vscode(home, "storefront", "test", "a.test.ts")}:8`,
    ]);
  });

  it("is looked for in the workspace itself for a task without a repository", async () => {
    const home = await editorHome([found(["notes.md", 0])], {
      files: ["notes.md"],
    });
    expect((await open(home, "notes.md", "0")).status).toBe(204);
    expect(home.opened).toEqual([vscode(home, "notes.md")]);
  });

  it("is of the repository its commit names, and a finding that two repositories could mean opens neither", async () => {
    const home = await editorHome(
      [
        prepared("storefront", "docs"),
        changed(["README.md"], "docs"),
        found(["a.ts", 1]),
      ],
      {
        files: [
          "storefront/README.md",
          "docs/README.md",
          "storefront/a.ts",
          "docs/a.ts",
        ],
      },
    );
    expect(await filesOf(home)).toEqual([
      { file: "README.md" },
      {
        file: "a.ts",
        why: "More than one repository of the task has a file of this name.",
      },
    ]);
    await open(home, "README.md");
    expect((await open(home, "a.ts", "1")).status).toBe(409);
    expect(home.opened).toEqual([vscode(home, "docs", "README.md")]);
  });

  it("is one only the forge lists, once the page had the forge read", async () => {
    const home = await editorHome([prepared("storefront"), ...OPENED], {
      files: ["storefront/far.ts"],
      replies: [forge({ files: [["far.ts", 1, 0]] })],
    });
    expect(await filesOf(home)).toEqual([]);
    expect(home.gh.calls()).toEqual([]);
    await home.ask();
    expect(await filesOf(home)).toEqual([{ file: "far.ts" }]);
    expect((await open(home, "far.ts")).status).toBe(204);
  });
});

describe("a name that is refused", () => {
  it("is one that leads outside the workspace: by its steps, from the root, or by a link", async () => {
    const outside = ["../../secret.txt", "../../../secret.txt"];
    const home = await editorHome(
      [
        prepared("storefront"),
        changed(["link.txt", "folder/secret.txt"]),
        found(...outside.map((file): [string, number] => [file, 1])),
      ],
      {
        files: ["storefront/a.ts"],
        links: [
          ["storefront/link.txt", "../../secret.txt"],
          ["storefront/folder", "../.."],
        ],
      },
    );
    // It is there: what refuses it is its place.
    writeFileSync(join(home.workspace, "../secret.txt"), "not of the task");
    const absolute = join(home.workspace, "storefront/a.ts");
    await home.write([found([absolute, 1])]);
    const names = ["link.txt", "folder/secret.txt", ...outside, absolute];
    for (const file of names) {
      const reply = await open(home, file, "1");
      expect([file, reply.status]).toEqual([file, 403]);
      expect(JSON.parse(reply.body)).toEqual({ error: OUTSIDE });
    }
    expect(home.opened).toEqual([]);
  });

  it("is one the task's records do not have, also when the workspace does", async () => {
    const home = await editorHome([prepared("storefront"), changed(["a.ts"])], {
      files: ["storefront/a.ts", "storefront/.env"],
    });
    for (const file of [".env", "../storefront/a.ts", "/etc/passwd", ""])
      expect((await open(home, file)).status, file).toBe(403);
    expect((await open(home, "a.ts", "1;x")).status).toBe(400);
    expect(home.opened).toEqual([]);
  });

  it("is any that a page of another site asks for", async () => {
    const home = await editorHome([changed(["a.ts"], ".")], {
      files: ["a.ts"],
    });
    const headers = { "Sec-Fetch-Site": "cross-site" };
    expect((await open(home, "a.ts", "1", { headers })).status).toBe(403);
    expect(home.opened).toEqual([]);
  });
});

describe("a file that cannot be opened", () => {
  it("says that the workspace was removed, or that the file is gone from it", async () => {
    const home = await editorHome(
      [prepared("storefront"), changed(["a.ts", "gone.ts"])],
      { files: ["storefront/a.ts"] },
    );
    expect(await filesOf(home)).toEqual([
      { file: "a.ts" },
      { file: "gone.ts", why: MISSING },
    ]);
    // As `ofs clean` leaves it: the worktree is gone and its folder is not. Then without that too.
    for (const gone of [join(home.workspace, "storefront"), home.workspace]) {
      rmSync(gone, { recursive: true });
      expect(await filesOf(home)).toEqual([
        { file: "a.ts", why: REMOVED },
        { file: "gone.ts", why: REMOVED },
      ]);
    }
    const reply = await open(home, "a.ts");
    expect([reply.status, JSON.parse(reply.body)]).toEqual([
      409,
      { error: REMOVED },
    ]);
    expect(home.opened).toEqual([]);
  });

  it("has its place among the changes of the pull request, when it was pushed", async () => {
    const home = await editorHome([
      changed(["a.ts"]),
      pushed(FIRST),
      pulled(FIRST),
      changed(["later.ts"]),
      found(["never-changed.ts", 3]),
    ]);
    expect(await filesOf(home)).toEqual([
      { file: "a.ts", why: REMOVED, forge: anchor("a.ts") },
      { file: "later.ts", why: REMOVED },
      { file: "never-changed.ts", why: REMOVED },
    ]);
  });

  it("is every file of a control room other machines reach", async () => {
    const token = "a-made-up-token";
    const digest = createHash("sha256").update(token).digest();
    // 127.0.0.1 as an IPv6 address: not one of this machine's own names to the server, and no network.
    // Spelled as a URL spells it: the HTTP adapter refuses another spelling (`127.1`) on a port from
    // 60000 on, and the port here is any free one.
    const host = "::ffff:7f00:1";
    const home = await editorHome([changed(["a.ts"], ".")], {
      files: ["a.ts"],
      server: { host, access: tokenAccess(digest) },
    });
    const asked = {
      host: `[${host}]:${home.port}`,
      headers: { Authorization: `Bearer ${token}` },
    };
    const why = expect.stringContaining("runs on another machine");
    expect(await filesOf(home, asked)).toEqual([{ file: "a.ts", why }]);
    const reply = await open(home, "a.ts", "1", asked);
    expect([reply.status, JSON.parse(reply.body)]).toEqual([
      403,
      { error: why },
    ]);
    expect(home.opened).toEqual([]);
  });

  it("is every file where OFS_NO_OPEN=1, and says so when the machine does not take it", async () => {
    const files = { files: ["a.ts"] };
    const off = await editorHome([changed(["a.ts"], ".")], {
      ...files,
      env: { OFS_NO_OPEN: "1" },
    });
    expect((await filesOf(off))[0]?.why).toContain("OFS_NO_OPEN=1");
    expect((await open(off, "a.ts")).status).toBe(403);
    const without = await editorHome([changed(["a.ts"], ".")], {
      ...files,
      server: { openAddress: async () => false },
    });
    const reply = await open(without, "a.ts");
    expect(reply.status).toBe(502);
    expect(reply.body).toContain("could not open VS Code");
  });
});

/** A program in the place of the machine's opener: it ends as it is told, and opens nothing. */
const ends = (code: number) => ({
  command: process.execPath,
  args: (address: string) => [
    "-e",
    `process.exit(process.argv[1] === "vscode://file/a" ? ${code} : 9)`,
    address,
  ],
});

const asked = (opener: ReturnType<typeof ends>, env = process.env) =>
  openAddress("vscode://file/a", env, opener);

describe("the machine's opener", () => {
  it("worked when it ended without an error, and not when it failed or is not there", async () => {
    expect(await asked(ends(0))).toBe(true);
    expect(await asked(ends(1))).toBe(false);
    expect(await asked({ ...ends(0), command: "no-such-opener" })).toBe(false);
    expect(await asked(ends(0), { OFS_NO_OPEN: "1" })).toBe(false);
  });
});
