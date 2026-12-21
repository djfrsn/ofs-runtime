/**
 * The setup of the tests of a review posted on the pull request (docs/review.md): a local bare
 * repository as the remote, a clone of it as the machine's checkout, a factory that delivers a
 * draft pull request and then reviews it, and a fake `gh` on the PATH of the commands the runtime
 * runs. No test reaches the network, the real GitHub CLI or a model.
 */
import { readFileSync } from "node:fs";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { expect } from "vitest";
import { z } from "zod";
import { reply, type FakeRule } from "../../src/exec/fake-agent.js";
import { readTaskLog } from "../../src/exec/log.js";
import type { OfsEvent } from "../../src/exec/events.js";
import { Store } from "../../src/exec/store.js";
import type { Json } from "../../src/model/types.js";
import { cloneCheckout, makeRemote, mapRoles, setupGh } from "./delivery.js";
import {
  createsPr,
  editsPr,
  NO_OPEN_PR,
  openPr,
  type GhCall,
  type GhReply,
} from "./fake-gh.js";
import { declareIdentity } from "./identity.js";
import { readConfig, writeConfig } from "../../src/registry/config.js";
import { cli, fakeDrivers, present } from "../runtime/helpers.js";

/** The URL the fake `gh` says it opened the pull request at. */
export const POST_PR_URL = "https://github.com/example/demo-app/pull/5";

/** The address of the review the fake `gh api` says it created. */
export const POSTED_REVIEW_URL = `${POST_PR_URL}#pullrequestreview-9001`;

/** The file the implementer writes: three lines, so a finding can name one of them. */
const GREET = "export const greet = (name) => {\n  return `Hi ${name}`;\n};\n";

export interface PostFactorySpec {
  name: string;
  /** `x-ofs.deliver.as` of the delivering stages. */
  deliverAs?: string;
  /** `x-ofs.postReview` of the review stage; left out means the factory posts nothing. */
  post?: { as?: string } | true | false;
  /** A `publish` stage after an approving review, which marks the draft ready. */
  publish?: boolean;
}

/** `x-ofs.postReview` of the review stage, as YAML lines. */
function postLines(post: PostFactorySpec["post"]): string {
  if (post === undefined || post === false) return "";
  if (post === true || post.as === undefined)
    return "        postReview: true\n";
  return `        postReview:\n          as: ${post.as}\n`;
}

/** `as:` of a delivering stage, as a YAML line. */
function asLine(as: string | undefined): string {
  return as === undefined ? "" : `          as: ${as}\n`;
}

/** The `publish` stage: the later step that takes the approved pull request out of draft. */
function publishStage(as: string | undefined): string {
  return `    publish:
      worker: implementer
      prompt: Write the description again, now that the review approved.
      outputs: The parts of the description the runtime asks for.
      x-ofs:
        deliver:
          base: main
${asLine(as)}          draft: true
          ready: true
          review: true
      to: end
`;
}

/**
 * A factory whose order is the one a posting factory needs: implement, a draft pull request, the
 * review, and then the runtime's posting. An approving review ends the task, or goes on to
 * `publish` when the spec asks for one.
 */
export function writePostFactory(dir: string, spec: PostFactorySpec): string {
  const write = (rel: string, text: string) => {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), text);
  };
  const approved = spec.publish === true ? "publish" : "end";
  write(
    "factory.yaml",
    `schemaVersion: "0.2.0"
name: ${spec.name}
codeForges:
  - github
repositories:
  - owner: example
    name: demo-app
workerDefaults:
  model: test-model
blueprint:
  worker: foreman
  start:
    to: implement
  stages:
    implement:
      worker: implementer
      prompt: Make the change.
      outputs: A summary of the change.
      to: deliver
    deliver:
      worker: implementer
      prompt: Write the pull request's description.
      outputs: The parts of the description the runtime asks for.
      x-ofs:
        deliver:
          base: main
${asLine(spec.deliverAs)}          draft: true
      to: review
    review:
      worker: reviewer
      prompt: For each criterion, name the test that shows it, or say that no test does.
      x-ofs:
        review: true
        maxVisits: 3
${postLines(spec.post)}      to:
        - stage: implement
          when: The review requested changes.
          x-ofs:
            when: { output: verdict, equals: changes_requested }
        - stage: ${approved}
          when: The review approved the change.
          x-ofs:
            when: { output: verdict, equals: approved }
${spec.publish === true ? publishStage(spec.deliverAs) : ""}`,
  );
  write(
    "workers/foreman/worker.md",
    "---\nworkerRole: foreman\nx-role: foreman\n---\nYou run the factory.\n",
  );
  write(
    "workers/implementer/worker.md",
    "---\ndescription: Implements changes.\nx-role: worker\n---\nYou implement changes.\n",
  );
  write(
    "workers/reviewer/worker.md",
    "---\ndescription: Reviews changes.\nx-role: reviewer\n---\nYou review changes.\n",
  );
  return dir;
}

/** The description's words, the same at every visit of a delivering stage. */
const DESCRIPTION = {
  title: "Add the greeting",
  summary: "Adds greet().",
  approach: "Start at greet.js; nothing else calls it yet.",
  keyFunctions: [{ path: "greet.js", name: "greet", why: "the greeting" }],
};

/** The rules of the fake agent: implement writes the file, deliver writes the words, review judges. */
export function postRules(reviews: readonly Json[]): FakeRule[] {
  return [
    {
      kind: "stage",
      stage: "implement",
      reply: reply.done(
        { summary: "added a greeting" },
        {
          files: { "greet.js": GREET },
        },
      ),
    },
    { kind: "stage", stage: "deliver", reply: reply.done(DESCRIPTION) },
    { kind: "stage", stage: "publish", reply: reply.done(DESCRIPTION) },
    ...reviews.map((outputs, index) => ({
      kind: "stage" as const,
      stage: "review",
      visit: index + 1,
      reply: { result: { status: "done", outputs } },
    })),
  ];
}

/** The scripted answer of `gh api` that created a review. */
export function createsReview(id = 9001): GhReply {
  return {
    match: ["api"],
    stdout: `${JSON.stringify({ id, html_url: POSTED_REVIEW_URL, state: "CHANGES_REQUESTED" })}\n`,
  };
}

/** The replies a round of this factory needs: find, create or update, post, and mark ready. */
export function postReplies(extra: readonly GhReply[] = []): GhReply[] {
  return [
    ...extra,
    { ...NO_OPEN_PR, once: true },
    openPr(5, POST_PR_URL, true),
    createsPr(POST_PR_URL),
    editsPr(POST_PR_URL),
    { match: ["pr", "ready"], stdout: "" },
    createsReview(),
  ];
}

/** Every call of the fake `gh`, without the marks a re-scripting writes. */
export function ghCallsOf(calls: readonly GhCall[]): GhCall[] {
  return calls.filter((c) => c.args.length > 0);
}

/** The `gh api` calls the fake recorded, in order. */
export function apiCalls(calls: readonly GhCall[]): GhCall[] {
  return ghCallsOf(calls).filter((c) => c.args[0] === "api");
}

/** The create-a-review request, as the tests read it back from the file `gh api` was given. */
const Request = z.object({
  commit_id: z.string(),
  event: z.string(),
  body: z.string(),
  comments: z.array(
    z.object({
      path: z.string(),
      line: z.number(),
      side: z.string(),
      body: z.string(),
    }),
  ),
});

/** The request file a `gh api` call was given (`--input <file>`), parsed. */
export function requestOf(call: GhCall): z.output<typeof Request> {
  const file = present(
    call.args[call.args.indexOf("--input") + 1],
    "the --input file of gh api",
  );
  return Request.parse(JSON.parse(readFileSync(file, "utf8")));
}

export interface PostSetupOptions extends PostFactorySpec {
  /** The reviews the fake reviewer returns, one per entry of the review stage. */
  reviews: readonly Json[];
  /** Replies of the fake `gh`; the default covers one round and a `publish` stage. */
  replies?: readonly GhReply[];
  /**
   * Identities to declare on this machine, by name and token: each reads its token from a
   * variable of the runtime's own environment, which is the simplest source a test can give.
   * The default declares the two names the example factory uses.
   */
  identities?: Record<string, string>;
}

/** The variable an identity of a test reads its token from. */
function tokenVariable(name: string): string {
  return `OFS_TEST_TOKEN_${name.toUpperCase().replace(/-/g, "_")}`;
}

/** The two names a factory that opens a pull request and reviews it needs (docs/review.md). */
export const TWO_IDENTITIES = {
  "pr-bot": "token-of-the-pull-request-identity",
  "review-bot": "token-of-the-reviewing-identity",
};

/** Declares each identity and lets the commands the runtime runs see its variable. */
function declareAll(home: string, identities: Record<string, string>): void {
  const names = Object.keys(identities).map(tokenVariable);
  for (const name of Object.keys(identities))
    declareIdentity(home, name, { source: "env", name: tokenVariable(name) });
  const env = { OFS_HOME: home };
  const config = readConfig(env);
  config.commands.env.pass = [...config.commands.env.pass, ...names];
  writeConfig(config, env);
}

/** The variables the identities' tokens live in, as the runtime's own environment. */
function tokenEnv(identities: Record<string, string>): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = {};
  for (const [name, token] of Object.entries(identities))
    out[tokenVariable(name)] = token;
  return out;
}

/** A registered factory with its checkout, its remote, the fake `gh` and the scripted agent. */
export async function setupPostReview(
  temp: (prefix: string) => string,
  options: PostSetupOptions,
) {
  const home = temp("home");
  mapRoles(home);
  const factory = writePostFactory(
    join(temp("factory"), options.name),
    options,
  );
  const remote = makeRemote(temp("remote"), {
    "README.md": "# demo app\nthe second line\nthe third line\n",
  });
  const checkout = cloneCheckout(temp("checkout"), remote);
  const registered = await cli(
    ["register", factory, "--checkout", `example/demo-app=${checkout}`],
    { home },
  );
  expect(registered.code, registered.out + registered.err).toBe(0);
  const identities = options.identities ?? TWO_IDENTITIES;
  declareAll(home, identities);
  const gh = setupGh(temp("gh"), home, options.replies ?? postReplies());
  const drivers = fakeDrivers(postRules(options.reviews));
  return {
    home,
    factory,
    remote,
    checkout,
    gh,
    identities,
    opts: {
      home,
      cwd: checkout,
      driverFactory: drivers.factory,
      env: { ...gh.env, ...tokenEnv(identities) },
    },
  };
}

/** The task's log, read through the store as `ofs log` reads it. */
export function logOf(
  home: string,
  name: string,
  factory: string,
  taskId: string,
): OfsEvent[] {
  const store = Store.open(
    { name, root: factory },
    { env: { OFS_HOME: home } },
  );
  try {
    return readTaskLog(store, taskId);
  } finally {
    store.close();
  }
}
