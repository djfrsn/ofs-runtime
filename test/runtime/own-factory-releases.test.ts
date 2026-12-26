// @module-tag data
/**
 * How a tested commit of main becomes a release with nobody doing anything (docs/releasing.md), from
 * the poll of the automation `releases` to the tag: a copy of `factory/`, a bare repository as the
 * remote and a fake `gh` that lists the runs of main. The same with another release system in its
 * place, in this factory and in `examples/release-please-factory`. What the release itself holds is in
 * `test/factory/release.test.ts`.
 */
import {
  cpSync,
  existsSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { stringify } from "yaml";
import { readTaskLog } from "../../src/exec/log.js";
import { Store } from "../../src/exec/store.js";
import { forge, type MadeRun, onWindows } from "../factory/main-forge.js";
import { releaseRepos, VERSION_FILES } from "../factory/release-setup.js";
import { useBuiltCli } from "../helpers/built-cli.js";
import {
  git,
  makeDeliveryRepos,
  mapRoles,
  setupGh,
} from "../helpers/delivery.js";
import type { GhReply } from "../helpers/fake-gh.js";
import { commitAgain, putOn } from "../helpers/repo-again.js";
import { copyCheckout } from "../helpers/repo-template.js";
import {
  FACTORY,
  factoryCopy,
  LANDING_SEED,
  readFactoryYaml,
} from "./own-factory-yaml.js";
import { cli, fakeDrivers, present, useTemp } from "./helpers.js";

const temp = useTemp();
const { entry } = useBuiltCli("modules");
const EXAMPLE = fileURLToPath(
  new URL("../../examples/release-please-factory", import.meta.url),
);

const SEED = {
  ...LANDING_SEED,
  ...VERSION_FILES,
  ".gitignore": "test-output/\n",
  ...Object.fromEntries(
    ["plans.mjs", "release.mjs", "tested.mjs"].map((name) => [
      `factory/release/${name}`,
      readFileSync(join(FACTORY, "release", name), "utf8"),
    ]),
  ),
};

/** The factory with this automation alone, and another command for the release when one is given. */
function ownFactory(command?: string): string {
  const root = factoryCopy(temp("factory"), join(temp("checks"), "log"));
  rmSync(join(root, "automations"), { recursive: true });
  const releases = "automations/releases";
  cpSync(join(FACTORY, releases), join(root, releases), { recursive: true });
  if (command === undefined) return root;
  const file = join(root, "factory.yaml");
  const doc = readFactoryYaml(file);
  const run = present(doc.blueprint.stages["release"]?.["x-ofs"]?.run, "run");
  run["command"] = command;
  writeFileSync(file, stringify(doc));
  return root;
}

/** A machine that watches a remote whose main holds v0.3.0. */
async function machine(factory: string, name: string, repository: string) {
  const home = temp("home");
  const [, repo = ""] = repository.split("/");
  const { remote, checkout } = makeDeliveryRepos(
    temp("remote"),
    temp("checkout"),
    SEED,
    repo,
  );
  git(checkout, "config", "user.name", "ofs-test");
  git(checkout, "config", "user.email", "ofs-test@example.invalid");
  const other = copyCheckout(join(temp("other"), "work"), SEED, remote);
  git(other, "tag", "-a", "v0.3.0", "-m", "made by hand");
  git(other, "push", "-q", "origin", "v0.3.0");
  mapRoles(home, ["reporter"]);
  const registered = await cli(
    ["register", factory, "--checkout", `${repository}=${checkout}`],
    { home },
  );
  expect(registered.code, registered.out + registered.err).toBe(0);
  const gh = setupGh(temp("gh"), home, []);

  // This build's `ofs` and a stand-in for `npx`, as the commands of the runtime find them.
  const bin = temp("bin");
  const npx = join(bin, "npx.log");
  const programs = {
    ofs: `exec "${process.execPath}" "${entry()}" "$@"`,
    npx: `echo "$(git rev-parse HEAD) $*" >> "${npx.replaceAll("\\", "/")}"`,
  };
  for (const [program, line] of Object.entries(programs))
    writeFileSync(join(bin, program), `#!/bin/sh\n${line}\n`, { mode: 0o755 });
  writeFileSync(
    join(bin, "ofs.cmd"),
    `@"${process.execPath}" "${entry()}" %*\r\n`,
  );
  const path = `${bin}${delimiter}${gh.env["PATH"] ?? ""}`;
  let now = Date.parse("2026-12-25T10:01:00Z");
  const drivers = fakeDrivers([]);
  return {
    remote,
    npx,
    land: (message: string) => {
      commitAgain(other, { "log.txt": `${message}\n` }, message);
      return putOn(remote, other);
    },
    says: (replies: readonly GhReply[]) => {
      gh.script(replies);
    },
    /** The runner works until nothing is due any more; each call is ten minutes later. */
    go: async () => {
      const ran = await cli(["start", "--drain"], {
        home,
        cwd: checkout,
        driverFactory: drivers.factory,
        env: { ...gh.env, PATH: path, Path: path },
        runtime: { now: () => now, pollMs: 1 },
      });
      now += 600_000;
      return ran.out + ran.err;
    },
    tasks: () => {
      const store = Store.open(
        { name, root: factory },
        { env: { OFS_HOME: home } },
      );
      try {
        return store
          .listTasks()
          .map((task) => ({ ...task, log: readTaskLog(store, task.id) }));
      } finally {
        store.close();
      }
    },
    tags: () => git(remote, "tag", "--sort=v:refname").split("\n"),
  };
}

const own = (factory: string) =>
  machine(factory, "ofs-runtime", "gigabrain-os/ofs-runtime");

describe("the automation releases", () => {
  it("AC1, AC2: makes one release of what was tested together, none of a red run, and none twice", async () => {
    const at = await own(ownFactory());
    const runs: MadeRun[] = [];
    const tested = (sha: string, red?: MadeRun["red"]) => {
      runs.unshift({ id: runs.length + 1, sha, ...(red && { red }) });
      at.says(forge({ main: runs }));
    };
    at.says(forge({}));
    await at.go();
    at.land("One (#1)");
    const broken = at.land("Two (#2)");
    tested(broken, [onWindows("test/cli/greet.test.ts")]);
    await at.go();
    expect(at.tags()).toEqual(["v0.3.0"]);
    expect(at.tasks()).toEqual([]);

    at.land("Mend it (#3)");
    const green = at.land("Four (#4)");
    tested(green);
    const late = at.land("Five (#5)");
    const said = await at.go();
    const [task, ...others] = at.tasks();
    expect(others).toEqual([]);
    expect(task?.status, said + JSON.stringify(task?.log.slice(-8))).toBe(
      "completed",
    );
    expect(at.tags()).toEqual(["v0.3.0", "v0.3.1"]);
    expect(git(at.remote, "rev-parse", "v0.3.1^{commit}^")).toBe(green);
    expect(git(at.remote, "rev-parse", "main")).toBe(late);
    const body = "--format=%(contents:body)";
    const notes = git(at.remote, "tag", "-l", body, "v0.3.1");
    expect(notes).toContain(
      "- One (#1)\n- Two (#2)\n- Mend it (#3)\n- Four (#4)",
    );
    expect(notes).not.toContain("Five");
    const attached = task?.log.find((e) => e.type === "document.attached");
    expect(attached?.payload).toMatchObject({ name: "release-notes.md" });

    await at.go();
    expect(at.tasks()).toHaveLength(1);
    tested(late);
    await at.go();
    expect(at.tags()).toEqual(["v0.3.0", "v0.3.1", "v0.3.2"]);
  }, 180_000);

  it("AC8: runs a team's own command on the tested commit, and nothing of ours", async () => {
    const log = join(temp("log"), "ran").replaceAll("\\", "/");
    const at = await own(ownFactory(`git rev-parse HEAD >> "${log}"`));
    at.says(forge({}));
    await at.go();
    const tested = at.land("One (#1)");
    at.land("Two (#2)");
    at.says(forge({ main: [{ id: 1, sha: tested }] }));
    const said = await at.go();
    expect(at.tasks()[0]?.status, said).toBe("completed");
    expect(readFileSync(log, "utf8")).toBe(`${tested}\n`);
    expect(at.tags()).toEqual(["v0.3.0"]);
  }, 180_000);
});

const PLAN = `
plan: a
goal: A goal
groups:
- group: g
  tasks:
  - key: X-a
    title: A
releases:
- needs: [g]
  when: tested
  raises: middle
`;

it("AC4: reads the plan files with the built runtime, as the stage does", () => {
  // The scripts beside a build, as they stand in a task's worktree.
  const tree = temp("built");
  cpSync(FACTORY, join(tree, "factory"), { recursive: true });
  symlinkSync(dirname(dirname(entry())), join(tree, "dist"), "junction");
  const script = join(tree, "factory/release/release.mjs");
  const at = releaseRepos(temp("release"), script);
  at.plan({ "1.yaml": PLAN });
  at.on(at.land("One (#1)\n\nTicket: X-a"));
  const ran = at.run();
  expect(ran.code, ran.err).toBe(0);
  expect(at.tags()).toEqual(["v0.3.0", "v0.4.0"]);
  expect(at.notes("v0.4.0")).toContain("Plan-Entry: a/g");
});

describe("examples/release-please-factory", () => {
  it("holds the file of this factory that finds the commit", () => {
    const file = "release/tested.mjs";
    expect(readFileSync(join(EXAMPLE, file), "utf8")).toBe(
      readFileSync(join(FACTORY, file), "utf8"),
    );
  });

  it("AC8: runs Release Please on the tested commit", async () => {
    const root = join(temp("factory"), "factory");
    cpSync(EXAMPLE, root, { recursive: true });
    const at = await machine(
      root,
      "release-please-factory",
      "example/demo-app",
    );
    const tested = at.land("feat: one (#1)");
    at.land("fix: two (#2)");
    at.says([
      { match: ["run", "list"], stdout: `${tested}\n` },
      { match: ["auth", "token"], stdout: "a-token\n" },
    ]);
    await at.go();
    const said = await at.go();
    expect(at.tasks()[0]?.status, said).toBe("completed");
    expect(existsSync(at.npx), said).toBe(true);
    const ran = readFileSync(at.npx, "utf8").trim().split("\n");
    expect(ran).toEqual([
      expect.stringContaining(`${tested} --yes release-please@17 github-`),
      expect.stringContaining(`${tested} --yes release-please@17 release-pr`),
    ]);
    expect(at.tags()).toEqual(["v0.3.0"]);
  }, 180_000);
});
