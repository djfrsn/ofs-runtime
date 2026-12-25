/**
 * A home with one task whose log names a pull request, a server over it whose clock the test moves,
 * and a fake `gh` that answers for the forge: what the tests of `GET /api/task/<id>/pull-requests`
 * share. The real GitHub CLI is never found and nothing reaches the network.
 */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { afterAll, expect } from "vitest";
import type { AppServerOptions } from "../../src/app/server/server.js";
import type { NewEvent } from "../../src/exec/events.js";
import { factoryPaths, taskWorkspacePath } from "../../src/exec/home.js";
import { rootRunId } from "../../src/exec/ids.js";
import { updateConfig } from "../../src/registry/config.js";
import { registerFactory } from "../../src/registry/registry.js";
import { ReadHome } from "../../src/runtime/read.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import type {
  TaskPullRequestsResponse,
  TaskPullRequestView,
} from "../../src/ui/server/api/pull-requests-types.js";
import { fakeGh, type GhReply } from "../helpers/fake-gh.js";
import {
  personEnv,
  present,
  useTemp,
  writeFactory,
} from "../runtime/helpers.js";
import { http, PAGE_ROOT, startUiServer } from "./helpers.js";

export const PULL_URL = "https://github.com/example-org/storefront/pull/132";
/** The commits the task pushes, first and then, and one that somebody else pushed. */
export const FIRST = "1f".repeat(20);
export const SECOND = "2e".repeat(20);
export const OUTSIDE = "3d".repeat(20);

/** When the made-up log begins: the server's clock starts a minute after it. */
const BEGAN = Date.parse("2026-12-24T10:00:00Z");
const MINUTE = 60_000;

const at = { visit: 1, attempt: 1 };

export const pushed = (commit: string): NewEvent => ({
  type: "deliver.pushed",
  payload: {
    ...at,
    repository: "example-org/storefront",
    remote: "origin",
    host: "github.com",
    branch: "ofs/search",
    commit,
  },
});

export const pulled = (commit: string, url = PULL_URL): NewEvent => ({
  type: "deliver.pull_request",
  payload: {
    ...at,
    action: "opened",
    draft: false,
    base: "main",
    head: "ofs/search",
    commit,
    number: Number(url.split("/").at(-1)),
    url,
  },
});

export const landed = (commit: string): NewEvent => ({
  type: "output.accepted",
  payload: { ...at, outputs: { result: "merged", commit } },
});

/** The first push of a task and the pull request it opened. */
export const OPENED = [pushed(FIRST), pulled(FIRST)];

/** What a test says of a job that did not just pass. */
interface JobSaid {
  status?: string;
  conclusion?: string | null;
  title?: string | null;
  startedAt?: string | null;
  completedAt?: string | null;
  isRequired?: boolean;
  checkSuite?: {
    app?: { name: string };
    workflowRun?: { event: string; workflow: { name: string } };
  };
  steps?: {
    nodes: readonly {
      name: string;
      status: string;
      conclusion: string | null;
    }[];
  };
}

/** One job of a workflow as the forge lists it: passed in a minute, unless `other` says else. */
export const job = (name: string, other: JobSaid = {}) => ({
  kind: "CheckRun",
  name,
  status: "COMPLETED",
  conclusion: "SUCCESS",
  title: null,
  startedAt: "2026-12-24T09:58:00Z",
  completedAt: "2026-12-24T09:59:02Z",
  detailsUrl: `https://github.com/example-org/storefront/actions/runs/1/job/${name.length}`,
  isRequired: false,
  checkSuite: {
    app: { name: "GitHub Actions" },
    workflowRun: { event: "pull_request", workflow: { name: "CI" } },
  },
  steps: { nodes: [] },
  ...other,
});

export const RUNNING = {
  status: "IN_PROGRESS",
  conclusion: null,
  completedAt: null,
};

/** What the forge says of the pull request, in the parts a test is about. */
interface Said {
  title?: string;
  body?: string;
  state?: "OPEN" | "CLOSED" | "MERGED";
  isDraft?: boolean;
  commit?: string;
  head?: string;
  checks?: readonly object[];
  /** How many checks the commit has, when the answer does not hold all of them. */
  total?: number;
  rollup?: string;
  required?: readonly string[];
  /** The files it changes, each with its lines added and removed and the forge's word for it; none said where it is left out. */
  files?: readonly (readonly [string, number, number, string?])[];
  /** How many files it changes, when the answer does not hold all of them. */
  fileCount?: number;
}

/** What the forge counts of the change: the sums, and the files one answer holds. */
function changeOf({ files, fileCount }: Said) {
  if (files === undefined) return {};
  const sum = (which: 1 | 2) =>
    files.reduce((all, file) => all + file[which], 0);
  return {
    additions: sum(1),
    deletions: sum(2),
    changedFiles: fileCount ?? files.length,
    files: {
      nodes: files.map(([path, additions, deletions, changeType]) => ({
        path,
        additions,
        deletions,
        changeType,
      })),
    },
  };
}

/** How a check run is told from the others of its commit. */
interface Run extends JobSaid {
  id: string;
}

const FAILURES = ["ACTION_REQUIRED", "FAILURE", "STARTUP_FAILURE", "TIMED_OUT"];

/** The runs with their steps, as the forge gives them for the filters of the query. */
function suitesOf(runs: readonly Run[]) {
  const those = (of: (run: Run) => boolean) => ({
    nodes: runs
      .filter(of)
      .map(({ id, steps = { nodes: [] } }) => ({ id, steps })),
  });
  return {
    nodes: [
      null,
      {
        going: those(({ status }) => status === "IN_PROGRESS"),
        failed: those(({ conclusion }) => FAILURES.includes(conclusion ?? "")),
      },
    ],
  };
}

/** The forge's answer to the one query the server makes. */
export function forge(said: Said = {}): GhReply {
  const { commit = FIRST, required = [] } = said;
  const runs = (said.checks ?? []).map((run, index) => ({
    ...run,
    id: `run-${index}`,
  }));
  // The list of checks has no steps: the query asks for those of a few runs beside it.
  const checks = runs.map((run) => ({ ...run, steps: undefined }));
  const pullRequest = {
    title: said.title ?? "Build the search index at night",
    body: said.body ?? "The index is swapped when it is whole.",
    state: said.state ?? "OPEN",
    isDraft: said.isDraft ?? false,
    headRefOid: said.head ?? commit,
    ...changeOf(said),
    baseRef: {
      refUpdateRule: null,
      rules: {
        nodes: [
          { parameters: null },
          {
            parameters: {
              requiredStatusChecks: required.map((context) => ({ context })),
            },
          },
        ],
      },
    },
    commits: {
      nodes: [
        {
          commit: {
            oid: commit,
            checkSuites: suitesOf(runs),
            statusCheckRollup:
              checks.length === 0
                ? null
                : {
                    state: said.rollup ?? "SUCCESS",
                    contexts: {
                      totalCount: said.total ?? checks.length,
                      nodes: checks,
                    },
                  },
          },
        },
      ],
    },
  };
  return {
    match: ["api", "graphql"],
    stdout: JSON.stringify({ data: { repository: { pullRequest } } }),
  };
}

/** When an answer that was given while the forge is asked says to ask again. */
export const ASKING_MS = 250;

/** A read that ends as `gh` ends when it cannot answer. */
export const refused = (
  stderr: string,
  exitCode = 1,
  stdout = "",
): GhReply => ({ match: ["api", "graphql"], stderr, exitCode, stdout });

export interface PullHome {
  /** The folder everything of the test is in. */
  dir: string;
  task: string;
  /** The id of the task's factory. */
  factory: string;
  /** Where the task's workspace is, or would be: no turn runs here, so nothing makes it. */
  workspace: string;
  port: number;
  gh: ReturnType<typeof fakeGh>;
  /** Moves the server's clock on. */
  later: (ms: number) => void;
  /** Writes more of the task's log, at the time of the clock. */
  write: (events: readonly NewEvent[]) => Promise<void>;
  /** The answer that is given now, whether or not the forge is being asked. */
  look: () => Promise<TaskPullRequestsResponse & { raw: string }>;
  /** The answer once the forge has been heard, and the bytes it came in. No time of the clock goes. */
  ask: () => Promise<TaskPullRequestsResponse & { raw: string }>;
  /** The one pull request of the answer. */
  one: () => Promise<TaskPullRequestView>;
}

/** Sets up the homes of one test file, whose tests may run beside each other; all go at its end. */
export function usePullHome() {
  const temp = useTemp("file");
  const stops: (() => Promise<void>)[] = [];
  afterAll(async () => {
    for (const stop of stops.splice(0)) await stop();
  });
  return async (
    replies: readonly GhReply[],
    events: readonly NewEvent[] = OPENED,
    options: {
      found?: boolean;
      env?: NodeJS.ProcessEnv;
      server?: Partial<AppServerOptions>;
    } = {},
  ): Promise<PullHome> => {
    const dir = temp("pulls");
    const home = join(dir, "home");
    mkdirSync(home);
    const gh = fakeGh(dir, replies, { found: options.found !== false });
    const env = personEnv({ ...options.env, ...gh.env, OFS_HOME: home });
    const clock = { now: BEGAN };
    const now = () => clock.now;
    const files = { name: "shop-factory", repositories: [] };
    const root = writeFactory(join(dir, "factory"), files);
    const { factory } = await registerFactory(root, { env });
    updateConfig(env, (config) => {
      config.commands.env.pass.push(...gh.passNames);
    });
    const ids: string[] = [];
    const write = async (more: readonly NewEvent[]) => {
      const runtime = openRuntime({ env, now });
      try {
        const { executor, store } = await runtime.prepare(factory);
        if (ids.length === 0) ids.push(executor.createTask("Search").id);
        const id = present(ids[0], "the task");
        store.append(id, [...more], {
          runId: rootRunId(id),
          stage: "deliver",
          worker: "foreman",
        });
      } finally {
        await runtime.close();
      }
    };
    await write(events);
    clock.now += MINUTE;
    const read = new ReadHome({ env, now });
    const server = await startUiServer({
      home: read,
      port: 0,
      webRoot: PAGE_ROOT,
      now,
      ...options.server,
    });
    stops.push(async () => {
      await server.close();
      read.close();
    });
    const task = present(ids[0], "the task");
    const paths = factoryPaths({ name: factory.name, root: factory.path }, env);
    const look = async () => {
      const reply = await http(server.port, `/api/task/${task}/pull-requests`);
      expect(reply.status, reply.body).toBe(200);
      const answer: TaskPullRequestsResponse = JSON.parse(reply.body);
      return { ...answer, raw: reply.body };
    };
    const ask = async () => {
      let answer = await look();
      while (answer.againMs === ASKING_MS) {
        await sleep(10);
        answer = await look();
      }
      return answer;
    };
    return {
      dir,
      task,
      factory: factory.id,
      workspace: taskWorkspacePath(paths, task),
      port: server.port,
      gh,
      later: (ms) => {
        clock.now += ms;
      },
      write,
      look,
      ask,
      one: async () => {
        const { pulls } = await ask();
        expect(pulls).toHaveLength(1);
        return present(pulls[0], "the pull request");
      },
    };
  };
}
