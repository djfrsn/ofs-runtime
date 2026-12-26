/**
 * No answer of the read server names a folder of the machine it runs on (docs/ui.md, "Security
 * model"): every route the control rooms read is asked over the fixture home, and every string of
 * every answer is looked at. The fixture has what holds such folders on disk: proposals on a branch
 * and as a patch, each with the commands of its benchmark, checkouts, worktrees and a state home.
 */
import { setTimeout as sleep } from "node:timers/promises";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import type { LabelWalkResponse } from "../../src/ui/server/api/label-walk-types.js";
import type {
  ImproveProposalResponse,
  ImproveResponse,
  TaskCommitsResponse,
  TaskResponse,
} from "../../src/ui/server/api-types.js";
import type { TaskCourseResponse } from "../../src/ui/server/api/course-types.js";
import type { TaskPullRequestsResponse } from "../../src/ui/server/api/pull-requests-types.js";
import type { FactoryFilesResponse } from "../../src/ui/server/api/files-types.js";
import { VISIT_KINDS } from "../../src/ui/server/api/visit-fold.js";
import type {
  VisitActivityResponse,
  VisitEventsResponse,
} from "../../src/ui/server/api/visit-types.js";
import {
  http,
  makeFixture,
  serve,
  type Fixture,
  type Running,
  FIXTURE_HOOK_MS,
} from "./helpers.js";

let fixture: Fixture;
let ui: Running;
let port: number;

beforeAll(async () => {
  fixture = await makeFixture();
  ui = await serve(fixture);
  port = ui.server.port;
}, FIXTURE_HOOK_MS);

afterAll(async () => {
  await ui?.close();
  fixture?.cleanup();
});

/**
 * A word that begins a path from the root of a disk, or from a person's home: after the start, a
 * space, a quote or an equals sign, as in a command. A path inside a repository (`workers/a.md`)
 * and a branch (`ofs/improve-p-1`) begin with neither.
 */
const ROOTED = /(?:^|[\s'"=(])(?:\/[A-Za-z_.]|~[\\/]|[A-Za-z]:[\\/])/;

/** A string of an answer, with where it stands. */
type Found = [at: string, text: string];

const under = (found: Found[][], name: (index: number) => string): Found[] =>
  found.flatMap((inner, index) =>
    inner.map(([at, text]): Found => [`${name(index)}${at}`, text]),
  );

/** An answer read as every string in it: a text, a list or an object of them, or nothing. */
const Strings: z.ZodType<Found[]> = z.lazy(() =>
  z.union([
    z.string().transform((text): Found[] => [["", text]]),
    z.array(Strings).transform((list) => under(list, (at) => `[${at}]`)),
    z.record(z.string(), Strings).transform((fields) => {
      const keys = Object.keys(fields);
      return under(Object.values(fields), (at) => `.${keys[at]}`);
    }),
    z.unknown().transform((): Found[] => []),
  ]),
);

/** Every string of an answer, each with where it stands. */
const strings = (body: string): Found[] => Strings.parse(JSON.parse(body));

/** A JSON pointer into a file of the factory begins with a slash and is no folder. */
const POINTER = /\.pointer$/;

/**
 * A link of a plugin's view that stays inside the control room is an address of the page: it begins
 * with a slash and the id of a factory, and is no folder.
 */
const insideLink = (at: string, text: string) =>
  /\.(?:to|link)\.path$/.test(at) &&
  Object.values(fixture.manifest.factories).some(({ id }) =>
    text.startsWith(`/${id}/`),
  );

/** The turns an answer lists, by the number that names each. */
const turnsOf = ({ start, end }: VisitActivityResponse) =>
  [...start, ...end].flatMap((unit) => ("turn" in unit ? [unit.turn.seq] : []));

/**
 * The answer to `path`, read once for both: what it says, and the strings of it that name a folder
 * of this machine, each with its place.
 */
async function look<T = unknown>(
  path: string,
): Promise<{ answer: T; found: string[] }> {
  const reply = await http(port, path);
  expect(reply.status, path).toBe(200);
  const here = [fixture.dir, fixture.manifest.home];
  const found = strings(reply.body)
    .filter(
      ([at, text]) =>
        !POINTER.test(at) &&
        !insideLink(at, text) &&
        (ROOTED.test(text) || here.some((folder) => text.includes(folder))),
    )
    .map(
      ([at, text]) =>
        `${path} ${at}: ${text.replaceAll(fixture.dir, "<fixture>")}`,
    );
  // A key is no string of the walk: with nothing found, the whole answer has no such folder.
  if (found.length === 0)
    for (const folder of here) expect(reply.body, path).not.toContain(folder);
  return { answer: JSON.parse(reply.body), found };
}

/** What is found in the answers to all of `paths`, asked beside each other. */
async function pathsIn(...paths: string[]): Promise<string[]> {
  const looked = await Promise.all(paths.map((path) => look(path)));
  return looked.flatMap(({ found }) => found);
}

/** What is found in the answer about a task's pull requests once the forge was heard, or not found. */
async function pathsOfPulls(path: string): Promise<string[]> {
  for (;;) {
    const { answer, found } = await look<TaskPullRequestsResponse>(path);
    const read = answer.pulls.every((one) => one.reading ?? one.failed);
    if (read || found.length > 0) return found;
    await sleep(20);
  }
}

/** What `find` finds for each of `list`, all of them beside each other. */
async function inEach<T>(
  list: Iterable<T>,
  find: (one: T) => Promise<string[]>,
): Promise<string[]> {
  return (await Promise.all([...list].map(find))).flat();
}

const factories = () => Object.values(fixture.manifest.factories);

/** What the form that plans a benchmark run and the label walk read, of the factory that has both. */
async function pathsOfMeasureForms(): Promise<string[]> {
  const docs = factories().find(({ name }) => name === "docs-site");
  expect(docs).toBeDefined();
  // What the earlier trials of a suite took, for a suite that ran and one that did not.
  const estimates = await inEach(["smoke", "never-run"], (suite) =>
    pathsIn(
      `/api/bench-estimate?factory=${docs?.id}&suite=${suite}`,
      `/api/bench-source?factory=${docs?.id}`,
    ),
  );
  // The label walk of each scorer: a sample is evidence a judge read.
  const walks = await inEach(["docs-quality", "clarity"], async (scorer) => {
    const walk = `/api/label-walk?factory=${docs?.id}&scorer=${scorer}`;
    const { answer, found } = await look<LabelWalkResponse>(walk);
    expect(answer.todo.length, walk).toBeGreaterThan(0);
    const samples = answer.todo.map(
      (key) => `${walk}&key=${encodeURIComponent(key)}`,
    );
    return [...found, ...(await pathsIn(...samples))];
  });
  return [...estimates, ...walks];
}

/** The reads that are of no one factory. */
const OF_MACHINE = [
  "/api/frame",
  "/api/frame/factories",
  "/api/doctor",
  "/api/runner",
  "/api/slots",
  "/api/overview",
  "/api/inbox",
  "/api/numbers",
  "/api/headlines",
  "/api/measure",
];

describe("no answer names a folder of this machine", () => {
  it("the improve report and every proposal of every factory: where it is kept, its diff and its benchmark", async () => {
    const kinds = new Set<string>();
    let commands = 0;
    const found = await inEach(factories(), async ({ id }) => {
      const report = await look<ImproveResponse>(`/api/improve?factory=${id}`);
      const proposals = await inEach(report.answer.proposals, async (row) => {
        const at = `/api/improve/proposal/${row.id}`;
        const one = await look<ImproveProposalResponse>(`${at}?factory=${id}`);
        const { proposal, bench, diffCommand } = one.answer;
        kinds.add(proposal.where.kind);
        commands += bench.commands.length;
        if (diffCommand !== undefined) kinds.add("a diff command");
        // Its change as lines and its signals as the log has them.
        const detail = await pathsIn(`${at}/detail?factory=${id}`);
        return [...one.found, ...detail];
      });
      return [...report.found, ...proposals];
    });
    // What this is about is in the fixture: a branch, a patch, and commands of a benchmark.
    expect([...kinds].toSorted()).toEqual([
      "a diff command",
      "branch",
      "patch",
    ]);
    expect(commands).toBeGreaterThan(0);
    expect(found).toEqual([]);
  });

  it("the frame, the overview, the numbers and the measurements", async () => {
    const found = await pathsIn(...OF_MACHINE);
    const ofFactories = await inEach(factories(), ({ id }) => {
      // What plugins add: the list, the bodies of each kind, the lines of the tasks, one task.
      const added = `/api/contributions?factory=${id}`;
      return pathsIn(
        `/api/factory/${id}`,
        `/api/frame/proposals?factory=${id}`,
        `/api/numbers?factory=${id}`,
        `/api/measure?factory=${id}`,
        `/api/spend?factory=${id}&range=all`,
        `/api/complaints?factory=${id}`,
        `/api/inbox?factory=${id}&answered=200&days=3660`,
        added,
        `${added}&bodies=factory`,
        `${added}&bodies=page`,
        `${added}&summaries=tasks`,
        ...Object.values(fixture.manifest.tasks).map(
          (task) => `${added}&task=${task}`,
        ),
        `/api/factory/${id}/automations`,
        `/api/factory/${id}/landing`,
        `/api/factory/${id}/source`,
        `/api/factory/${id}/reviews`,
      );
    });
    found.push(...ofFactories, ...(await pathsOfMeasureForms()));
    expect(found).toEqual([]);
  });

  it("the files of every factory, and the text of each", async () => {
    let texts = 0;
    const found = await inEach(factories(), async ({ id }) => {
      const at = `/api/factory/${id}`;
      const listing = await look<FactoryFilesResponse>(`${at}/files`);
      const { files } = listing.answer;
      texts += files.length;
      const inTexts = await pathsIn(
        ...files.map(
          ({ name }) => `${at}/file?name=${encodeURIComponent(name)}`,
        ),
      );
      return [...listing.found, ...inTexts];
    });
    // What this is about is in the fixture: files a request could name.
    expect(texts).toBeGreaterThan(factories().length);
    expect(found).toEqual([]);
  });

  /** A task's answer says of its workspace and worktrees the folder's name, not where it is. */
  it("the list of tasks, and every task of the fixture with its events", async () => {
    let worktrees = 0;
    let visits = 0;
    const found = await pathsIn(
      "/api/tasks",
      ...factories().map(({ id }) => `/api/tasks?factory=${id}`),
    );
    const tasks = new Set(Object.values(fixture.manifest.tasks));
    const ofTasks = await inEach(tasks, async (task) => {
      const at = `/api/task/${task}`;
      const whole = await look<TaskResponse>(at);
      const { repositories } = whole.answer.task;
      worktrees += repositories.filter((r) => r.present).length;
      const parts = await pathsIn(
        `${at}/events`,
        `${at}/closed-gates`,
        `${at}/messages`,
        `${at}/blocked`,
        `${at}/commits`,
        `${at}/steps-ahead`,
        `${at}/evidence`,
        `${at}/factory-change`,
        `${at}/verify`,
        `${at}/editor`,
      );
      // A file the task changed, or the sentence that its commits are not here.
      const { answer } = await look<TaskCommitsResponse>(`${at}/commits`);
      for (const { repository, paths } of answer.commits.slice(-1)) {
        const query = new URLSearchParams({ repository, path: paths[0] ?? "" });
        const change = `${at}/file-change?${query}`;
        if ((await http(port, change)).status !== 404)
          parts.push(...(await pathsIn(change)));
      }
      const pulls = await pathsOfPulls(`${at}/pull-requests`);
      const course = await look<TaskCourseResponse>(`${at}/course`);
      const inVisits = await inEach(course.answer.visits, async ({ n }) => {
        visits += 1;
        const visit = `${at}/visit/${n}`;
        const activity = await look<VisitActivityResponse>(`${visit}/activity`);
        const events = await look<VisitEventsResponse>(
          `${visit}/events?limit=500&kind=${VISIT_KINDS.join(",")}`,
        );
        const first = events.answer.events[0];
        const others = await pathsIn(
          visit,
          `${visit}/activity?middle=1`,
          `${visit}/conversation`,
          ...turnsOf(activity.answer).map((turn) => `${visit}/calls/${turn}`),
          `${at}/visit/of/${first?.id}`,
        );
        return [...activity.found, ...events.found, ...others];
      });
      return [...whole.found, ...parts, ...pulls, ...course.found, ...inVisits];
    });
    found.push(...ofTasks);
    // What this is about is in the fixture: a workspace with the worktree of a repository in it.
    expect(worktrees).toBeGreaterThan(0);
    expect(visits).toBeGreaterThan(0);
    expect(found).toEqual([]);
  });
});

describe("no folder of this machine, in an answer that is a page", () => {
  /** It is HTML and no JSON, so the whole of it is looked at as one text. */
  it("the page of a task's reviews, for every task of the fixture that has one", async () => {
    let pages = 0;
    for (const task of new Set(Object.values(fixture.manifest.tasks))) {
      const reply = await http(port, `/api/task/${task}/review`);
      if (reply.status === 404) continue;
      expect(reply.status, task).toBe(200);
      for (const folder of [fixture.dir, fixture.manifest.home])
        expect(reply.body, task).not.toContain(folder);
      expect(reply.body, task).not.toMatch(ROOTED);
      pages += 1;
    }
    expect(pages).toBeGreaterThan(0);
  });
});
