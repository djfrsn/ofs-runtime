/**
 * The pull request artifacts of a delivery, end to end (docs/delivery.md): with the scripted
 * agent, a fake `gh` and a local bare repository as the remote, a factory that turns
 * `x-ofs.deliver.artifacts` on has the runtime publish its documents on the pull request it just
 * opened, under one fixed name per task; a second delivery replaces them under the same names; a
 * refused publish is recorded and leaves the delivery and the task complete. A factory that turns
 * it off makes no call for one.
 *
 * Nothing here reaches the network, the real `gh` or a model.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import type { OfsEvent } from "../../src/exec/events.js";
import { reply, type FakeRule } from "../../src/exec/fake-agent.js";
import { readTaskLog } from "../../src/exec/log.js";
import { Store } from "../../src/exec/store.js";
import { BESIDE } from "../helpers/beside.js";
import {
  makeDeliveryRepos,
  mapRoles,
  setupGh,
  writeDeliverFactory,
} from "../helpers/delivery.js";
import {
  createsPr,
  editsPr,
  noPrThen,
  NO_OPEN_PR,
  type GhCall,
  type GhReply,
} from "../helpers/fake-gh.js";
import { ghCalls, holding, IDENTITY_TOKEN } from "../helpers/identity.js";
import { setupIdentity } from "../helpers/identity.js";
import { cli, fakeDrivers, present, taskIdFrom, useTemp } from "./helpers.js";

// The tests run beside each other: most of their time is spent waiting for programs.
const temp = useTemp("file");
const FACTORY = "deliver-artifacts";
const PR_URL = "https://github.com/example/demo-app/pull/23";

/** The request `gh api --input` is given: the type, the body and the delivered commit. */
const Request = z.object({
  type: z.string(),
  body: z.string(),
  commit_oid: z.string(),
});

/** What `gh api --include` prints for the first publish of a name, and for a later one. */
const CREATED = "HTTP/2.0 201 Created\r\n\r\n{}\n";
const REPLACED = "HTTP/2.0 200 OK\r\n\r\n{}\n";

/** The scripted answer of one `gh api` call. */
function publishes(stdout: string, once = false): GhReply {
  return once ? { match: ["api"], stdout, once } : { match: ["api"], stdout };
}

/** implement writes the change, review asks for one, deliver writes the description. */
const RULES: FakeRule[] = [
  {
    kind: "stage",
    stage: "implement",
    reply: reply.done(
      { summary: "added a greeting" },
      { files: { "greet.js": "export const greet = () => 'hi';\n" } },
    ),
  },
  {
    kind: "stage",
    stage: "review",
    reply: reply.done({
      verdict: "changes_requested",
      criteria: [{ id: "request", met: false, evidence: "scripted" }],
      findings: [
        {
          file: "greet.js",
          line: 1,
          severity: "medium",
          description: "an empty name is not handled",
          blocks: "criterion",
        },
      ],
    }),
  },
  {
    kind: "stage",
    stage: "deliver",
    reply: reply.done({
      title: "Add the greeting",
      summary: "Adds greet().",
      approach: "Start at greet.js; nothing else calls it yet.",
      keyFunctions: [
        { path: "greet.js", name: "greet", why: "the greeting itself" },
      ],
    }),
  },
  { kind: "stage", stage: "verify", reply: reply.done({ status: "done" }) },
];

/**
 * The same, with the first visit of `verify` sending the task back to `deliver` and writing a
 * change of its own, so the second delivery has a commit of its own to tie its artifacts to. One
 * run of this serves the test of the first delivery and the test of the second.
 */
const RULES_AGAIN: FakeRule[] = [
  ...RULES.filter((r) => r.kind !== "stage" || r.stage !== "verify"),
  {
    kind: "stage",
    stage: "verify",
    visit: 1,
    reply: reply.done(
      { status: "again" },
      { files: { "more.js": "export const more = () => 1;\n" } },
    ),
  },
  { kind: "stage", stage: "verify", reply: reply.done({ status: "done" }) },
];

interface SetupOptions {
  replies: readonly GhReply[];
  /** `x-ofs.deliver.artifacts` of the delivering stage; left out, the stage publishes none. */
  artifacts?: Parameters<typeof writeDeliverFactory>[1]["artifacts"];
  /** Have `verify` send the task back to `deliver` once, so it is delivered twice. */
  again?: boolean;
}

async function setup(options: SetupOptions) {
  const home = temp("home");
  const spec: Parameters<typeof writeDeliverFactory>[1] = {
    name: FACTORY,
    reviewStage: true,
  };
  if (options.artifacts !== undefined) spec.artifacts = options.artifacts;
  const factory = writeDeliverFactory(join(temp("factory"), FACTORY), spec);
  const { checkout } = makeDeliveryRepos(temp("remote"), temp("checkout"), {
    "README.md": "# demo app\n",
  });
  mapRoles(home);
  const registered = await cli(
    ["register", factory, "--checkout", `example/demo-app=${checkout}`],
    { home },
  );
  expect(registered.code, registered.out + registered.err).toBe(0);
  const gh = setupGh(temp("gh"), home, options.replies);
  const drivers = fakeDrivers(options.again === true ? RULES_AGAIN : RULES);
  // A document of the task, as the person who starts it attaches one.
  const spec_html = join(temp("docs"), "spec.html");
  writeFileSync(
    spec_html,
    "<html><head><title>The gift message</title></head><body>the spec</body></html>",
  );
  const notes = join(temp("notes"), "notes.md");
  writeFileSync(notes, "# Notes\n\nwhat the reader should know\n");
  return {
    home,
    factory,
    registered,
    checkout,
    gh,
    attach: ["--attach", spec_html, "--attach", notes],
    opts: { home, cwd: checkout, driverFactory: drivers.factory, env: gh.env },
  };
}

function logOf(home: string, factory: string, taskId: string): OfsEvent[] {
  const store = Store.open(
    { name: FACTORY, root: factory },
    { env: { OFS_HOME: home } },
  );
  try {
    return readTaskLog(store, taskId);
  } finally {
    store.close();
  }
}

/** The `gh api` calls of a run, in order. */
function apiCalls(calls: readonly GhCall[]): GhCall[] {
  return calls.filter((c) => c.args[0] === "api");
}

/** The request one `gh api` call was given, read from the file it names. */
function requestOf(call: GhCall): z.output<typeof Request> {
  const file = present(
    call.args[call.args.indexOf("--input") + 1],
    "the --input file of the gh api call",
  );
  return Request.parse(JSON.parse(readFileSync(file, "utf8")));
}

/** The route of one `gh api` call (its third argument). */
function routeOf(call: GhCall): string {
  return present(call.args[3], "the route of the gh api call");
}

/** The artifact events of a task's log, in order. */
function artifactEvents(events: readonly OfsEvent[]): OfsEvent[] {
  return events.filter(
    (e) =>
      e.type === "deliver.artifact_published" ||
      e.type === "deliver.artifact_skipped",
  );
}

/** A task that delivers twice and publishes each time, run once for the tests that read it. */
async function deliverTwice() {
  const s = await setup({
    artifacts: { review: true, documents: true },
    again: true,
    replies: [
      ...noPrThen(23, PR_URL),
      createsPr(PR_URL),
      editsPr(PR_URL),
      publishes(CREATED, true),
      publishes(CREATED, true),
      publishes(CREATED, true),
      publishes(REPLACED),
    ],
  });
  return { s, run: await cli(["run", "Add a greeting.", ...s.attach], s.opts) };
}
let twice: ReturnType<typeof deliverTwice> | undefined;
async function deliveredTwice() {
  const made = await (twice ??= deliverTwice());
  const { registered } = made.s;
  expect(registered.code, registered.out + registered.err).toBe(0);
  return made;
}

describe("pull request artifacts", BESIDE, () => {
  it("publishes nothing and makes no extra call when the stage turns them off", async () => {
    const s = await setup({ replies: [NO_OPEN_PR, createsPr(PR_URL)] });
    const run = await cli(["run", "Add a greeting.", ...s.attach], s.opts);
    expect(run.err).toBe("");
    const taskId = taskIdFrom(run.out);
    expect(run.out).toContain(`task ${taskId} "Add a greeting" completed`);
    // The task has documents and a review, and the stage asked for no artifact: no `gh api` ran.
    expect(s.gh.calls().map((c) => c.args.slice(0, 2).join(" "))).toEqual([
      "pr list",
      "pr create",
    ]);
    const events = logOf(s.home, s.factory, taskId);
    expect(artifactEvents(events)).toEqual([]);
    expect(events.some((e) => e.type === "document.attached")).toBe(true);
  });

  it("publishes the reviews and every attached document, each under one fixed name", async () => {
    const { s, run } = await deliveredTwice();
    expect(run.err).toBe("");
    const taskId = taskIdFrom(run.out);
    expect(run.out).toContain(`task ${taskId} "Add a greeting" completed`);
    // Three documents, in this order, each on the pull request the delivery opened.
    // The second delivery and what it published are the last three calls, in a test below.
    const calls = apiCalls(s.gh.calls()).slice(0, -3);
    const names = [
      `ofs-review-${taskId}.html`,
      `ofs-document-${taskId}-spec.html`,
      `ofs-document-${taskId}-notes.md`,
    ];
    expect(calls.map(routeOf)).toEqual(
      names.map((n) => `repos/example/demo-app/pulls/23/artifacts/${n}`),
    );
    for (const call of calls) {
      expect(call.args.slice(0, 3)).toEqual(["api", "--method", "PUT"]);
      expect(call.args).toContain("--include");
      // The body is in a file; no document's text is ever part of a command line.
      expect(call.args).toContain("--input");
      expect(call.args.join(" ")).not.toContain("the spec");
    }

    // What each one holds: the reviews as HTML, the documents as what they are.
    const sent = calls.map(requestOf);
    expect(sent.map((r) => r.type)).toEqual([
      "embedded_html",
      "embedded_html",
      "generic",
    ]);
    expect(sent[0]?.body).toContain(`Reviews of task ${taskId}`);
    expect(sent[0]?.body).toContain("an empty name is not handled");
    expect(sent[0]?.body).toContain("greet.js:1");
    expect(sent[0]?.body).not.toMatch(/<script|src="http/i);
    expect(sent[1]?.body).toContain("the spec");
    expect(sent[2]?.body).toContain("what the reader should know");

    // Every one is tied to the commit that was delivered.
    const events = logOf(s.home, s.factory, taskId);
    const pushed = present(
      events.find((e) => e.type === "deliver.pushed"),
      "deliver.pushed",
    );
    const commit =
      pushed.type === "deliver.pushed" ? pushed.payload.commit : "";
    expect(sent.map((r) => r.commit_oid)).toEqual([commit, commit, commit]);

    // One event per document published, with the name, the type, the bytes and the commit.
    const published = artifactEvents(events).slice(0, -3);
    expect(
      published.map((e) =>
        e.type === "deliver.artifact_published"
          ? [e.payload.name, e.payload.kind, e.payload.result]
          : [],
      ),
    ).toEqual([
      [names[0], "review", "created"],
      [names[1], "document", "created"],
      [names[2], "document", "created"],
    ]);
    const review = present(published[0], "the review artifact event");
    expect(
      review.type === "deliver.artifact_published" && review.payload,
    ).toMatchObject({
      type: "embedded_html",
      commit,
      bytes: Buffer.byteLength(sent[0]?.body ?? "", "utf8"),
    });
    // The factory makes no evidence sheet, and none was published.
    expect(
      artifactEvents(events).some((e) =>
        JSON.stringify(e).includes("evidence"),
      ),
    ).toBe(false);

    // `ofs log` and `ofs show` say what is on the pull request.
    const log = await cli(["log", taskId], s.opts);
    expect(log.out).toContain(`artifact ${names[0]} created (embedded_html,`);
    expect(log.out).toContain(`artifact ${names[2]} created (generic,`);
    const show = await cli(["show", taskId], s.opts);
    expect(show.out).toContain(`    ${names[0]} (review, embedded_html,`);
    expect(show.out).toContain(`    ${names[2]} (document, generic,`);

    // The log is the only place they are written: the task still rebuilds exactly as stored.
    const verified = await cli(["verify", taskId], s.opts);
    expect(verified.out, verified.err).toContain("consistent");
    expect(verified.code).toBe(0);
  });
});

describe(
  "pull request artifacts of a delivery that is not the first, and of one that fails",
  BESIDE,
  () => {
    it("replaces them under the same names and sends the new commit at the second delivery", async () => {
      const { s, run } = await deliveredTwice();
      expect(run.err).toBe("");
      const taskId = taskIdFrom(run.out);
      expect(run.out).toContain(`task ${taskId} "Add a greeting" completed`);

      // Two deliveries, the same three names each time, and nothing else was published.
      const calls = apiCalls(s.gh.calls());
      expect(calls).toHaveLength(6);
      expect(calls.slice(3).map(routeOf)).toEqual(
        calls.slice(0, 3).map(routeOf),
      );

      // The second round carries the commit of the second delivery, not of the first.
      const events = logOf(s.home, s.factory, taskId);
      const commits = events
        .filter((e) => e.type === "deliver.pushed")
        .map((e) => (e.type === "deliver.pushed" ? e.payload.commit : ""));
      expect(commits).toHaveLength(2);
      expect(commits[0]).not.toBe(commits[1]);
      expect(calls.slice(0, 3).map((c) => requestOf(c).commit_oid)).toEqual([
        commits[0],
        commits[0],
        commits[0],
      ]);
      expect(calls.slice(3).map((c) => requestOf(c).commit_oid)).toEqual([
        commits[1],
        commits[1],
        commits[1],
      ]);

      // GitHub answered 200 for the second round, so the log says the artifacts were replaced.
      const results = artifactEvents(events).map((e) =>
        e.type === "deliver.artifact_published" ? e.payload.result : "",
      );
      expect(results).toEqual([
        "created",
        "created",
        "created",
        "replaced",
        "replaced",
        "replaced",
      ]);
      // The newest round is what `ofs show` reports.
      const show = await cli(["show", taskId, "--json"], s.opts);
      const shown = z
        .looseObject({
          artifacts: z.array(
            z.looseObject({ name: z.string(), result: z.string() }),
          ),
        })
        .parse(JSON.parse(show.out));
      expect(shown.artifacts).toHaveLength(3);
      expect(shown.artifacts.every((a) => a.result === "replaced")).toBe(true);
    });

    it("records a refused publish, reports it and leaves the delivery and the task complete", async () => {
      const s = await setup({
        artifacts: { review: true, documents: true },
        replies: [
          NO_OPEN_PR,
          createsPr(PR_URL),
          {
            match: ["api"],
            stderr:
              "gh: Pull request artifacts are not available for this repository (HTTP 403)\n",
            exitCode: 1,
          },
        ],
      });
      const run = await cli(["run", "Add a greeting.", ...s.attach], s.opts);
      expect(run.err).toBe("");
      const taskId = taskIdFrom(run.out);
      // The pull request is the delivery: the task completed and the stage never failed.
      expect(run.out).toContain(`task ${taskId} "Add a greeting" completed`);
      expect(run.code).toBe(0);
      const events = logOf(s.home, s.factory, taskId);
      expect(events.some((e) => e.type === "deliver.failed")).toBe(false);
      expect(events.some((e) => e.type === "deliver.pull_request")).toBe(true);

      const skipped = artifactEvents(events);
      expect(skipped).toHaveLength(3);
      const first = present(skipped[0], "the first artifact event");
      expect(first.type).toBe("deliver.artifact_skipped");
      expect(
        first.type === "deliver.artifact_skipped" && first.payload,
      ).toMatchObject({ cause: "publish-failed", kind: "review" });
      expect(
        first.type === "deliver.artifact_skipped" && first.payload.reason,
      ).toContain("HTTP 403");

      // It is reported, in the log and on the task.
      const log = await cli(["log", taskId], s.opts);
      expect(log.out).toContain("not published (publish-failed)");
      const show = await cli(["show", taskId], s.opts);
      expect(show.out).toContain("not published:");
      expect(show.out).toContain("HTTP 403");
    });
  },
);

describe("what publishing artifacts asks of the machine", BESIDE, () => {
  it("gives the token of the identity to the gh that publishes and to nothing else", async () => {
    const s = await setupIdentity(temp, {
      name: "artifacts-identity",
      as: "team-bot",
      declare: "app",
      artifacts: { documents: true },
      replies: [
        { match: ["pr", "list"], stdout: "[]\n" },
        createsPr("https://github.com/example/demo-app/pull/5"),
        publishes(CREATED),
      ],
    });
    const doc = join(temp("docs"), "spec.html");
    writeFileSync(doc, "<html><body>the spec</body></html>");
    const run = await cli(["run", "Add a greeting.", "--attach", doc], s.opts);
    expect(run.err).toBe("");
    const taskId = taskIdFrom(run.out);
    expect(run.out).toContain(`task ${taskId} "Add a greeting" completed`);

    const calls = ghCalls(s.gh.calls());
    expect(calls.map((c) => c.args.slice(0, 2).join(" "))).toEqual([
      "pr list",
      "pr create",
      "api --method",
    ]);
    // Every `gh` of the delivery, the publish included, ran with the identity's token.
    for (const call of calls)
      expect(call.env).toEqual({ GH_TOKEN: IDENTITY_TOKEN });
    // The check of the stage before it, a command the runtime runs, got nothing of it.
    const seen = readFileSync(s.envDump, "utf8").split("\n");
    expect(seen).toContain("OFS_ENV_DUMP");
    expect(seen).not.toContain("GH_TOKEN");
    // Nothing of the home, of the events or of `ofs log` holds the token.
    expect(holding(s.home, IDENTITY_TOKEN)).toEqual([]);
    const log = await cli(["log", taskId], s.opts);
    expect(log.out).toContain(`artifact ofs-document-${taskId}-spec.html`);
    expect(log.out).toContain("as team-bot");
    expect(log.out).not.toContain(IDENTITY_TOKEN);
  });

  it("asks ofs doctor for nothing new: no extension and no other tool", async () => {
    const s = await setup({
      artifacts: true,
      replies: [
        { match: ["auth", "status"], stdout: "Logged in to github.com\n" },
      ],
    });
    const out = await cli(["doctor", "--no-sessions"], s.opts);
    expect(out.out).toMatch(/delivery: .*signed in/);
    // `gh auth status` and nothing else: artifacts need no extension (docs/delivery.md).
    expect(s.gh.calls().map((c) => c.args)).toEqual([["auth", "status"]]);
    expect(out.out).not.toContain("extension");
    expect(out.code).toBe(0);
  });
});
