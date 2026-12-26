/**
 * `GET /api/improve` and `GET /api/improve/proposal/<id>` over the fixture home: the patterns of
 * one factory with its candidates, its proposals with their state, one proposal in full, and that
 * both routes answer only GET on their own loopback Host and survive a record they cannot read.
 */
import {
  existsSync,
  mkdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { extensionStoreFile } from "../../src/plugins/extension-store.js";
import { MARKUP_SCRIPT } from "../../src/ui/fixture/make-fixture-home.js";
import { countedReport } from "../../src/ui/server/api/improve.js";
import type {
  ImproveProposalResponse,
  ImproveResponse,
} from "../../src/ui/server/api-types.js";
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

const docsId = () => fixture.manifest.factories.docs.id;
const fx = () => fixture.manifest.improve;
const report = (query = "") =>
  json<ImproveResponse>(port, `/api/improve${query}`);
const proposal = (id: string) =>
  json<ImproveProposalResponse>(
    port,
    `/api/improve/proposal/${id}?factory=${docsId()}`,
  );

describe("GET /api/improve", () => {
  it("groups the signals of one factory into patterns, candidates first", async () => {
    const r = await report(`?factory=${docsId()}`);
    expect(r.factory).toEqual({ id: docsId(), name: "docs-site" });
    expect(r.factories.map((f) => f.name)).toEqual([
      "storefront",
      "docs-site",
      "release-train",
    ]);
    expect(r.settings).toEqual({ minSignals: 3, minTasks: 2 });
    expect(r.candidateRule).toBe(
      "A pattern is a candidate with at least 3 signals from 2 different tasks (x-ofs.improve).",
    );
    // Eight signals counted; the three of the dismissed proposal are not counted again.
    expect(r.signals).toBe(8);
    expect(r.excluded).toEqual({ used: 3, beforeSince: 0, otherTasks: 0 });
    expect(r.problem).toBeUndefined();
    expect(r.unreadable).toBeUndefined();
    // The candidates stand before the other patterns, as `ofs improve --report` prints them.
    const candidates = r.patterns.filter((p) => p.candidate);
    expect(r.patterns.slice(0, candidates.length)).toEqual(candidates);
    expect(candidates.map((p) => p.id)).toEqual([
      fx().patterns.rollup,
      fx().patterns.candidate,
      fx().patterns.proposed,
    ]);
    expect(r.patterns.map((p) => p.id).at(-1)).toBe(
      fx().patterns.underThreshold,
    );
  });

  it("is made of a report that holds no excerpt of the log for its signals", async () => {
    const { signals, patterns } = await report(`?factory=${docsId()}`);
    const entry = ui.home.registered().find(({ id }) => id === docsId());
    if (entry === undefined) throw new Error("no such factory");
    const made = await countedReport(ui.home, entry);
    expect(made.patterns.map(({ id }) => id)).toEqual(
      patterns.map(({ id }) => id),
    );
    const held = made.patterns
      .filter((p) => p.rollup === undefined)
      .flatMap((p) => p.signals);
    expect(held).toHaveLength(signals);
    expect(held.filter((s) => s.excerpt !== undefined)).toEqual([]);
  });

  it("says of each pattern what it is: counts, tasks, roll-up, open proposal, and the command for a candidate", async () => {
    const r = await report(`?factory=${docsId()}`);
    const by = (id: string) => {
      const pattern = r.patterns.find((p) => p.id === id);
      if (pattern === undefined) throw new Error(`no pattern ${id}`);
      return pattern;
    };

    const candidate = by(fx().patterns.candidate);
    expect(candidate.signals).toBe(3);
    expect(candidate.tasks).toBe(3);
    expect(candidate.taskIds).toHaveLength(3);
    expect(candidate.label).toContain("there is no stage rewrite");
    expect(candidate.stage).toBe("review");
    expect(candidate.worker).toBe("foreman");
    expect(candidate.why).toBe("threshold");
    expect(candidate.openProposals).toEqual([]);
    // The exact command, for a candidate nobody has an open proposal on.
    expect(candidate.proposeCommand).toBe(
      `ofs improve --pattern ${fx().patterns.candidate} --factory docs-site`,
    );

    const under = by(fx().patterns.underThreshold);
    expect(under.candidate).toBe(false);
    expect(under.signals).toBe(2);
    expect(under.tasks).toBe(2);
    expect(under.proposeCommand).toBeUndefined();

    const rollup = by(fx().patterns.rollup);
    expect(rollup.why).toBe("rollup");
    expect(rollup.signals).toBe(5);
    expect(rollup.tasks).toBe(4);
    expect(rollup.rollup?.members).toBe(2);
    expect(rollup.rollup?.top.map((t) => t.count)).toEqual([3, 2]);
    expect(rollup.rollup?.top.map((t) => t.id)).toEqual([
      fx().patterns.candidate,
      fx().patterns.underThreshold,
    ]);
    expect(rollup.label).toContain("roll-up of 2 patterns");

    // The pattern a person already proposed on carries the proposal and no command.
    const proposed = by(fx().patterns.proposed);
    expect(proposed.openProposals).toEqual([fx().proposals.open]);
    expect(proposed.proposeCommand).toBeUndefined();
    expect(proposed.signals).toBe(3);
    expect(proposed.tasks).toBe(2);
  });

  it("lists the proposals newest first, with their state, where they are, their cost and their time", async () => {
    const r = await report(`?factory=${docsId()}`);
    expect(r.proposals.map((p) => p.id)).toEqual([
      fx().proposals.open,
      fx().proposals.refused,
      fx().proposals.dismissed,
    ]);
    const [open, refused, dismissed] = r.proposals;
    expect(open?.state).toBe("open");
    expect(open?.pattern.id).toBe(fx().patterns.proposed);
    expect(open?.where).toMatchObject({
      kind: "branch",
      branch: `ofs/improve-${fx().proposals.open}`,
    });
    expect(open?.cost).toBe("$0.0463");
    expect(open?.createdAt).toBe("2026-03-07T16:40:00.000Z");
    // How much stands behind it: the events its record names, and the tasks they are of.
    expect(open?.evidence).toEqual({ signals: 3, tasks: 2 });
    // The agent's own words, markup and all, come through as the record holds them.
    expect(open?.summary).toContain(MARKUP_SCRIPT);
    expect(refused?.state).toBe("refused");
    expect(refused?.where).toMatchObject({ kind: "branch" });
    expect(refused?.summary).toBe("");
    expect(dismissed?.state).toBe("dismissed");
    expect(dismissed?.where).toMatchObject({ kind: "patch" });
    expect(dismissed?.cost).toBe("not reported");
  });

  it("defaults to the first registered factory, and a factory registered but never run has no signal", async () => {
    const first = await report();
    expect(first.factory.name).toBe("storefront");
    expect(first.signals).toBeGreaterThan(0);
    const release = await report(
      `?factory=${fixture.manifest.factories.release.id}`,
    );
    expect(release.signals).toBe(0);
    expect(release.patterns).toEqual([]);
    expect(release.proposals).toEqual([]);
    expect(release.unreadable).toBeUndefined();
    expect(
      (await http(port, "/api/improve?factory=nope-00000000")).status,
    ).toBe(404);
  });
});

describe("GET /api/improve, when the signals of plugins cannot be read", () => {
  it("still answers the log's, and says why the plugins' are left out", async () => {
    const file = extensionStoreFile(docsId(), {
      OFS_HOME: fixture.manifest.home,
    });
    const parts = ["", "-wal", "-shm"]
      .map((end) => `${file}${end}`)
      .filter((part) => existsSync(part));
    for (const part of parts) renameSync(part, `${part}.aside`);
    writeFileSync(file, "no database".repeat(1000));
    try {
      const r = await report(`?factory=${docsId()}`);
      expect(r.signals).toBe(8);
      expect(r.pluginProblem).toMatch(
        /^the signals of plugins cannot be read, so none is counted: ./,
      );
      expect(r.pluginProblem).not.toContain(fixture.dir);
    } finally {
      rmSync(file);
      for (const part of parts) renameSync(`${part}.aside`, part);
    }
    expect(
      (await report(`?factory=${docsId()}`)).pluginProblem,
    ).toBeUndefined();
  });
});

describe("GET /api/improve/proposal/<id>", () => {
  it("sends an open proposal in full: its changes, the events behind them, the diff and the commands", async () => {
    const p = await proposal(fx().proposals.open);
    expect(p.factory.name).toBe("docs-site");
    expect(p.proposal.state).toBe("open");
    expect(p.summary).toContain(MARKUP_SCRIPT);
    expect(p.by).toBe("human");
    expect(p.channel).toBe("cli");
    expect(p.interactive).toBe(false);
    expect(p.session).toEqual({
      worker: "foreman",
      adapter: "claude-code",
      model: "fixture-model",
      maxTurns: 3,
    });
    expect(p.changes.map((c) => c.file)).toEqual([
      "factory.yaml",
      "workers/reviewer/worker.md",
    ]);
    expect(p.changes[0]?.why).toContain("ask for changes once");
    expect(p.changes[0]?.prevents).toContain("visit limit");
    expect(p.files).toEqual(["factory.yaml", "workers/reviewer/worker.md"]);
    // Every event behind the pattern, with the task whose timeline holds it.
    expect(p.events).toHaveLength(3);
    for (const e of p.events) {
      expect(e.eventId).toMatch(/^e-/);
      expect(e.taskId).toMatch(/^t-/);
    }
    // The record holds no diff, so the page gets the command that prints it, from any folder;
    // the server runs no git for it.
    expect(p.diff).toBeUndefined();
    const where = p.proposal.where;
    if (where.kind !== "branch")
      throw new Error(`the open proposal is on a ${where.kind}, not a branch`);
    expect(p.diffCommand).toBe(`ofs improve diff ${fx().proposals.open}`);
    expect(where.repository).toBe("docs-site");
    expect(p.recordFolder).toBe(
      `factories/${docsId()}/improve/${fx().proposals.open}`,
    );
    // One command compares the two, from any folder: it names the proposal and no folder.
    expect(p.bench.commands).toEqual([
      `ofs improve compare ${fx().proposals.open}`,
    ]);
    expect(p.bench.note).toBeUndefined();
    expect(p.dismissCommand).toBe(
      `ofs improve dismiss ${fx().proposals.open} --factory docs-site`,
    );
    expect(p.refusals).toEqual([]);
    expect(p.dismissed).toBeUndefined();
  });

  it("a refused proposal carries every reason the runtime gave, and no change", async () => {
    const p = await proposal(fx().proposals.refused);
    expect(p.proposal.state).toBe("refused");
    expect(p.changes).toEqual([]);
    expect(p.refusals.map((r) => r.rule)).toEqual(["limit", "path", "check"]);
    expect(p.refusals.map((r) => r.turn)).toEqual([1, 2, 3]);
    expect(p.refusals[0]?.message).toContain("maxVisits");
    // Its branch and worktree are gone, so there is no diff and no command that would read one.
    const where = p.proposal.where;
    expect(where.kind === "branch" ? where.commit : undefined).toBeUndefined();
    expect(p.diff).toBeUndefined();
    expect(p.diffCommand).toBeUndefined();
    expect(p.dismissCommand).toBeUndefined();
    expect(p.bench.commands).toEqual([]);
    expect(p.bench.note).toBe("refused: no proposal to compare");
  });

  it("a dismissed proposal is a patch file and says who dismissed it and why", async () => {
    const p = await proposal(fx().proposals.dismissed);
    expect(p.proposal.state).toBe("dismissed");
    // The patch goes by its name: it is read in the folder of the proposal's record.
    expect(p.proposal.where).toEqual({ kind: "patch", file: "proposal.patch" });
    expect(p.diffCommand).toBe(`ofs improve diff ${fx().proposals.dismissed}`);
    expect(p.recordFolder).toBe(
      `factories/${docsId()}/improve/${fx().proposals.dismissed}`,
    );
    expect(p.dismissed).toEqual({
      at: "2026-03-06T18:05:00.000Z",
      by: "human",
      reason: "applied by hand",
    });
    expect(p.dismissCommand).toBeUndefined();
  });

  it("refuses an id that is not a proposal id, and one no factory has", async () => {
    expect(
      (await http(port, `/api/improve/proposal/not-an-id?factory=${docsId()}`))
        .status,
    ).toBe(404);
    expect(
      (
        await http(
          port,
          `/api/improve/proposal/p-00000000-9?factory=${docsId()}`,
        )
      ).status,
    ).toBe(404);
  });
});

describe("both routes", () => {
  it("answer only GET, and only on their own loopback Host", async () => {
    for (const path of [
      "/api/improve",
      `/api/improve/proposal/${fx().proposals.open}?factory=${docsId()}`,
    ]) {
      for (const method of ["POST", "PUT", "PATCH", "DELETE", "OPTIONS"]) {
        const r = await http(port, path, { method });
        expect(r.status, `${method} ${path}`).toBe(405);
        expect(r.headers["allow"]).toBe("GET");
      }
      for (const host of [
        "evil.example",
        `evil.example:${port}`,
        `127.0.0.1:${port + 1}`,
      ]) {
        expect(
          (await http(port, path, { host })).status,
          `${host} ${path}`,
        ).toBe(403);
      }
      for (const host of [`127.0.0.1:${port}`, `localhost:${port}`]) {
        expect(
          (await http(port, path, { host })).status,
          `${host} ${path}`,
        ).toBe(200);
      }
    }
  });

  it("a record that cannot be read does not break the route", async () => {
    const improveDir = join(
      fixture.manifest.home,
      "factories",
      docsId(),
      "improve",
    );
    const broken = join(improveDir, "p-deadbeef-1");
    const halfWritten = join(improveDir, "p-deadbeef-2");
    const thin = join(improveDir, "p-deadbeef-3");
    const noEvents = join(improveDir, "p-deadbeef-4");
    for (const dir of [broken, halfWritten, thin, noEvents])
      mkdirSync(dir, { recursive: true });
    // One record that is JSON but holds none of the fields; one that is not JSON at all; one
    // shaped like a record with everything a later version might add left out; and one whose
    // pattern has no event ids, which is what counting the signals of a dismissed proposal walks.
    writeFileSync(
      join(broken, "proposal.json"),
      JSON.stringify({ id: "p-deadbeef-1" }),
    );
    writeFileSync(
      join(halfWritten, "proposal.json"),
      '{"schemaVersion": 1, "id": "p-dead',
    );
    writeFileSync(
      join(thin, "proposal.json"),
      JSON.stringify({
        id: "p-deadbeef-3",
        createdAt: "2026-03-08T00:00:00.000Z",
        pattern: { id: "p-deadbeef", eventIds: [] },
      }),
    );
    writeFileSync(
      join(noEvents, "proposal.json"),
      JSON.stringify({
        id: "p-deadbeef-4",
        createdAt: "2026-03-08T00:00:00.000Z",
        state: "dismissed",
        pattern: { id: "p-deadbeef", label: "half a pattern" },
      }),
    );
    try {
      const r = await report(`?factory=${docsId()}`);
      // The patterns and the readable proposals are all still there; what is not a record is skipped.
      expect(r.signals).toBe(8);
      expect(r.excluded.used).toBe(3);
      expect(r.proposals.map((p) => p.id)).toContain(fx().proposals.open);
      for (const id of ["p-deadbeef-1", "p-deadbeef-2", "p-deadbeef-4"]) {
        expect(
          r.proposals.some((p) => p.id === id),
          id,
        ).toBe(false);
        expect(
          (await http(port, `/api/improve/proposal/${id}?factory=${docsId()}`))
            .status,
          id,
        ).toBe(404);
      }
      // A record with only the fields every reader needs is shown, with nothing invented for the rest.
      const row = r.proposals.find((p) => p.id === "p-deadbeef-3");
      expect(row).toMatchObject({
        state: "open",
        pattern: { id: "p-deadbeef", label: "" },
        cost: "not reported",
        summary: "",
        where: { kind: "none" },
      });
      const p = await proposal("p-deadbeef-3");
      expect(p.changes).toEqual([]);
      expect(p.events).toEqual([]);
      expect(p.files).toEqual([]);
      expect(p.bench.commands).toEqual([]);
      expect(p.session.maxTurns).toBe(0);
      expect(p.diffCommand).toBeUndefined();
    } finally {
      for (const dir of [broken, halfWritten, thin, noEvents])
        rmSync(dir, { recursive: true, force: true });
    }
  });
});
