/**
 * A factory whose checkout is behind its remote branch (docs/config.md, "When the checkout is
 * behind"): `ofs list`, `ofs doctor` and the map that the Factory definition page reads say so when
 * a commit it lacks changes the factory, and say nothing otherwise. Nothing is fetched for it.
 */
import {
  appendFileSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { startAppServer } from "../../src/app/server/server.js";
import { sourceBehind } from "../../src/registry/source-behind.js";
import { ReadHome } from "../../src/runtime/read.js";
import type { FactoryMapResponse } from "../../src/ui/server/api-types.js";
import { BESIDE } from "../helpers/beside.js";
import { json, PAGE_ROOT } from "../ui/helpers.js";
import {
  factoryRepo,
  type Machine,
  machine,
  register,
} from "./factory-source-helpers.js";
import { gitIn, personEnv, present, useTemp } from "./helpers.js";

const temp = useTemp("file");

/** A commit in `repo` that writes one file, made at `date`. */
function commitAt(repo: string, file: string, text: string, date: string) {
  mkdirSync(dirname(join(repo, file)), { recursive: true });
  writeFileSync(join(repo, file), text);
  gitIn(repo, "add", ".");
  const who = `a <a@example.invalid> ${Date.parse(date) / 1000} +0000`;
  const object = [
    `tree ${gitIn(repo, "write-tree")}`,
    `parent ${gitIn(repo, "rev-parse", "HEAD")}`,
    `author ${who}`,
    `committer ${who}`,
    "",
    `Write ${file}`,
    "",
  ].join("\n");
  const kept = join(temp("object"), "commit");
  writeFileSync(kept, object);
  const made = gitIn(repo, "hash-object", "-t", "commit", "-w", kept);
  gitIn(repo, "update-ref", "refs/heads/main", made);
}

/** A remote repository with a factory, a clone of it, and a machine the clone is registered on. */
async function cloned(name: string) {
  const upstream = factoryRepo(temp(`${name}-upstream`), name);
  const local = join(temp(`${name}-local`), "clone");
  gitIn(upstream, "clone", "-q", upstream, local);
  const m = machine(temp, name, name);
  const registered = await register(m, local);
  expect(registered.code, registered.err).toBe(0);
  return { upstream, local, m, entry: { path: join(local, "factory") } };
}

/** What the three places say of the factory's files being old; one entry for each that does. */
async function said(m: Machine): Promise<string[]> {
  const listed = (await m.run(["list"])).out;
  const doctor = (await m.run(["doctor", "--offline"])).out;
  const home = new ReadHome({ env: personEnv({ OFS_HOME: m.home }) });
  const server = await startAppServer({
    home,
    port: 0,
    webRoot: PAGE_ROOT,
    offsetMinutes: () => 0,
  });
  try {
    const { id } = present(home.registered()[0], "the factory");
    const map = await json<FactoryMapResponse>(
      server.port,
      `/api/factory/${id}`,
    );
    return [
      ...listed.split("\n").filter((line) => line.startsWith("  behind: ")),
      ...doctor.split("\n").filter((line) => /^warn .* files: /.test(line)),
      ...map.diagnostics
        .filter(({ code }) => code === "factory/behind")
        .map(({ severity, message }) => `${severity}: ${message}`),
    ];
  } finally {
    await server.close();
    home.close();
  }
}

describe("a factory whose checkout is behind its remote branch", BESIDE, () => {
  it("is said to be by the command, the doctor and the page: how many commits and since when", async () => {
    const { upstream, local, m } = await cloned("old");
    commitAt(upstream, "README.md", "one\n", "2026-03-01T08:00:00Z");
    commitAt(upstream, "factory/a.md", "one\n", "2026-03-02T09:10:11Z");
    commitAt(upstream, "factory/a.md", "two\n", "2026-03-03T09:00:00Z");
    // Not fetched yet, and nobody asks the remote.
    expect(await said(m)).toEqual([]);
    gitIn(local, "fetch", "-q");
    const places = await said(m);
    expect(places).toHaveLength(3);
    for (const place of places)
      expect(place).toMatch(
        /the factory's files are old: behind origin\/main since 2026-03-02 09:10 UTC by 2 commits that change the factory, 3 with those that do not \(origin\/main as last fetched \d{4}-\d\d-\d\d \d\d:\d\d UTC\); new tasks run on the older files$/,
      );
    expect(JSON.parse((await m.run(["list", "--json"])).out)).toMatchObject([
      {
        behind: {
          upstream: "origin/main",
          commits: 2,
          missing: 3,
          since: "2026-03-02T09:10:11.000Z",
        },
      },
    ]);
    gitIn(local, "merge", "-q", "--ff-only", "origin/main");
    expect(await said(m)).toEqual([]);
  });

  it("is not said to be old for commits that change nothing of the factory", async () => {
    const { upstream, local, m } = await cloned("same");
    commitAt(upstream, "src/a.ts", "one\n", "2026-03-01T08:00:00Z");
    // A name that only starts like the factory's folder.
    commitAt(upstream, "factory-notes/a.md", "one\n", "2026-03-02T08:00:00Z");
    gitIn(local, "fetch", "-q");
    expect(gitIn(local, "rev-list", "--count", "main..origin/main")).toBe("2");
    expect(await said(m)).toEqual([]);
  });

  it("counts a folder beside it that its x-ofs.sources names", async () => {
    const { upstream, local, entry } = await cloned("shared");
    const yaml = join(upstream, "factory", "factory.yaml");
    expect(readFileSync(yaml, "utf8")).not.toMatch(/^x-ofs:/m);
    appendFileSync(yaml, "\nx-ofs:\n  sources:\n    - path: ../components\n");
    gitIn(upstream, "commit", "-q", "-am", "Name a source");
    gitIn(local, "pull", "-q");
    commitAt(upstream, "components/a.md", "one\n", "2026-03-01T08:00:00Z");
    gitIn(local, "fetch", "-q");
    expect(await sourceBehind(entry)).toMatchObject({ commits: 1 });
  });

  it("is compared by the branch it is read from, and not at all where that has no remote one", async () => {
    const { upstream, local, entry } = await cloned("branches");
    commitAt(upstream, "factory/a.md", "one\n", "2026-03-01T08:00:00Z");
    gitIn(local, "fetch", "-q");
    gitIn(local, "checkout", "-q", "--no-track", "-b", "mine");
    const from = (branch: string) =>
      sourceBehind({ ...entry, source: { branch } });
    expect(await from("main")).toMatchObject({ commits: 1 });
    // A task fetches this one before it reads it.
    expect(await from("origin/main")).toBeUndefined();
    expect(await sourceBehind(entry)).toBeUndefined();
    gitIn(local, "branch", "-q", "--set-upstream-to=main");
    expect(await sourceBehind(entry)).toBeUndefined();
    gitIn(local, "checkout", "-q", "--detach", "main");
    expect(await sourceBehind(entry)).toBeUndefined();
    expect(await sourceBehind({ path: temp("no-git") })).toBeUndefined();
  });

  it("says when the branch was fetched last, also by a fetch that found nothing new", async () => {
    const { upstream, local, entry } = await cloned("fetched");
    commitAt(upstream, "factory/a.md", "one\n", "2026-03-01T08:00:00Z");
    const at = async () =>
      Date.parse(present(await sourceBehind(entry), "behind").fetchedAt ?? "");
    const before = Math.floor(Date.now() / 1000) * 1000;
    // As the runtime fetches: git keeps only that the branch moved, to the second.
    gitIn(local, "fetch", "-q", "--no-write-fetch-head");
    const moved = await at();
    expect(moved).toBeGreaterThanOrEqual(before);
    gitIn(local, "fetch", "-q");
    expect(await at()).toBeGreaterThan(moved);
  });
});
