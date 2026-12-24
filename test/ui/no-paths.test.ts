/**
 * No answer of the read server names a folder of the machine it runs on (docs/ui.md, "Security
 * model"): every route the control rooms read is asked over the fixture home, and every string of
 * every answer is looked at. The fixture has what holds such folders on disk: proposals on a branch
 * and as a patch, each with the commands of its benchmark, checkouts, worktrees and a state home.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import type { LabelWalkResponse } from "../../src/ui/server/api/label-walk-types.js";
import type {
  ImproveProposalResponse,
  ImproveResponse,
  TaskResponse,
} from "../../src/ui/server/api-types.js";
import type { TaskCourseResponse } from "../../src/ui/server/api/course-types.js";
import type { FactoryFilesResponse } from "../../src/ui/server/api/files-types.js";
import { VISIT_KINDS } from "../../src/ui/server/api/visit-fold.js";
import type {
  VisitActivityResponse,
  VisitEventsResponse,
} from "../../src/ui/server/api/visit-types.js";
import {
  http,
  json,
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

/** The strings of the answer to `path` that name a folder of this machine, each with its place. */
/** The turns an answer lists, by the number that names each. */
const turnsOf = ({ start, end }: VisitActivityResponse) =>
  [...start, ...end].flatMap((unit) => ("turn" in unit ? [unit.turn.seq] : []));

async function pathsIn(path: string): Promise<string[]> {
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
  return found;
}

const factories = () => Object.values(fixture.manifest.factories);

/** What the form that plans a benchmark run and the label walk read, of the factory that has both. */
async function pathsOfMeasureForms(): Promise<string[]> {
  const found: string[] = [];
  const docs = factories().find(({ name }) => name === "docs-site");
  expect(docs).toBeDefined();
  // What the earlier trials of a suite took, for a suite that ran and one that did not.
  for (const suite of ["smoke", "never-run"])
    found.push(
      ...(await pathsIn(
        `/api/bench-estimate?factory=${docs?.id}&suite=${suite}`,
      )),
    );
  // The label walk of each scorer: a sample is evidence a judge read.
  for (const scorer of ["docs-quality", "clarity"]) {
    const walk = `/api/label-walk?factory=${docs?.id}&scorer=${scorer}`;
    found.push(...(await pathsIn(walk)));
    const { todo } = await json<LabelWalkResponse>(port, walk);
    expect(todo.length, walk).toBeGreaterThan(0);
    for (const key of todo)
      found.push(...(await pathsIn(`${walk}&key=${encodeURIComponent(key)}`)));
  }
  return found;
}

describe("no answer names a folder of this machine", () => {
  it("the improve report and every proposal of every factory: where it is kept, its diff and its benchmark", async () => {
    const found: string[] = [];
    const kinds = new Set<string>();
    let commands = 0;
    for (const { id } of factories()) {
      const report = `/api/improve?factory=${id}`;
      found.push(...(await pathsIn(report)));
      for (const row of (await json<ImproveResponse>(port, report)).proposals) {
        const one = `/api/improve/proposal/${row.id}?factory=${id}`;
        found.push(...(await pathsIn(one)));
        // Its change as lines and its signals as the log has them.
        found.push(
          ...(await pathsIn(
            `/api/improve/proposal/${row.id}/detail?factory=${id}`,
          )),
        );
        const proposal = await json<ImproveProposalResponse>(port, one);
        kinds.add(proposal.proposal.where.kind);
        commands += proposal.bench.commands.length;
        if (proposal.diffCommand !== undefined) kinds.add("a diff command");
      }
    }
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
    const found: string[] = [];
    for (const path of [
      "/api/frame",
      "/api/frame/factories",
      "/api/doctor",
      "/api/runner",
      "/api/overview",
      "/api/inbox",
      "/api/numbers",
      "/api/measure",
    ])
      found.push(...(await pathsIn(path)));
    for (const { id } of factories()) {
      found.push(...(await pathsIn(`/api/factory/${id}`)));
      found.push(...(await pathsIn(`/api/numbers?factory=${id}`)));
      found.push(...(await pathsIn(`/api/measure?factory=${id}`)));
      found.push(...(await pathsIn(`/api/spend?factory=${id}&range=all`)));
      found.push(
        ...(await pathsIn(`/api/inbox?factory=${id}&answered=200&days=3660`)),
      );
      // What plugins add: the list, the bodies of each kind, the lines of the tasks, one task.
      const added = `/api/contributions?factory=${id}`;
      for (const more of [
        "",
        "&bodies=factory",
        "&bodies=page",
        "&summaries=tasks",
      ])
        found.push(...(await pathsIn(`${added}${more}`)));
      for (const task of Object.values(fixture.manifest.tasks))
        found.push(...(await pathsIn(`${added}&task=${task}`)));
      found.push(...(await pathsIn(`/api/factory/${id}/automations`)));
      found.push(...(await pathsIn(`/api/factory/${id}/landing`)));
    }
    found.push(...(await pathsOfMeasureForms()));
    expect(found).toEqual([]);
  });

  it("the files of every factory, and the text of each", async () => {
    const found: string[] = [];
    let texts = 0;
    for (const { id } of factories()) {
      const listing = `/api/factory/${id}/files`;
      found.push(...(await pathsIn(listing)));
      for (const { name } of (await json<FactoryFilesResponse>(port, listing))
        .files) {
        const one = `/api/factory/${id}/file?name=${encodeURIComponent(name)}`;
        found.push(...(await pathsIn(one)));
        texts += 1;
      }
    }
    // What this is about is in the fixture: files a request could name.
    expect(texts).toBeGreaterThan(factories().length);
    expect(found).toEqual([]);
  });

  /** A task's answer says of its workspace and worktrees the folder's name, not where it is. */
  it("the list of tasks, and every task of the fixture with its events", async () => {
    const found: string[] = [];
    let worktrees = 0;
    let visits = 0;
    found.push(...(await pathsIn("/api/tasks")));
    for (const { id } of factories())
      found.push(...(await pathsIn(`/api/tasks?factory=${id}`)));
    for (const task of new Set(Object.values(fixture.manifest.tasks))) {
      found.push(...(await pathsIn(`/api/task/${task}`)));
      found.push(...(await pathsIn(`/api/task/${task}/events`)));
      found.push(...(await pathsIn(`/api/task/${task}/closed-gates`)));
      found.push(...(await pathsIn(`/api/task/${task}/pull-requests`)));
      found.push(...(await pathsIn(`/api/task/${task}/messages`)));
      found.push(...(await pathsIn(`/api/task/${task}/commits`)));
      found.push(...(await pathsIn(`/api/task/${task}/evidence`)));
      found.push(...(await pathsIn(`/api/task/${task}/verify`)));
      const course = `/api/task/${task}/course`;
      found.push(...(await pathsIn(course)));
      for (const { n } of (await json<TaskCourseResponse>(port, course))
        .visits) {
        const events = `/api/task/${task}/visit/${n}/events?limit=500&kind=${VISIT_KINDS.join(",")}`;
        found.push(...(await pathsIn(`/api/task/${task}/visit/${n}`)));
        found.push(...(await pathsIn(events)));
        const activity = `/api/task/${task}/visit/${n}/activity`;
        found.push(...(await pathsIn(`${activity}?middle=1`)));
        for (const turn of turnsOf(
          await json<VisitActivityResponse>(port, activity),
        ))
          found.push(
            ...(await pathsIn(`/api/task/${task}/visit/${n}/calls/${turn}`)),
          );
        const first = (await json<VisitEventsResponse>(port, events)).events[0];
        found.push(
          ...(await pathsIn(`/api/task/${task}/visit/of/${first?.id}`)),
        );
        visits += 1;
      }
      const answer = await json<TaskResponse>(port, `/api/task/${task}`);
      worktrees += answer.task.repositories.filter((r) => r.present).length;
    }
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
