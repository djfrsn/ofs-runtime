/**
 * `examples/document-factory` end to end with the scripted agent: the design stage writes one
 * self-contained HTML page and declares it in `x-ofs.documents`, so the runtime attaches it to the
 * task with that stage's commit. This asserts the event, the blob, the prompt section the next
 * stage was given, the two commands (`ofs show`, `ofs document`), and the headers the control room
 * serves the page under.
 */
import { cpSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { reply, type FakeRule } from "../../src/exec/fake-agent.js";
import { readTaskLog } from "../../src/exec/log.js";
import { Store } from "../../src/exec/store.js";
import type { OfsEvent } from "../../src/exec/events.js";
import { ReadHome } from "../../src/runtime/read.js";
import { startAppServer } from "../../src/app/server/server.js";
import { http } from "../ui/helpers.js";
import {
  cli,
  fakeDrivers,
  gitIn,
  makeRepo,
  present,
  taskIdFrom,
  useTemp,
  saysOf,
} from "./helpers.js";

const temp = useTemp();
const EXAMPLE = fileURLToPath(
  new URL("../../examples/document-factory", import.meta.url),
);

/** The design the scripted designer writes: a page a reader opens on its own. */
const DESIGN = [
  "<!doctype html>",
  '<html lang="en"><head><meta charset="utf-8">',
  "<title>Gift message field</title>",
  "<style>body { font-family: system-ui; }</style>",
  "<script>window.__ran = true;</script>",
  "</head><body>",
  "<h1>Gift message field</h1>",
  "<p>An optional note the buyer adds at checkout &mdash; never required.</p>",
  "<ul><li>At most 200 characters</li><li>Shown on the packing slip</li></ul>",
  '<p>It sits under the <a href="https://example.invalid/checkout">summary</a>.</p>',
  "</body></html>",
].join("\n");

/** The scripted agent: the designer writes the page, the implementer makes the change. */
const RULES: FakeRule[] = [
  {
    kind: "stage",
    stage: "design",
    reply: reply.done(
      { summary: "designed the gift message field" },
      { files: { "design.html": DESIGN } },
    ),
  },
  {
    kind: "stage",
    stage: "implement",
    reply: reply.done(
      { summary: "added the field" },
      { files: { "checkout.js": "// gift message\n" } },
    ),
  },
];

async function setup() {
  const home = temp("home");
  const factory = join(temp("factory"), "document-factory");
  cpSync(EXAMPLE, factory, { recursive: true });
  const repo = makeRepo(
    join(temp("app"), "app"),
    "git@github.com:example/demo-app.git",
  );
  gitIn(repo, "add", ".");
  const drivers = fakeDrivers(RULES);
  const registered = await cli(
    ["register", factory, "--checkout", `example/demo-app=${repo}`],
    { home },
  );
  expect(registered.code, registered.out + registered.err).toBe(0);
  return {
    home,
    factory,
    opts: { home, driverFactory: drivers.factory, cwd: repo },
  };
}

/** Reads something from the factory's state store and closes it again. */
function store<T>(home: string, factory: string, read: (store: Store) => T): T {
  const opened = Store.open(
    { name: "document-factory", root: factory },
    { env: { OFS_HOME: home } },
  );
  try {
    return read(opened);
  } finally {
    opened.close();
  }
}

function logOf(home: string, factory: string, taskId: string): OfsEvent[] {
  return store(home, factory, (s) => readTaskLog(s, taskId));
}

/** The prompt of the stage's first turn, as the log kept it. */
function promptOf(
  home: string,
  factory: string,
  events: readonly OfsEvent[],
  stage: string,
): string {
  const turn = events.find(
    (e) => e.type === "turn.completed" && e.stage === stage,
  );
  const ref = present(
    turn?.type === "turn.completed" ? turn.payload.prompt : undefined,
    `the ${stage} prompt`,
  );
  return store(home, factory, (s) => s.readText(ref));
}

describe("examples/document-factory", () => {
  it("validates", async () => {
    const r = await cli(["validate", EXAMPLE], { home: temp("home") });
    expect(r.err).toBe("");
    expect(r.code).toBe(0);
  });

  it("attaches the stage's page, gives the next stage its text, and serves it under its own policy", async () => {
    const { home, factory, opts } = await setup();
    const run = await cli(["run", "Add a gift message field."], opts);
    expect(run.err).toBe("");
    const taskId = taskIdFrom(run.out);
    expect(run.out).toMatch(saysOf(taskId, "completed"));
    const events = logOf(home, factory, taskId);

    // --- the event ---------------------------------------------------------
    const attached = events.filter((e) => e.type === "document.attached");
    expect(attached).toHaveLength(1);
    const document = present(attached[0], "the document.attached event");
    if (document.type !== "document.attached") throw new Error("wrong type");
    expect(document.payload).toMatchObject({
      name: "design.html",
      title: "Gift message field",
      kind: "html",
      version: 1,
      size: Buffer.byteLength(DESIGN, "utf8"),
      by: { kind: "stage", stage: "design", visit: 1 },
    });
    expect(document.payload.sha256).toMatch(/^[0-9a-f]{64}$/);
    // The second listed file was never written: logged as not found, and no error.
    const missing = events.filter((e) => e.type === "document.not_found");
    expect(
      missing[0]?.type === "document.not_found" ? missing[0].payload.paths : [],
    ).toEqual(["docs/open-questions.md"]);

    // --- the blob ----------------------------------------------------------
    const blob = store(home, factory, (s) =>
      join(s.blobDir, document.payload.sha256),
    );
    expect(existsSync(blob)).toBe(true);
    expect(readFileSync(blob, "utf8")).toBe(DESIGN);
    // The page is in the design stage's own commit.
    const committed = events.filter(
      (e) => e.type === "workspace.committed" && e.stage === "design",
    );
    expect(
      committed[0]?.type === "workspace.committed"
        ? committed[0].payload.paths
        : [],
    ).toContain("design.html");

    // --- the prompt of the next stage --------------------------------------
    const prompt = promptOf(home, factory, events, "implement");
    expect(prompt).toContain("## Documents attached to this task");
    expect(prompt).toContain("material of this task");
    expect(prompt).toContain("Name `design.html`, version 1");
    expect(prompt).toContain("attached by stage `design` (visit 1)");
    // The text a reader sees, not the markup: no tags, no script, entities decoded, the link
    // target readable, and the list items kept.
    expect(prompt).toContain("Gift message field");
    expect(prompt).toContain("An optional note the buyer adds at checkout —");
    expect(prompt).toContain("- At most 200 characters");
    expect(prompt).toContain("summary (https://example.invalid/checkout)");
    expect(prompt).not.toContain("<h1>");
    expect(prompt).not.toContain("window.__ran");
    expect(prompt).not.toContain("<script");
    // The designer's own prompt had none: the document did not exist yet.
    expect(promptOf(home, factory, events, "design")).not.toContain(
      "## Documents attached to this task",
    );

    // --- the two commands --------------------------------------------------
    const shown = await cli(["show", taskId], { home });
    expect(shown.out).toContain(
      `design.html (html, ${Buffer.byteLength(DESIGN, "utf8")} bytes, version 1, by stage design visit 1): Gift message field`,
    );
    const written = await cli(["document", taskId, "design.html"], { home });
    expect(written.code).toBe(0);
    expect(written.out).toBe(DESIGN);

    // --- the headers the control room serves it under ----------------------
    const read = new ReadHome({ env: { ...process.env, OFS_HOME: home } });
    const server = await startAppServer({
      home: read,
      port: 0,
      webRoot: join(EXAMPLE, "workers"),
    });
    try {
      const served = await http(
        server.port,
        `/api/task/${taskId}/document/design.html`,
      );
      expect(served.status).toBe(200);
      expect(served.body).toBe(DESIGN);
      expect(served.headers["content-type"]).toBe("text/html; charset=utf-8");
      expect(served.headers["x-content-type-options"]).toBe("nosniff");
      expect(served.headers["cache-control"]).toBe("no-store");
      expect(served.headers["set-cookie"]).toBeUndefined();
      const csp = String(served.headers["content-security-policy"]);
      expect(csp).toContain("sandbox;");
      expect(csp).toContain("default-src 'none'");
      expect(csp).toContain("script-src 'none'");
      expect(csp).toContain("frame-ancestors 'self'");
      // An unknown name and an unknown version are 404; a path in the name is 400.
      expect(
        (await http(server.port, `/api/task/${taskId}/document/x.html`)).status,
      ).toBe(404);
      expect(
        (
          await http(
            server.port,
            `/api/task/${taskId}/document/design.html?version=2`,
          )
        ).status,
      ).toBe(404);
      expect(
        (await http(server.port, `/api/task/${taskId}/document/a%2Fb.html`))
          .status,
      ).toBe(400);
    } finally {
      await server.close();
      read.close();
    }
  });
});
