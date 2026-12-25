/**
 * The runtime commits a leaf stage's work in the task's git worktrees when the stage ends
 * (`x-ofs.defaults.commit: auto`, the default), and records `workspace.committed` before
 * `stage.ended`, whose head commit is then the new commit.
 */
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { reply } from "../../src/exec/fake-agent.js";
import type { AgentDriver } from "../../src/model/types.js";
import { FALLBACK_IDENTITY } from "../../src/registry/worktrees.js";
import {
  cli,
  fakeDrivers,
  gateIdFrom,
  gitIn,
  makeRepo,
  sampleRules,
  taskIdFrom,
  useTemp,
  writeFactory,
  type FactoryFiles,
  parseJson,
  present,
  saysOf,
} from "./helpers.js";

const temp = useTemp();

/** The fields of a logged event the tests read. */
const logEventSchema = z.looseObject({
  type: z.string(),
  stage: z.string().optional(),
  payload: z.looseObject({}),
});

/** The fields of `ofs show --json` the tests read. */
const shownSchema = z.looseObject({
  repositories: z.array(z.looseObject({ path: z.string() })),
});

async function events(home: string, taskId: string) {
  return (await cli(["log", taskId, "--json"], { home })).out
    .trim()
    .split("\n")
    .map((l) => parseJson(logEventSchema, l));
}

async function setup(
  spec: Omit<FactoryFiles, "name">,
  drivers = fakeDrivers(),
) {
  const home = temp("home");
  const factory = writeFactory(temp("factory"), {
    name: "commit-factory",
    ...spec,
  });
  const checkouts: string[] = [];
  const args = ["register", factory];
  for (const r of spec.repositories) {
    const repo = makeRepo(
      join(temp(r.name), r.name),
      `git@github.com:${r.owner}/${r.name}.git`,
    );
    checkouts.push(repo);
    args.push("--checkout", `${r.owner}/${r.name}=${repo}`);
  }
  expect((await cli(args, { home })).code).toBe(0);
  return {
    home,
    checkouts,
    drivers,
    opts: { home, driverFactory: drivers.factory },
  };
}

describe("the runtime commits the work of a stage", () => {
  it("commits uncommitted changes before stage.ended, on the task branch only", async () => {
    const { home, checkouts, opts } = await setup({
      repositories: [{ owner: "acme-test", name: "one" }],
    });
    const repo = present(checkouts[0], "the checkout");
    const before = gitIn(repo, "rev-parse", "HEAD");
    const run = await cli(["run", "make a change"], { ...opts, cwd: repo });
    expect(run.err).toBe("");
    const taskId = taskIdFrom(run.out);
    expect(run.out).toMatch(
      /committed 1 file in acme-test\/one as [0-9a-f]{12}/,
    );

    const log = await events(home, taskId);
    const types = log.filter((e) => e.stage === "implement").map((e) => e.type);
    expect(types.slice(types.indexOf("output.accepted"))).toEqual([
      "output.accepted",
      "workspace.committed",
      "stage.ended",
      "gate.evaluated",
      "gate.opened",
    ]);
    const committed = present(
      log.find((e) => e.type === "workspace.committed"),
      "the workspace.committed event",
    );
    expect(committed.payload).toMatchObject({
      visit: 1,
      repository: "acme-test/one",
      dir: "one",
      paths: ["change.txt"],
      pathCount: 1,
      added: 1,
      removed: 0,
      subject: `ofs: implement (task ${taskId})`,
    });
    const commit = z.string().parse(committed.payload["commit"]);
    expect(
      log.find((e) => e.type === "stage.ended" && e.stage === "implement")
        ?.payload["headCommit"],
    ).toBe(commit);

    expect(gitIn(repo, "rev-parse", `ofs/${taskId}`)).toBe(commit);
    expect(gitIn(repo, "log", "-1", "--format=%s", `ofs/${taskId}`)).toBe(
      `ofs: implement (task ${taskId})`,
    );
    expect(gitIn(repo, "rev-parse", `ofs/${taskId}~1`)).toBe(before);
    // The user's checkout: unchanged.
    expect(gitIn(repo, "rev-parse", "HEAD")).toBe(before);
    expect(gitIn(repo, "status", "--porcelain")).toBe("");

    // `ofs show` points at the result.
    const show = await cli(["show", taskId], { home });
    expect(show.out).toContain(`acme-test/one: branch ofs/${taskId}`);
    expect(show.out).toContain(
      `base ${before.slice(0, 12)}, head ${commit.slice(0, 12)}`,
    );
    expect(show.out).toContain(
      `see the result: git -C ${repo} log --oneline ${before.slice(0, 12)}..ofs/${taskId}`,
    );

    // The report stage changes nothing: no second commit. The completed task points at the branch.
    const answered = await cli(
      ["answer", gateIdFrom(run.out), "approve"],
      opts,
    );
    expect(answered.out).toMatch(saysOf(taskId, "completed"));
    expect(answered.out).toContain(
      `see the result: git -C ${repo} log --oneline`,
    );
    expect(
      (await events(home, taskId)).filter(
        (e) => e.type === "workspace.committed",
      ),
    ).toHaveLength(1);
    expect(gitIn(repo, "rev-parse", `ofs/${taskId}`)).toBe(commit);
  });

  it("uses ofs-runtime as the author when the checkout has no identity", async () => {
    const saved = {
      global: process.env["GIT_CONFIG_GLOBAL"],
      system: process.env["GIT_CONFIG_NOSYSTEM"],
    };
    const { checkouts, opts } = await setup({
      repositories: [{ owner: "acme-test", name: "anon" }],
    });
    const repo = present(checkouts[0], "the checkout");
    process.env["GIT_CONFIG_GLOBAL"] = join(temp("gitconfig"), "none");
    process.env["GIT_CONFIG_NOSYSTEM"] = "1";
    try {
      const run = await cli(["run", "anonymous change"], {
        ...opts,
        cwd: repo,
      });
      expect(run.err).toBe("");
      const taskId = taskIdFrom(run.out);
      expect(
        gitIn(repo, "log", "-1", "--format=%an <%ae>", `ofs/${taskId}`),
      ).toBe(`${FALLBACK_IDENTITY.name} <${FALLBACK_IDENTITY.email}>`);
      // For that commit only: the checkout's config is not changed.
      expect(() => gitIn(repo, "config", "--local", "user.name")).toThrow();
    } finally {
      for (const [key, value] of [
        ["GIT_CONFIG_GLOBAL", saved.global],
        ["GIT_CONFIG_NOSYSTEM", saved.system],
      ] as const) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });

  it("records nothing when there is nothing to commit", async () => {
    // Starting at `report`, whose agent changes no file.
    const { home, checkouts, opts } = await setup({
      repositories: [{ owner: "acme-test", name: "idle" }],
    });
    const repo = present(checkouts[0], "the checkout");
    const run = await cli(["run", "idle", "--stage", "report"], {
      ...opts,
      cwd: repo,
    });
    expect(run.err).toBe("");
    const taskId = taskIdFrom(run.out);
    expect(run.out).toMatch(saysOf(taskId, "completed"));
    expect(
      (await events(home, taskId)).filter(
        (e) => e.type === "workspace.committed",
      ),
    ).toEqual([]);
    expect(gitIn(repo, "rev-parse", `ofs/${taskId}`)).toBe(
      gitIn(repo, "rev-parse", "HEAD"),
    );
  });

  it("does not commit when the factory turns it off", async () => {
    const { home, checkouts, opts } = await setup({
      repositories: [{ owner: "acme-test", name: "off" }],
      factoryExtra: "x-ofs:\n  defaults:\n    commit: off\n",
    });
    const repo = present(checkouts[0], "the checkout");
    const run = await cli(["run", "no commits"], { ...opts, cwd: repo });
    expect(run.err).toBe("");
    const taskId = taskIdFrom(run.out);
    expect(
      (await events(home, taskId)).filter(
        (e) => e.type === "workspace.committed",
      ),
    ).toEqual([]);
    expect(gitIn(repo, "rev-parse", `ofs/${taskId}`)).toBe(
      gitIn(repo, "rev-parse", "HEAD"),
    );
    const show = parseJson(
      shownSchema,
      (await cli(["show", taskId, "--json"], { home })).out,
    );
    const worktree = present(show.repositories[0]?.path, "the worktree path");
    expect(gitIn(worktree, "status", "--porcelain")).toBe("?? change.txt");
  });

  it("commits in each repository that has changes", async () => {
    const drivers = fakeDrivers(
      sampleRules([
        {
          kind: "stage",
          stage: "implement",
          reply: reply.done(
            { summary: "both" },
            {
              files: {
                "change.txt": "x\n",
                "api/a.txt": "a\n",
                "api/b/c.txt": "c\n",
                "web/w.txt": "w\n",
              },
            },
          ),
        },
      ]),
    );
    const { home, checkouts, opts } = await setup(
      {
        repositories: [
          { owner: "acme-test", name: "api" },
          { owner: "acme-test", name: "web" },
        ],
      },
      drivers,
    );
    const api = present(checkouts[0], "the api checkout");
    const web = present(checkouts[1], "the web checkout");
    const run = await cli(["run", "change both"], { ...opts, cwd: api });
    expect(run.err).toBe("");
    const taskId = taskIdFrom(run.out);
    const committed = (await events(home, taskId)).filter(
      (e) => e.type === "workspace.committed",
    );
    expect(
      committed.map((e) => [
        e.payload["repository"],
        e.payload["dir"],
        e.payload["paths"],
      ]),
    ).toEqual([
      ["acme-test/api", "api", ["a.txt", "b/c.txt"]],
      ["acme-test/web", "web", ["w.txt"]],
    ]);
    expect(gitIn(api, "rev-parse", `ofs/${taskId}`)).toBe(
      committed[0]?.payload["commit"],
    );
    expect(gitIn(web, "rev-parse", `ofs/${taskId}`)).toBe(
      committed[1]?.payload["commit"],
    );
    // change.txt sits in the workspace folder, outside both worktrees: not committed anywhere.
    expect(
      gitIn(web, "show", "--name-only", "--format=", `ofs/${taskId}`),
    ).toBe("w.txt");
    // `stage.ended` has no single head commit for several repositories.
    expect(
      (await events(home, taskId)).find((e) => e.type === "stage.ended")
        ?.payload["headCommit"],
    ).toBeNull();
  });

  it("leaves an agent’s own commit alone and commits only what is left", async () => {
    const inner = fakeDrivers();
    const committing: typeof inner.factory = (ctx) => {
      const agent = inner.factory(ctx);
      const driver: AgentDriver = {
        runTurn: async (request) => {
          const result = await agent.runTurn(request);
          if (request.kind === "stage" && request.meta.stage === "implement") {
            gitIn(request.cwd, "add", "change.txt");
            gitIn(request.cwd, "commit", "-q", "-m", "agent: change file");
          }
          return result;
        },
        close: () => agent.close(),
      };
      return driver;
    };
    const { home, checkouts } = await setup({
      repositories: [{ owner: "acme-test", name: "self" }],
    });
    const repo = present(checkouts[0], "the checkout");
    const run = await cli(["run", "agent commits"], {
      home,
      cwd: repo,
      driverFactory: committing,
    });
    expect(run.err).toBe("");
    const taskId = taskIdFrom(run.out);
    const log = await events(home, taskId);
    expect(log.filter((e) => e.type === "workspace.committed")).toEqual([]);
    expect(gitIn(repo, "log", "-1", "--format=%s", `ofs/${taskId}`)).toBe(
      "agent: change file",
    );
    expect(
      log.find((e) => e.type === "stage.ended" && e.stage === "implement")
        ?.payload["headCommit"],
    ).toBe(gitIn(repo, "rev-parse", `ofs/${taskId}`));
  });
});
