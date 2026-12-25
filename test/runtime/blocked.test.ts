/**
 * An implementer that cannot go on (docs/review-loop.md): it asks for the gate `blocked` in the
 * middle of its visit, over this repository's own factory and `examples/deliver-factory`. The
 * scripted agent, real worktrees, a fake `gh` and a local bare repository as the remote.
 */
import { cpSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { reply, type FakeRule } from "../../src/exec/fake-agent.js";
import { askedAnswers } from "../../src/exec/edge-gate.js";
import type { EventOf, EventType, OfsEvent } from "../../src/exec/events.js";
import { Store } from "../../src/exec/store.js";
import { updateConfig } from "../../src/registry/config.js";
import { git, makeDeliveryRepos, mapRoles } from "../helpers/delivery.js";
import { createsPr, noPrThen } from "../helpers/fake-gh.js";
import { setupShellGh } from "../helpers/fake-gh-shell.js";
import {
  factoryCopy,
  LANDING_SEED,
  landingGh,
  ownCriteriaFile,
  ownFactoryRules,
} from "./own-factory-yaml.js";
import {
  cli,
  fakeDrivers,
  gateIdFrom,
  parseJson,
  personEnv,
  present,
  taskIdFrom,
  useTemp,
  type CliRun,
} from "./helpers.js";

const temp = useTemp("file");
const EXAMPLE = fileURLToPath(
  new URL("../../examples/deliver-factory", import.meta.url),
);
const OWN_FACTORY = fileURLToPath(new URL("../../factory", import.meta.url));
const GUIDE = fileURLToPath(
  new URL("../../docs/review-loop.md", import.meta.url),
);

const QUESTION = [
  "I need one line in factory/list.txt, which the request put off limits.",
  "I recommend that I add it. The change itself is made.",
].join("\n");
const DECISION = "Add the line, and nothing else in that folder.";

/** What the two factories differ in, for a test. */
interface Kind {
  name: "ofs-runtime" | "deliver-factory";
  repository: string;
  copy: (early: "off" | "wait") => string;
}

const OWN: Kind = {
  name: "ofs-runtime",
  repository: "gigabrain-os/ofs-runtime",
  copy: (early) => {
    const log = join(temp("checks"), "checks.jsonl");
    writeFileSync(log, "");
    return factoryCopy(temp("factory"), log, early);
  },
};
const DELIVER: Kind = {
  name: "deliver-factory",
  repository: "example/demo-app",
  copy: () => {
    const factory = join(temp("factory"), "deliver-factory");
    cpSync(EXAMPLE, factory, { recursive: true });
    return factory;
  },
};
const KINDS = [OWN, DELIVER];

/** The implementer changes a file and asks; after the answer it changes another and is done. */
const ASKS: FakeRule = {
  kind: "stage",
  stage: "implement",
  reply: (turn) =>
    turn.meta.gate === "blocked"
      ? reply.done(
          { summary: `first.js is there: ${firstIsIn(turn.cwd)}` },
          {
            files: {
              "src/second.js": `export const second = ${(turn.meta.visit ?? 1) + 1};\n`,
            },
          },
        )
      : reply.needsGate("blocked", QUESTION, {
          files: { "src/first.js": "export const first = 1;\n" },
        }),
};

/** The first review sends the change back; what follows is left to the other rules. */
const SENDS_BACK: FakeRule = {
  kind: "stage",
  stage: "review",
  visit: 1,
  reply: reply.done({
    verdict: "changes_requested",
    criteria: [{ id: "AC1", met: false, evidence: "scripted" }],
    findings: [
      {
        severity: "high",
        file: "src/first.js",
        line: 1,
        description: "a person should accept the record",
        blocks: "criterion",
      },
    ],
  }),
};

/** Whether the turn's folder, or the worktree in it, holds the work done before the question. */
const firstIsIn = (cwd: string): boolean =>
  ["", "ofs-runtime", "demo-app"].some((dir) =>
    existsSync(join(cwd, dir, "src/first.js")),
  );

/** Whether the event is about the gate `blocked`. */
const blocked = (event: { payload: { gate: string } }): boolean =>
  event.payload.gate === "blocked";

/** Runs a task of the factory up to its first stop. */
async function start(
  kind: Kind,
  options: { asks: boolean; early?: "off" | "wait"; sendsBack?: boolean },
) {
  const home = temp("home");
  const factory = kind.copy(options.early ?? "off");
  const url = `https://github.com/${kind.repository}/pull/7`;
  const seed = {
    "README.md": "# app\n",
    // The key function the scripted delivery names.
    "src/exec/keep.ts": "export const keep = 1;\n",
    "package.json": JSON.stringify({
      name: "app",
      private: true,
      scripts: { test: "git --version" },
    }),
  };
  if (kind === OWN) Object.assign(seed, LANDING_SEED);
  const { checkout } = makeDeliveryRepos(
    temp("remote"),
    temp("checkout"),
    seed,
    ...(kind === OWN ? ["ofs-runtime"] : []),
  );
  mapRoles(home, kind === OWN ? ["reporter"] : []);
  const registered = await cli(
    ["register", factory, "--checkout", `${kind.repository}=${checkout}`],
    { home },
  );
  expect(registered.code, registered.out + registered.err).toBe(0);
  const answers = [
    ...noPrThen(7, url),
    createsPr(url),
    { match: ["api"], stdout: "HTTP/2.0 201 Created\r\n\r\n{}\n" },
  ];
  const gh = setupShellGh(
    temp("gh"),
    home,
    kind === OWN ? landingGh(answers) : answers,
  );
  const rules = ownFactoryRules(url, () => ({ "src/only.js": "// done\n" }));
  if (options.sendsBack) rules.unshift(SENDS_BACK);
  const drivers = fakeDrivers(options.asks ? [ASKS, ...rules] : rules);
  const opts = {
    home,
    cwd: checkout,
    driverFactory: drivers.factory,
    env: gh.env,
  };
  const run = (args: string[], more = {}): Promise<CliRun> =>
    cli(args, { ...opts, ...more });
  const criteria = ownCriteriaFile(temp("criteria"));
  const first = await run(["run", "Change it.", "--criteria", criteria]);
  expect(first.err).toBe("");
  const taskId = taskIdFrom(first.out);
  const read = <T>(of: (store: Store) => T): T => {
    const store = Store.open(
      { name: kind.name, root: factory },
      { env: { OFS_HOME: home } },
    );
    try {
      return of(store);
    } finally {
      store.close();
    }
  };
  const events = (): OfsEvent[] => read((store) => store.events(taskId));
  return {
    home,
    checkout,
    gh,
    first,
    taskId,
    run,
    events,
    turns: () =>
      drivers.calls().map((c) => ({
        what: `${c.kind} ${c.meta.stage}`,
        session: c.sessionKey,
        prompt: c.prompt,
      })),
    logged: <T extends EventType>(type: T): EventOf<T>[] =>
      read((store) => store.eventsOf(taskId, [type])),
    entered: () =>
      events().flatMap((e) => (e.type === "stage.started" ? [e.stage] : [])),
    /** The files the task's branch adds to main, as committed. */
    committed: () =>
      git(checkout, "diff", "--name-only", "main", `ofs/${taskId}`)
        .split("\n")
        .filter((line) => line.startsWith("src/")),
  };
}

/** The task's detail, which its page and `ofs show` read, as far as this test does. */
const Shown = z.looseObject({
  openGates: z.array(
    z.looseObject({ question: z.string(), presented: z.string() }),
  ),
});

describe.concurrent.each(KINDS)("the reviews after it in $name", (kind) => {
  it("are told each question and its answer, also one without a text, and not the summary", async () => {
    const s = await start(kind, { asks: true, sendsBack: true });
    const first = gateIdFrom(s.first.out);
    const again = await s.run(["answer", first, "go-on"]);
    const second = gateIdFrom(again.out);
    expect(second).not.toBe(first);
    await s.run(["answer", second, "go-on", "--text", DECISION]);
    const [one, two] = s
      .turns()
      .flatMap((t) => (t.what === "stage review" ? [t.prompt] : []));
    const asked = (gate: string) =>
      [
        `Gate \`blocked\` of stage \`implement\`, gate id \`${gate}\`. The question:`,
        ...QUESTION.split("\n").map((line) => `> ${line}`),
      ].join("\n");
    const silent =
      /^Answered `go-on` by .+, without a text: .*the recommendation holds\.$/m;
    expect(one).toContain(asked(first));
    expect(one).toMatch(silent);
    expect(one).not.toContain(DECISION);
    expect(one).not.toContain("first.js is there: true");
    expect(two).toContain(asked(first));
    expect(two).toMatch(silent);
    expect(two).toContain(asked(second));
    expect(two).toMatch(/^Answered `go-on` by .+:$/m);
    expect(two).toContain(`\n> ${DECISION}\n`);

    // An answer the log does not stand behind is withdrawn (`gate.reopened`), and is no decision.
    const reopened: EventOf<"gate.reopened"> = {
      ...present(s.logged("gate.answered")[0], "the first answer"),
      type: "gate.reopened",
      payload: {
        gateId: first,
        gate: "blocked",
        differences: [],
        found: [],
        reason: "scripted",
      },
    };
    const left = askedAnswers([...s.events(), reopened]);
    expect(left.map((a) => a.gateId)).toEqual([second]);
  });
});

describe.concurrent.each(KINDS)("a blocked implementer in $name", (kind) => {
  it("opens a gate that asks its question, before any check, review or pull request", async () => {
    const s = await start(kind, { asks: true, early: "wait" });
    const asked = { gate: "blocked", prompt: QUESTION };
    expect(s.logged("gate.opened")).toMatchObject([
      { payload: { ...asked, answers: ["go-on", "stop"] } },
    ]);
    expect(s.entered()).toEqual(["implement"]);
    expect(s.turns().map((t) => t.what)).toEqual(["stage implement"]);
    expect(s.logged("check.ran")).toEqual([]);
    expect(s.gh.calls()).toEqual([]);
    // The work before the question is committed, and `ofs gates` and the task show the question.
    expect(s.committed()).toEqual(["src/first.js"]);
    const gates = await s.run(["gates"]);
    expect(gates.out).toContain(`question: ${QUESTION.split("\n")[0]}`);
    expect(gates.out).not.toContain("Only when no choice of your own");
    const shown = await s.run(["show", s.taskId, "--json"]);
    expect(parseJson(Shown, shown.out).openGates).toMatchObject([
      { question: QUESTION, presented: "" },
    ]);
  });

  it("goes on with the answer's text in the same conversation and the same visit", async () => {
    const s = await start(kind, { asks: true });
    const gate = gateIdFrom(s.first.out);
    const done = await s.run(["answer", gate, "go-on", "--text", DECISION]);
    expect(done.err).toBe("");
    const [asked, next, after] = s.turns();
    expect(next?.what).toBe("stage implement");
    expect(next?.session).toBe(asked?.session);
    expect(next?.prompt).toContain(DECISION);
    expect(next?.prompt).toContain(`The gate's id is \`${gate}\`.`);
    expect(after?.what).toBe("stage review");
    expect(
      s.events().find((e) => e.type === "output.accepted")?.payload,
    ).toMatchObject({
      visit: 1,
      attempt: 1,
      outputs: { summary: "first.js is there: true" },
    });
    expect(s.entered().filter((stage) => stage === "implement")).toHaveLength(
      1,
    );
    expect(s.committed()).toEqual(["src/first.js", "src/second.js"]);
    const verified = await s.run(["verify", s.taskId]);
    expect(verified.code, verified.out + verified.err).toBe(0);
  });

  it("ends as cancelled on `stop`, with the question in its record and no other turn", async () => {
    const s = await start(kind, { asks: true });
    const gate = gateIdFrom(s.first.out);
    await s.run(["answer", gate, "stop", "--text", "Not worth it."]);
    const cancelled = s.logged("task.cancelled")[0]?.payload;
    expect(cancelled?.reason).toContain("was answered stop by human");
    expect(cancelled?.reason).toContain("Not worth it.");
    expect(cancelled?.reason).toContain(QUESTION);
    expect(cancelled?.by).toBe("human");
    const last = s.logged("step.committed").at(-1);
    expect(last?.payload.status).toBe("cancelled");
    expect(s.turns()).toHaveLength(1);
    expect(s.entered()).toEqual(["implement"]);
    expect(s.committed()).toEqual(["src/first.js"]);
    // Looking at it again does nothing more, and the rows agree with the log.
    const before = s.events().length;
    await s.run(["resume", s.taskId]);
    expect(s.events()).toHaveLength(before);
    const verified = await s.run(["verify", s.taskId]);
    expect(verified.code, verified.out + verified.err).toBe(0);
  });

  it("adds no stage, turn or gate to a task whose implementer is done", async () => {
    const s = await start(kind, { asks: false });
    const stages = [
      "implement",
      "review",
      "deliver",
      ...(kind === OWN ? ["ship"] : []),
    ];
    // The one stage of this factory between them that has no turn.
    expect(s.entered().filter((name) => name !== "pages_changed")).toEqual(
      stages,
    );
    expect(s.turns().map((t) => t.what)).toEqual(
      stages.map((stage) => `stage ${stage}`),
    );
    expect(s.logged("gate.opened").filter(blocked)).toEqual([]);
    const review = s.turns().find((t) => t.what === "stage review");
    // The heading: this factory's own review prompt names the section in a sentence.
    expect(review?.prompt).not.toContain("## Decisions given at a gate");
    // Not even a command decided that it stays closed.
    expect(s.logged("gate.evaluated").filter(blocked)).toEqual([]);
  });

  it("takes an answer from the declared delegate and from no other agent", async () => {
    const s = await start(kind, { asks: true });
    const gate = gateIdFrom(s.first.out);
    const answer = (as: string[], env: NodeJS.ProcessEnv = {}) =>
      s.run(["answer", gate, "go-on", "--no-run", ...as], {
        env: { ...s.gh.env, CLAUDECODE: "1", ...env },
        interactive: false,
      });
    const declare = (name: string) =>
      updateConfig(personEnv({ OFS_HOME: s.home }), (config) => {
        config.delegates = {
          "foreman-bot": { gates: [{ factory: kind.name, gate: name }] },
        };
      });
    const bot = ["--as", "foreman-bot"];
    expect((await answer([])).code).toBe(2);
    expect((await answer(bot)).err).toContain("declares no delegate");
    declare("ship");
    expect((await answer(bot)).err).toContain("no rule of this delegate");
    declare("blocked");
    const worker = await answer(bot, { OFS_AGENT_SESSION: "1" });
    expect(worker.err).toContain("a worker of a task never answers a gate");
    expect(s.logged("gate.answered")).toEqual([]);

    const allowed = await answer(bot);
    expect(allowed.code, allowed.err).toBe(0);
    const given = { by: "delegate", delegate: "foreman-bot", choice: "go-on" };
    expect(s.logged("gate.answered")).toMatchObject([{ payload: given }]);
  });

  it("tells the implementer when to ask, and when not to", async () => {
    const s = await start(kind, { asks: true });
    const prompt = present(s.turns()[0], "the first turn").prompt;
    expect(prompt).toContain("- `blocked`: Only when no choice of your own");
    expect(prompt).toContain("Never for a preference");
    expect(prompt).toContain('"status":"needs_gate"');
    const folder = kind === OWN ? OWN_FACTORY : EXAMPLE;
    const valid = await s.run(["validate", folder]);
    expect(valid.code, valid.out + valid.err).toBe(0);
  });

  it("is shown in docs/review-loop.md with the settings the factory has", () => {
    const folder = kind === OWN ? OWN_FACTORY : EXAMPLE;
    const file = readFileSync(join(folder, "factory.yaml"), "utf8");
    const guide = readFileSync(GUIDE, "utf8");
    const route = guide.slice(guide.indexOf("## An implementer that cannot"));
    for (const text of [file, route]) {
      expect(text).toContain("answers: [go-on, stop]");
      expect(text).toContain("cancel: [stop]");
      expect(text).toContain("openIf: requested");
    }
  });
});
