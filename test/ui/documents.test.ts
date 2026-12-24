/**
 * `GET /api/task/<id>/document/<name>`: a document of a task served as its own document under its
 * own policy, the way the evidence sheet is. The headers on every kind, the refusals (an unknown
 * name, an unknown version, a name with path characters, a malformed `%`), and that a document of
 * another task cannot be read through this task's address.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Store } from "../../src/exec/store.js";
import { readConfig } from "../../src/registry/config.js";
import { documentEvents } from "../../src/documents/attach.js";
import type { TaskResponse } from "../../src/ui/server/api-types.js";
import {
  DESIGN_DOCUMENT,
  MOCK_DOCUMENT_NAME,
} from "../../src/ui/fixture/make-fixture-home.js";
import {
  http,
  idOf,
  json,
  makeFixture,
  serve,
  type Fixture,
  type Running,
  FIXTURE_HOOK_MS,
} from "./helpers.js";

let fixture: Fixture;
let running: Running;
let task = "";
let other = "";

/**
 * Attaches a Markdown document to a task of the fixture, as a person would: the fixture's own
 * stages attach HTML only, and this view serves text as text.
 */
function attachMarkdown(taskId: string, name: string, text: string): void {
  const id = fixture.manifest.factories.storefront.id;
  const entry = readConfig(fixture.env).factories.find((f) => f.id === id);
  if (!entry) throw new Error("the fixture has no storefront factory");
  const store = Store.open(
    { name: entry.name, root: entry.path },
    { env: fixture.env },
  );
  try {
    store.append(
      taskId,
      documentEvents({
        store,
        candidates: [{ name, content: text, source: name }],
        by: { kind: "person" },
        events: store.events(taskId),
      }),
      { runId: `${taskId}/root` },
    );
  } finally {
    store.close();
  }
}

beforeAll(async () => {
  fixture = await makeFixture();
  task = idOf(fixture.manifest.tasks, "completed");
  other = idOf(fixture.manifest.tasks, "waiting");
  attachMarkdown(task, "notes.md", "# Open questions\n\nNone yet.\n");
  running = await serve(fixture);
}, FIXTURE_HOOK_MS);

afterAll(async () => {
  await running?.close();
  fixture?.cleanup();
});

const path = (taskId: string, name: string, query = "") =>
  `/api/task/${taskId}/document/${name}${query}`;

describe("the task's documents in its header", () => {
  it("lists the newest version of each one with who attached it", async () => {
    const response = await json<TaskResponse>(
      running.server.port,
      `/api/task/${task}`,
    );
    const documents = response.task.documents;
    expect(documents.map((d) => d.name)).toEqual([
      "design.html",
      MOCK_DOCUMENT_NAME,
      "notes.md",
    ]);
    expect(documents[0]).toMatchObject({
      name: "design.html",
      title: "Gift message field",
      kind: "html",
      version: 1,
      by: { kind: "stage", stage: "plan", visit: 1 },
    });
    expect(documents[2]).toMatchObject({
      title: "Open questions",
      kind: "markdown",
      by: { kind: "person" },
    });
    // The text itself is never in the header response.
    expect(JSON.stringify(documents)).not.toContain("<h1>");
  });
});

describe("GET /api/task/<id>/document/<name>", () => {
  it("serves an HTML document under the document policy, with no cookie", async () => {
    const reply = await http(running.server.port, path(task, "design.html"));
    expect(reply.status).toBe(200);
    expect(reply.body).toBe(DESIGN_DOCUMENT);
    expect(reply.headers["content-type"]).toBe("text/html; charset=utf-8");
    expect(reply.headers["x-content-type-options"]).toBe("nosniff");
    expect(reply.headers["cache-control"]).toBe("no-store");
    expect(reply.headers["referrer-policy"]).toBe("no-referrer");
    expect(reply.headers["x-frame-options"]).toBe("SAMEORIGIN");
    expect(reply.headers["set-cookie"]).toBeUndefined();
    expect(reply.headers["access-control-allow-origin"]).toBeUndefined();
    const csp = String(reply.headers["content-security-policy"]);
    for (const directive of [
      "sandbox;",
      "default-src 'none'",
      "style-src 'unsafe-inline'",
      "img-src data:;",
      "media-src data:;",
      "script-src 'none'",
      "connect-src 'none'",
      "form-action 'none'",
      "frame-ancestors 'self'",
    ])
      expect(csp, directive).toContain(directive);
  });

  it("serves Markdown and plain text as text, never as HTML, and with no script for a frame either", async () => {
    const framed = await http(running.server.port, path(task, "notes.md"), {
      headers: { "Sec-Fetch-Dest": "iframe" },
    });
    expect(framed.headers["content-type"]).toBe("text/plain; charset=utf-8");
    expect(String(framed.headers["content-security-policy"])).toContain(
      "script-src 'none'",
    );
    const reply = await http(running.server.port, path(task, "notes.md"));
    expect(reply.status).toBe(200);
    expect(reply.headers["content-type"]).toBe("text/plain; charset=utf-8");
    expect(String(reply.headers["content-security-policy"])).toContain(
      "sandbox;",
    );
    expect(reply.body).toBe("# Open questions\n\nNone yet.\n");
  });

  it("serves the version asked for, and 404 for one the task does not have", async () => {
    const pinned = await http(
      running.server.port,
      path(task, "design.html", "?version=1"),
    );
    expect(pinned.status).toBe(200);
    expect(
      (await http(running.server.port, path(task, "design.html", "?version=7")))
        .status,
    ).toBe(404);
    const bad = await http(
      running.server.port,
      path(task, "design.html", "?version=0"),
    );
    expect(bad.status).toBe(400);
    expect(bad.body).toContain("version must be a version number");
  });

  it("answers 404 for a name the task has no document of", async () => {
    const reply = await http(running.server.port, path(task, "nosuch.html"));
    expect(reply.status).toBe(404);
    expect(reply.body).toContain("no document of that name");
  });

  it("answers 400 for a name with path characters or a malformed percent", async () => {
    for (const name of [
      // Encoded, and written as the slashes they are: both are names with path characters.
      "..%2Fdesign.html",
      "a%2Fb.html",
      "a/b",
      "a/b/c.html",
      "%2Fetc%2Fpasswd",
      "etc/passwd",
      "design.html%",
      "de%zzsign.html",
      "design%20html.html",
    ]) {
      const reply = await http(running.server.port, path(task, name));
      expect(reply.status, name).toBe(400);
      expect(reply.body, name).toMatch(
        /a document name is|not valid in an address/,
      );
    }
    // A `..` segment written as one is removed by the address itself before any route sees it
    // (`new URL` resolves the dot segments), so it names no document and reaches nothing.
    for (const name of ["../design.html", "../../../../etc/passwd"]) {
      const reply = await http(running.server.port, path(task, name));
      expect(reply.status, name).toBe(404);
      expect(reply.body, name).not.toContain("etc");
    }
    // A name of nothing at all matches no route: there is no document to ask for.
    expect(
      (await http(running.server.port, `/api/task/${task}/document/`)).status,
    ).toBe(404);
  });

  it("does not serve a document of another task through this task's address", async () => {
    // Both tasks have design.html; each address serves its own task's document only.
    expect(
      (await http(running.server.port, path(other, "notes.md"))).status,
    ).toBe(404);
    const mine = await http(running.server.port, path(other, "design.html"));
    expect(mine.status).toBe(200);
  });

  it("answers 400 for a task id that is not one, and 404 for an unknown task", async () => {
    expect(
      (await http(running.server.port, path("not-a-task", "design.html")))
        .status,
    ).toBe(400);
    expect(
      (await http(running.server.port, path("t-nosuchtask", "design.html")))
        .status,
    ).toBe(404);
  });

  it("answers only GET", async () => {
    const reply = await http(running.server.port, path(task, "design.html"), {
      method: "POST",
    });
    expect(reply.status).toBe(405);
    expect(reply.headers["allow"]).toBe("GET");
  });
});

describe("how a document is asked for", () => {
  it("serves it to a frame under the policy that lets its inline scripts run and nothing else", async () => {
    const reply = await http(running.server.port, path(task, "design.html"), {
      headers: { "Sec-Fetch-Dest": "iframe" },
    });
    expect(reply.status).toBe(200);
    expect(reply.body).toBe(DESIGN_DOCUMENT);
    expect(reply.headers["x-frame-options"]).toBe("SAMEORIGIN");
    expect(reply.headers["set-cookie"]).toBeUndefined();
    // Whole, and in this order: a directive that is added or lost is a change to decide on
    // (docs/decisions/document-scripts.md).
    expect(reply.headers["content-security-policy"]).toBe(
      [
        "sandbox allow-scripts",
        "default-src 'none'",
        "script-src 'unsafe-inline'",
        "style-src 'unsafe-inline'",
        "img-src data: blob:",
        "media-src data: blob:",
        "font-src data: blob:",
        "connect-src 'none'",
        "frame-src 'none'",
        "worker-src 'none'",
        "object-src 'none'",
        "base-uri 'none'",
        "form-action 'none'",
        "frame-ancestors 'self'",
      ].join("; "),
    );
  });

  it("lets no script run where nothing says a frame asked: by itself, as another kind of request, or to be saved", async () => {
    const strict = (headers: Record<string, string>, query = "") =>
      http(running.server.port, path(task, "design.html", query), { headers });
    for (const reply of [
      await strict({}),
      await strict({ "Sec-Fetch-Dest": "document" }),
      await strict({ "Sec-Fetch-Dest": "empty" }),
      await strict({ "Sec-Fetch-Dest": "iframe" }, "?download=1"),
    ]) {
      const csp = String(reply.headers["content-security-policy"]);
      expect(csp).toContain("sandbox;");
      expect(csp).toContain("script-src 'none'");
      expect(csp).not.toContain("allow-scripts");
    }
  });

  it("sends it to be saved under its own name when that is asked", async () => {
    const saved = await http(
      running.server.port,
      path(task, "design.html", "?version=1&download=1"),
    );
    expect(saved.status).toBe(200);
    expect(saved.body).toBe(DESIGN_DOCUMENT);
    expect(saved.headers["content-disposition"]).toBe(
      'attachment; filename="design.html"',
    );
    const shown = await http(running.server.port, path(task, "design.html"));
    expect(shown.headers["content-disposition"]).toBeUndefined();
    // Any other value asks for nothing.
    const unasked = await http(
      running.server.port,
      path(task, "design.html", "?download=yes"),
    );
    expect(unasked.headers["content-disposition"]).toBeUndefined();
  });
});
