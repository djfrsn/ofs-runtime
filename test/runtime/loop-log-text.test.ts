/**
 * What keeps the text of other tasks' logs on this machine (docs/improve.md, "Loops that start
 * tasks"), end to end with the scripted agent, a fake `gh` and a local bare repository: the
 * request of a task a loop started holds such text, and nothing the runtime pushes or sends does.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { reply, type FakeRule } from "../../src/exec/fake-agent.js";
import { readTaskLog } from "../../src/exec/log.js";
import {
  git,
  makeDeliveryRepos,
  mapRoles,
  passFakeGh,
  refsOf,
  writeDeliverFactory,
} from "../helpers/delivery.js";
import {
  createsPr,
  fakeGh,
  NO_OPEN_PR,
  type GhReply,
} from "../helpers/fake-gh.js";
import {
  postReplies,
  postRules,
  writePostFactory,
} from "../helpers/post-review.js";
import { reviewResult } from "../review/helpers.js";
import { present, useTemp } from "./helpers.js";
import { loopFactory, loopFile, SECRET, WATCH } from "./loop-kit.js";

const temp = useTemp("file");
const PR = "https://github.com/example/demo-app/pull/5";
/** The same words with other quotes, case and breaks. */
const REWORDED = `It said: "assertionerror - the WAREHOUSE ledger of\ncustomer 'Norling' is out by four crates"`;

/** A diagnostic too short to be told by a run of its letters. */
const SHORT = "Customer Norling missing";
/** One of a word and the name of a file. */
const NAMED = "Missing customers/norling.json";

const description = (summary: string) => ({
  title: "Keep the ledger in step",
  summary,
  approach: "Start at ledger.js.",
  keyFunctions: [{ path: "ledger.js", name: "ledger", why: "the count" }],
});

const FINE = description("The count was read before it was written.");

/** Findings on a file whose reviewer quotes the request. */
const quotes = (file: string) =>
  [SECRET, SHORT, NAMED].map((said) => ({
    file,
    line: 1,
    severity: "low",
    description: `The request says ${said} in the check`,
    blocks: "none",
  }));

/** A factory that has its change reviewed, delivers it and publishes what it made. */
const setup = (options: {
  files: Record<string, string>;
  deliver: FakeRule[];
}) => {
  const dir = writeDeliverFactory(join(temp("factory"), "loop-delivers"), {
    name: "loop-delivers",
    reviewStage: true,
    deliverReview: true,
    maxAttempts: 3,
    artifacts: true,
  });
  return looped({
    dir,
    replies: [
      NO_OPEN_PR,
      createsPr(PR),
      { match: ["api"], stdout: "HTTP/2.0 201 Created\r\n\r\n{}\n" },
    ],
    rules: [
      {
        kind: "stage",
        stage: "implement",
        reply: reply.done({ summary: "fixed" }, { files: options.files }),
      },
      {
        kind: "stage",
        stage: "review",
        reply: reply.done(reviewResult(quotes("ledger.js"))),
      },
      ...options.deliver,
      { kind: "stage", stage: "verify", reply: reply.done({ status: "done" }) },
    ],
  });
};

/** The task a loop of the factory starts once three failures are in the log, run to its end. */
async function looped(options: {
  dir: string;
  replies: GhReply[];
  rules: FakeRule[];
}) {
  const home = temp("home");
  const { dir, rules } = options;
  const { remote, checkout } = makeDeliveryRepos(
    temp("remote"),
    temp("checkout"),
    { "README.md": "# demo app\n" },
  );
  mapRoles(home);
  const gh = fakeGh(temp("gh"), options.replies);
  const t = await loopFactory(temp, {
    home,
    made: { dir, checkout, env: gh.env },
    automations: { repair: loopFile(WATCH) },
    rules,
  });
  passFakeGh(home, gh);
  const said = `${SECRET}\n${SHORT}\n${NAMED}`;
  await t.failed(2, "unit", said);
  await t.failed(1, "unit", said);
  await t.look();
  const { taskId, request } = present(t.started()[0], "the loop's task");
  expect(request).toContain(SECRET);
  expect(request).toContain(SHORT);
  expect(request).toContain(NAMED);
  const events = t.read((store) => readTaskLog(store, taskId));
  /** Everything `gh` was given: its arguments and the files they name. */
  const sent = gh
    .calls()
    .flatMap(({ args }) =>
      args.map((arg, i) =>
        ["--body-file", "--input"].includes(args[i - 1] ?? "")
          ? readFileSync(arg, "utf8")
          : arg,
      ),
    )
    .join("\n");
  return { taskId, events, sent, remote };
}

const answers = (...texts: Array<ReturnType<typeof description>>): FakeRule[] =>
  texts.map((outputs, i) => ({
    kind: "stage",
    stage: "deliver",
    attempt: i + 1,
    reply: reply.done(outputs),
  }));

const LEDGER = { "ledger.js": "export const ledger = () => 4;\n" };

describe.concurrent("the pull request of a task a loop started (AC9)", () => {
  it("holds nothing of the log: a description that quotes it is asked for again, and a review is cut", async () => {
    const { events, sent } = await setup({
      files: LEDGER,
      deliver: answers(
        description(REWORDED),
        description(`The check reported ${SHORT}`),
        description(`The check reported ${NAMED}`),
        FINE,
      ),
    });
    const failed = events.flatMap((e) =>
      e.type === "deliver.failed" ? [e.payload] : [],
    );
    expect(failed.map(({ cause }) => cause)).toEqual([
      "log-text",
      "log-text",
      "log-text",
    ]);
    for (const { reason } of failed)
      expect(reason).toContain("the summary holds text of another");
    expect(events.some((e) => e.type === "deliver.pull_request")).toBe(true);
    expect(sent).toContain("The count was read before it was written.");
    // The review section, where the reviewer had quoted it.
    expect(sent).toContain("text of another task's log, kept on this machine");
    // The document of the reviews, which quotes it too.
    expect(
      events.flatMap((e) =>
        e.type === "deliver.artifact_skipped" ? [e.payload.cause] : [],
      ),
    ).toEqual(["log-text"]);
    expect(sent.toLowerCase()).not.toContain("norling");
  });

  it("gets a review that says so where the reviewer quoted it", async () => {
    const review = reviewResult(quotes("greet.js"));
    const { events, sent } = await looped({
      dir: writePostFactory(join(temp("factory"), "loop-posts"), {
        name: "loop-posts",
        post: true,
      }),
      replies: postReplies(),
      rules: postRules([review]),
    });
    expect(events.some((e) => e.type === "review.posted")).toBe(true);
    expect(sent).toContain("text of another task's log, kept on this machine");
    expect(sent.toLowerCase()).not.toContain("norling");
  });

  it("is not opened, and nothing is pushed, when the change itself holds it", async () => {
    const { events, sent, remote } = await setup({
      files: {
        "ledger.js": `// Fixes: ${SECRET}\nexport const ledger = () => 4;\n`,
      },
      deliver: answers(FINE, FINE, FINE, FINE),
    });
    const reasons = events.flatMap((e) =>
      e.type === "deliver.failed" ? [e.payload.reason] : [],
    );
    expect(reasons).toHaveLength(4);
    for (const reason of reasons)
      expect(reason).toContain("the change holds text of another task's log");
    expect(sent.toLowerCase()).not.toContain("norling");
    expect(refsOf(remote)).toHaveLength(1);
    expect(git(remote, "log", "--all", "-p")).not.toContain("Norling");
  });
});
