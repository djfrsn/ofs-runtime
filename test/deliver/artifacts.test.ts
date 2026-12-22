/**
 * The pull request artifacts of a delivery (docs/delivery.md): which documents are published, what
 * each one is called, the exact `gh api` call behind it, the size the runtime refuses to send, and
 * what a refused or failed publish records. Every call here goes through a stub runner: no `gh`,
 * no network, no model.
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  MAX_ARTIFACT_BYTES,
  publishArtifacts,
  type ArtifactsAsk,
} from "../../src/deliver/artifacts.js";
import type { LogEvent } from "../../src/deliver/test-plan.js";
import type { DeliveryTarget, RunTool } from "../../src/deliver/target.js";
import type { ProgramResult } from "../../src/deliver/programs.js";
import { useTemp } from "../runtime/helpers.js";

const temp = useTemp();

const TASK = "t-k3m9qa";
const COMMIT = "0123456789abcdef0123456789abcdef01234567";
const GH = "/usr/bin/gh";

/** One recorded call of the stub runner. */
interface Call {
  file: string;
  args: string[];
  cwd: string;
}

/** What `gh api --include` prints when GitHub created the artifact, and when it replaced one. */
const CREATED = "HTTP/2.0 201 Created\r\n\r\n{}\n";
const REPLACED = "HTTP/2.0 200 OK\r\n\r\n{}\n";

/** The request `gh api --input` was given. */
const Request = z.object({
  type: z.string(),
  body: z.string(),
  commit_oid: z.string(),
});

/** A target whose remote is a local path, as the delivery tests have it: no host. */
function target(dir: string): DeliveryTarget {
  return {
    dir,
    repository: "github:example/demo-app",
    branch: `ofs/${TASK}`,
    remote: "origin",
    base: "main",
  };
}

/** A stub `gh` that answers every call the same way and records what it was given. */
function runner(
  calls: Call[],
  answer: ProgramResult = { code: 0, stdout: CREATED, stderr: "" },
): RunTool {
  return async (file, args, cwd) => {
    calls.push({ file, args: [...args], cwd });
    return answer;
  };
}

/** The digest a `document.attached` event names, so a test can remove the blob behind it. */
const shaOf = (event: LogEvent): string =>
  z.object({ sha256: z.string() }).parse(event.payload).sha256;

/** A `document.attached` event (the fields the planner reads) and the blob of its text. */
function attach(
  factoryDir: string,
  name: string,
  kind: "html" | "markdown" | "text",
  content: string,
  version = 1,
): LogEvent {
  const sha256 = createHash("sha256").update(content, "utf8").digest("hex");
  mkdirSync(join(factoryDir, "blobs"), { recursive: true });
  writeFileSync(join(factoryDir, "blobs", sha256), content);
  const size = Buffer.byteLength(content, "utf8");
  return {
    type: "document.attached",
    payload: { name, title: name, kind, size, sha256, version },
  };
}

/** One review round of a stage, as its log holds it. */
function round(
  stage: string,
  verdict: string,
  findings: unknown[] = [],
): LogEvent[] {
  return [
    { type: "risk.computed", stage, payload: { visit: 1, tier: "low" } },
    {
      type: "output.accepted",
      stage,
      payload: { visit: 1, attempt: 1, outputs: { verdict, findings } },
    },
  ];
}

/** One review round of the stage `review`. */
const review = (verdict: string, findings: unknown[] = []): LogEvent[] =>
  round("review", verdict, findings);

/** A review the policy skipped for low risk: the stage is named, no verdict, no finding. */
function reviewSkipped(): LogEvent[] {
  return [
    {
      type: "risk.computed",
      stage: "review",
      payload: { visit: 1, tier: "low" },
    },
    {
      type: "review.skipped",
      stage: "review",
      payload: { visit: 1, tier: "low", reason: "low risk" },
    },
    {
      type: "output.accepted",
      stage: "review",
      payload: { visit: 1, attempt: 1, outputs: { skipped: true } },
    },
  ];
}

/** The ask of one publish, with the stub runner and two throwaway folders. */
function ask(
  options: Partial<ArtifactsAsk> & { calls: Call[]; answer?: ProgramResult },
): ArtifactsAsk {
  const factoryDir = options.factoryDir ?? temp("factory");
  const dir = options.dir ?? join(factoryDir, "deliver");
  mkdirSync(dir, { recursive: true });
  return {
    spec: { evidence: true, review: true, documents: true },
    taskId: TASK,
    events: [],
    at: { visit: 1, attempt: 1 },
    commit: COMMIT,
    number: 7,
    gh: GH,
    identity: {},
    ...options,
    factoryDir,
    dir,
    target: options.target ?? target(temp("worktree")),
    run: options.run ?? runner(options.calls, options.answer),
  };
}

describe("the pull request artifacts of a delivery", () => {
  it("publishes nothing and calls nothing when the stage turned none on", async () => {
    const calls: Call[] = [];
    const out = await publishArtifacts(
      ask({ calls, spec: undefined, events: review("approved") }),
    );
    expect(out).toEqual({ published: [], skipped: [] });
    expect(calls).toEqual([]);
  });

  it("publishes nothing for a kind the task has nothing of", async () => {
    const calls: Call[] = [];
    // Every kind is on, and the task has no proof plan, no review and no document.
    const out = await publishArtifacts(ask({ calls, events: [] }));
    expect(out).toEqual({ published: [], skipped: [] });
    expect(calls).toEqual([]);
  });

  it("sends the evidence sheet when the factory makes one", async () => {
    const calls: Call[] = [];
    const out = await publishArtifacts(
      ask({
        calls,
        spec: { evidence: true, review: false, documents: false },
        events: [
          { type: "task.created", payload: { request: "Add a greeting." } },
          {
            type: "proof.plan.recorded",
            stage: "plan",
            payload: {
              visit: 1,
              planDigest: "a".repeat(64),
              gate: "approve-plan",
              approve: ["approve"],
              plan: {
                criteria: [
                  {
                    id: "c1",
                    text: "greet() returns a greeting",
                    proof: { type: "command", run: "node --test" },
                  },
                ],
              },
              unproven: [],
              commands: [],
            },
          },
        ],
      }),
    );
    expect(out.skipped).toEqual([]);
    expect(out.published[0]).toMatchObject({
      name: `ofs-evidence-${TASK}.html`,
      kind: "evidence",
      type: "embedded_html",
      result: "created",
    });
    const sent = Request.parse(
      JSON.parse(readText(calls[0]?.args.at(-1) ?? "")),
    );
    // The task id of the sheet comes from the events themselves, which a real log carries; these
    // hand-made ones do not, and the end-to-end test checks the sheet of a real task.
    expect(sent.body).toContain("Evidence for task");
    expect(sent.body).toContain("greet() returns a greeting");
    expect(sent.body).toContain("Add a greeting.");
  });
});

describe("the reviews a delivery publishes", () => {
  it("publishes nothing for a review the policy skipped for low risk", async () => {
    const calls: Call[] = [];
    // The log names a review stage and holds no round: a document saying "no review" is not one
    // a reader of the pull request is owed (349).
    const out = await publishArtifacts(
      ask({
        calls,
        spec: { evidence: false, review: true, documents: false },
        events: reviewSkipped(),
      }),
    );
    expect(out).toEqual({ published: [], skipped: [] });
    expect(calls).toEqual([]);
  });

  it("publishes the stages that reviewed and not the one that was skipped", async () => {
    const calls: Call[] = [];
    const out = await publishArtifacts(
      ask({
        calls,
        spec: { evidence: false, review: true, documents: false },
        events: [
          ...reviewSkipped(),
          ...round("security-review", "approved"),
          ...round("design-review", "changes_requested"),
        ],
      }),
    );
    expect(out.published).toHaveLength(1);
    const sent = Request.parse(
      JSON.parse(readText(calls[0]?.args.at(-1) ?? "")),
    );
    // The two stages that reviewed are named; the skipped one is not in it at all.
    expect(sent.body).toContain("2 review(s) by 2 review stage(s)");
    expect(sent.body).toContain("<h2>Stage security-review</h2>");
    expect(sent.body).toContain("<h2>Stage design-review</h2>");
    expect(sent.body).not.toContain("<h2>Stage review</h2>");
    expect(sent.body).not.toContain("No review");
  });

  it("sends the reviews as one HTML document with the delivered commit", async () => {
    const calls: Call[] = [];
    const out = await publishArtifacts(
      ask({
        calls,
        spec: { evidence: false, review: true, documents: false },
        events: review("changes_requested", [
          {
            file: "src/greet.ts",
            line: 12,
            severity: "high",
            description: "an empty name is not handled",
          },
        ]),
      }),
    );
    expect(out.skipped).toEqual([]);
    expect(out.published).toHaveLength(1);
    expect(out.published[0]).toMatchObject({
      name: `ofs-review-${TASK}.html`,
      kind: "review",
      type: "embedded_html",
      commit: COMMIT,
      result: "created",
      visit: 1,
      attempt: 1,
    });

    // One call, with the route, the method and the body in a file — never on the command line.
    expect(calls).toHaveLength(1);
    const call = calls[0];
    expect(call?.file).toBe(GH);
    const args = call?.args ?? [];
    expect(args.slice(0, 4)).toEqual([
      "api",
      "--method",
      "PUT",
      `repos/example/demo-app/pulls/7/artifacts/ofs-review-${TASK}.html`,
    ]);
    expect(args).toContain("--include");
    // The remote of this test is a local path, so there is no host to name.
    expect(args).not.toContain("--hostname");
    const file = args[args.indexOf("--input") + 1] ?? "";
    const sent = Request.parse(JSON.parse(readText(file)));
    expect(sent.type).toBe("embedded_html");
    expect(sent.commit_oid).toBe(COMMIT);
    expect(sent.body).toContain("<!DOCTYPE html>");
    expect(sent.body).toContain("src/greet.ts");
    expect(sent.body).toContain("an empty name is not handled");
    expect(sent.body).toContain("changes requested");
    // Self-contained: no script and nothing loaded from anywhere.
    expect(sent.body).not.toMatch(/<script|src="http|@import/i);
    expect(sent.body).toContain("default-src 'none'");
    expect(out.published[0]?.bytes).toBe(Buffer.byteLength(sent.body, "utf8"));
  });
});

describe("the documents attached to a task, as pull request artifacts", () => {
  it("sends an attached document as what it is, HTML as HTML and Markdown as Markdown", async () => {
    const calls: Call[] = [];
    const factoryDir = temp("factory");
    const events = [
      attach(factoryDir, "spec.html", "html", "<html><body>spec</body></html>"),
      attach(factoryDir, "notes.md", "markdown", "# Notes\n\nthe notes\n"),
    ];
    const out = await publishArtifacts(
      ask({
        calls,
        factoryDir,
        spec: { evidence: false, review: false, documents: true },
        events,
      }),
    );
    expect(out.skipped).toEqual([]);
    expect(out.published.map((p) => [p.name, p.type])).toEqual([
      [`ofs-document-${TASK}-spec.html`, "embedded_html"],
      [`ofs-document-${TASK}-notes.md`, "generic"],
    ]);
    const sent = calls.map((c) =>
      Request.parse(
        JSON.parse(readText(c.args[c.args.indexOf("--input") + 1] ?? "")),
      ),
    );
    expect(sent.map((s) => s.body)).toEqual([
      "<html><body>spec</body></html>",
      "# Notes\n\nthe notes\n",
    ]);
    expect(sent.map((s) => s.type)).toEqual(["embedded_html", "generic"]);
  });

  it("publishes only the newest version of a document", async () => {
    const calls: Call[] = [];
    const factoryDir = temp("factory");
    const events = [
      attach(factoryDir, "spec.html", "html", "<html>one</html>", 1),
      attach(factoryDir, "spec.html", "html", "<html>two</html>", 2),
    ];
    const out = await publishArtifacts(
      ask({
        calls,
        factoryDir,
        spec: { evidence: false, review: false, documents: true },
        events,
      }),
    );
    expect(out.published).toHaveLength(1);
    const sent = Request.parse(
      JSON.parse(readText(calls[0]?.args.at(-1) ?? "")),
    );
    expect(sent.body).toBe("<html>two</html>");
  });
});

describe("a pull request artifact that is not published", () => {
  it("does not send a body over the size the runtime allows, and says how large it was", async () => {
    const calls: Call[] = [];
    const factoryDir = temp("factory");
    const big = "x".repeat(MAX_ARTIFACT_BYTES + 1);
    const out = await publishArtifacts(
      ask({
        calls,
        factoryDir,
        spec: { evidence: false, review: false, documents: true },
        events: [attach(factoryDir, "big.md", "markdown", big)],
      }),
    );
    expect(calls).toEqual([]);
    expect(out.published).toEqual([]);
    expect(out.skipped).toHaveLength(1);
    expect(out.skipped[0]).toMatchObject({
      name: `ofs-document-${TASK}-big.md`,
      cause: "too-large",
      bytes: MAX_ARTIFACT_BYTES + 1,
      commit: COMMIT,
    });
    expect(out.skipped[0]?.reason).toContain(String(MAX_ARTIFACT_BYTES + 1));
  });

  it("records a refused publish and never fails: the pull request is the delivery", async () => {
    const calls: Call[] = [];
    const out = await publishArtifacts(
      ask({
        calls,
        spec: { evidence: false, review: true, documents: false },
        events: review("approved"),
        answer: {
          code: 1,
          stdout: "",
          // A URL that carries a credential never reaches an event (docs/delivery.md).
          stderr:
            "gh: Not Found (HTTP 404) at https://user:secret-token@api.github.com/repos\n",
        },
      }),
    );
    expect(out.published).toEqual([]);
    expect(out.skipped).toHaveLength(1);
    const skipped = out.skipped[0];
    expect(skipped).toMatchObject({
      name: `ofs-review-${TASK}.html`,
      kind: "review",
      cause: "publish-failed",
    });
    expect(skipped?.reason).toContain("HTTP 404");
    expect(skipped?.reason).not.toContain("secret-token");
    expect(calls).toHaveLength(1);
  });

  it("reads created and replaced from the status line, and calls an answer with none a failure", async () => {
    const replaced = await publishArtifacts(
      ask({
        calls: [],
        spec: { evidence: false, review: true, documents: false },
        events: review("approved"),
        answer: { code: 0, stdout: REPLACED, stderr: "" },
      }),
    );
    expect(replaced.published[0]?.result).toBe("replaced");

    const silent = await publishArtifacts(
      ask({
        calls: [],
        spec: { evidence: false, review: true, documents: false },
        events: review("approved"),
        answer: { code: 0, stdout: "{}\n", stderr: "" },
      }),
    );
    expect(silent.published).toEqual([]);
    expect(silent.skipped[0]?.cause).toBe("publish-failed");
  });

  it("names the host of the remote when the remote is a forge's", async () => {
    const calls: Call[] = [];
    const dir = temp("worktree");
    await publishArtifacts(
      ask({
        calls,
        spec: { evidence: false, review: true, documents: false },
        events: review("approved"),
        target: { ...target(dir), host: "github.example.com" },
      }),
    );
    const args = calls[0]?.args ?? [];
    expect(args[args.indexOf("--hostname") + 1]).toBe("github.example.com");
  });

  it("records a document whose text is gone instead of sending nothing", async () => {
    const calls: Call[] = [];
    const factoryDir = temp("factory");
    const event = attach(factoryDir, "spec.html", "html", "<html>gone</html>");
    // The blob is removed: the event stays, the text does not.
    rmSync(join(factoryDir, "blobs", shaOf(event)));
    const out = await publishArtifacts(
      ask({
        calls,
        factoryDir,
        spec: { evidence: false, review: false, documents: true },
        events: [event],
      }),
    );
    expect(calls).toEqual([]);
    expect(out.skipped[0]).toMatchObject({
      cause: "content-missing",
      bytes: Buffer.byteLength("<html>gone</html>", "utf8"),
    });
  });
});

/** The text of a file the publisher wrote. */
function readText(file: string): string {
  expect(file, "the --input file of the call").not.toBe("");
  return readFileSync(file, "utf8");
}
