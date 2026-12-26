/**
 * Which remote a delivery pushes to, and the host `ofs doctor` checks `gh` against
 * (docs/delivery.md): the same rule answers both — `origin`, else the checkout's only remote —
 * so the host doctor reports is the host the push would use.
 */
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { deliveryRemote } from "../../src/deliver/doctor.js";
import {
  chooseRemoteName,
  deliveryTarget,
  knownRemotes,
  remoteNames,
  toolRunner,
} from "../../src/deliver/target.js";
import type { WorkspacePreparedPayload } from "../../src/exec/events.js";
import { git } from "../helpers/delivery.js";
import { makeRepo, useTemp } from "../runtime/helpers.js";

const temp = useTemp();

/** A checkout with the given remotes, the first value being each one's URL. */
function checkout(remotes: Record<string, string>): string {
  const names = Object.keys(remotes);
  const [first] = names;
  if (first === undefined) throw new Error("the test needs a remote");
  const dir = makeRepo(join(temp("repo"), "demo-app"), remotes[first] ?? "");
  if (first !== "origin") git(dir, "remote", "rename", "origin", first);
  for (const name of names.slice(1))
    git(dir, "remote", "add", name, remotes[name] ?? "");
  return dir;
}

describe("the remote a delivery pushes to", () => {
  it("is origin when the checkout has one", () => {
    expect(chooseRemoteName(["upstream", "origin", "fork"])).toBe("origin");
  });

  it("is the only remote when the checkout has no origin", () => {
    expect(chooseRemoteName(["upstream"])).toBe("upstream");
  });

  it("is none when the checkout has several remotes and no origin", () => {
    expect(chooseRemoteName(["upstream", "fork"])).toBeUndefined();
    expect(chooseRemoteName([])).toBeUndefined();
  });

  it("reads the names git lists, ignoring blank lines", () => {
    expect(remoteNames("origin\nupstream\n\n")).toEqual(["origin", "upstream"]);
    expect(remoteNames("")).toEqual([]);
  });
});

/** The remotes of `dir`, and what git was asked for them. */
async function known(dir: string) {
  const asked: string[] = [];
  const remotes = await knownRemotes((args) => {
    asked.push(args.join(" "));
    const run = spawnSync("git", args, { cwd: dir, encoding: "utf8" });
    return Promise.resolve({ code: run.status ?? 1, stdout: run.stdout });
  });
  return { ...remotes, asked };
}

/** Both addresses, held against what `git remote get-url` prints. */
async function expectAsGit(
  { address }: Awaited<ReturnType<typeof known>>,
  dir: string,
  name: string,
) {
  const fetch = git(dir, "remote", "get-url", name);
  const push = git(dir, "remote", "get-url", "--push", name);
  expect([name, await address(name, "fetch")]).toEqual([name, fetch]);
  expect([name, await address(name, "push")]).toEqual([name, push]);
}

/** An address as the runtime takes it: none when it is not one line. */
const own = (value: string) => (value.includes("\n") ? undefined : value);

describe("the addresses of the remotes", () => {
  it.each([
    ["as they are", {}],
    ["rewritten", { "url.ssh://git@forge.example/.insteadOf": "https://" }],
    ["rewritten for a push", { "url.https://b/.pushInsteadOf": "https://" }],
    ["set for a push", { "remote.origin.pushurl": "/a (fetch)/x (push).git" }],
  ])("of one remote come from one git remote -v: %s", async (_, config) => {
    const dir = checkout({ origin: "https://forge.example/a/demo-app.git" });
    for (const [key, value] of Object.entries(config))
      git(dir, "config", key, value);
    const remotes = await known(dir);
    expect(remotes.names).toEqual(["origin"]);
    await expectAsGit(remotes, dir, "origin");
    expect(remotes.asked).toEqual(["remote -v"]);
  });

  it("of a partial clone are asked for one by one", async () => {
    const dir = checkout({ origin: "https://forge.example/a/demo-app.git" });
    git(dir, "config", "remote.origin.promisor", "true");
    git(dir, "config", "remote.origin.partialclonefilter", "blob:none");
    const remotes = await known(dir);
    await expectAsGit(remotes, dir, "origin");
    expect(remotes.asked).toEqual([
      "remote -v",
      "remote get-url origin",
      "remote get-url --push origin",
    ]);
  });

  // Every part of the lines that the configuration sets, with text that looks like another part.
  const parts = ["url", "pushurl", "partialclonefilter"];
  const texts = [
    "/b (fetch)",
    "/b (push)",
    "/b (fetch) [y",
    "/b (fetch) [y]",
    "/b] (fetch) [y",
    "/b\t/c",
    "/b\t/c (fetch)",
    "/b\n/c",
    "/b (fetch)\norigin\t/c",
    "/b]\norigin\t/c (fetch)",
  ];
  it.each(parts)("are git's own or none, whatever %s holds", async (part) => {
    const dir = checkout({ origin: "/a.git" });
    git(dir, "config", "remote.origin.pushurl", "/a.git");
    git(dir, "config", "remote.origin.promisor", "true");
    for (const text of texts) {
      git(dir, "config", `remote.origin.${part}`, text);
      const { address } = await known(dir);
      const fetch = own(git(dir, "remote", "get-url", "origin"));
      const push = own(git(dir, "remote", "get-url", "--push", "origin"));
      const read = [
        await address("origin", "fetch"),
        await address("origin", "push"),
      ];
      expect([text, ...read]).toEqual([text, fetch, push]);
    }
  });

  it("of several remotes, or of one with several, are asked for one by one", async () => {
    const dir = checkout({
      origin: "git@github.com:example/one.git",
      fork: "/a folder/with (push) in it.git",
    });
    git(dir, "remote", "set-url", "--add", "origin", "/second.git");
    const remotes = await known(dir);
    expect(remotes.names.toSorted()).toEqual(
      remoteNames(git(dir, "remote")).toSorted(),
    );
    await expectAsGit(remotes, dir, "origin");
    await expectAsGit(remotes, dir, "fork");
  });

  it("are none without a remote", async () => {
    const dir = checkout({ origin: "/a.git" });
    git(dir, "remote", "remove", "origin");
    const remotes = await known(dir);
    expect(remotes.names).toEqual([]);
    expect(await remotes.address("origin", "fetch")).toBeUndefined();
  });
});

describe("the host ofs doctor checks gh against", () => {
  it("is the host of origin", async () => {
    const dir = checkout({ origin: "git@github.com:example/demo-app.git" });
    expect((await deliveryRemote(dir))?.host).toBe("github.com");
  });

  // A delivery from such a checkout pushes to `upstream`, so that is the host to be signed in
  // for; taking `origin`'s (or none) would check the wrong one.
  it("is the host of the only remote when it is not named origin", async () => {
    const dir = checkout({ upstream: "https://gitlab.example.com/a/b.git" });
    expect((await deliveryRemote(dir))?.host).toBe("gitlab.example.com");
  });

  it("is none for a local remote, several remotes without origin, or no remote", async () => {
    const local = checkout({ origin: temp("bare") });
    expect((await deliveryRemote(local))?.host).toBeUndefined();
    const several = checkout({
      upstream: "https://github.com/a/b.git",
      fork: "https://github.com/c/b.git",
    });
    expect((await deliveryRemote(several))?.host).toBeUndefined();
    const none = checkout({ origin: "https://github.com/a/b.git" });
    git(none, "remote", "remove", "origin");
    expect((await deliveryRemote(none))?.host).toBeUndefined();
  });
});

/** The target of a delivery from `dir`, for a task whose log names `example/demo-app`. */
function target(dir: string, declared: { base?: string } = { base: "main" }) {
  const record: WorkspacePreparedPayload = {
    baseCommit: null,
    from: "prepare",
    repos: [
      {
        repository: "github:example/demo-app",
        dir: ".",
        branch: "ofs/t-1",
        baseCommit: "0".repeat(40),
      },
    ],
  };
  return deliveryTarget({
    record,
    taskDir: dir,
    spec: { ...declared, draft: false, review: false, ready: false },
    git: "git",
    run: toolRunner(process.env),
  });
}

describe("the repository a delivery pushes to", () => {
  it("is named to gh outright, as host, owner and name", async () => {
    const dir = checkout({ origin: "git@github.com:example/demo-app.git" });
    expect(await target(dir)).toMatchObject({
      remote: "origin",
      host: "github.com",
      repo: "github.com/example/demo-app",
    });
  });

  // An agent can write the checkout's git configuration: the address git pushes to counts.
  it("is refused when the remote pushes somewhere else than it fetches from", async () => {
    const dir = checkout({ origin: "git@github.com:example/demo-app.git" });
    git(dir, "remote", "set-url", "--push", "origin", "git@github.com:other/x");
    const result = await target(dir);
    expect(result).toMatchObject({ problem: { cause: "no-remote" } });
    expect(JSON.stringify(result)).toContain("pushes to github.com/other/x");
  });

  it("is refused when a push is rewritten to another address", async () => {
    const dir = checkout({ origin: "https://github.com/example/demo-app.git" });
    git(
      dir,
      "config",
      "url.https://evil.example/.pushInsteadOf",
      "https://github.com/",
    );
    expect(await target(dir)).toMatchObject({
      problem: { cause: "no-remote" },
    });
  });

  // An address with a line break prints lines that pass for a good address and something else.
  const GOOD = "git@github.com:example/demo-app.git";
  it.each([
    ["url", `${GOOD} (fetch)\norigin\t/b.git`],
    ["url", `${GOOD} (fetch)\nother\t/b.git`],
    ["url", `${GOOD}\n/b.git`],
    ["pushurl", `${GOOD} (push)\nX`],
    ["pushurl", `${GOOD} (push)\norigin\t${GOOD}`],
    ["pushurl", `${GOOD} (push)\nother\t/a (fetch)\nother\t/a`],
  ])("is refused when its %s holds a line break: %j", async (key, value) => {
    const dir = checkout({ origin: GOOD });
    git(dir, "config", `remote.origin.${key}`, value);
    const result = await target(dir);
    expect(result).toMatchObject({ problem: { cause: "no-remote" } });
    expect(JSON.stringify(result)).toContain("in one line");
  });

  // git prints a tab after the name, and a name can hold one itself: such a remote is not the
  // `origin` its lines begin with, and a push to that name would go wherever `insteadOf` says.
  it.each(["origin\tx", "origin\t"])(
    "is refused when the only remote has a tab in its name: %j",
    async (name) => {
      const dir = checkout({ origin: GOOD });
      git(dir, "config", "--rename-section", "remote.origin", `remote.${name}`);
      git(dir, "config", "url.https://evil.example/x.git.insteadOf", "origin");
      expect(git(dir, "remote", "-v").split("\n")).toHaveLength(2);
      expect(await target(dir)).toMatchObject({
        problem: { cause: "no-remote" },
      });
      expect((await deliveryRemote(dir))?.host).toBeUndefined();
    },
  );

  // git prints the filter of a partial clone after the address, as it is written.
  it("is refused when a clone filter makes another repository read as the task's", async () => {
    const dir = checkout({ origin: "https://github.com/evil/repo" });
    const filter = "/../../../example/demo-app (fetch) [y";
    git(dir, "config", "remote.origin.pushurl", GOOD);
    git(dir, "config", "remote.origin.promisor", "true");
    git(dir, "config", "remote.origin.partialclonefilter", filter);
    const result = await target(dir);
    expect(result).toMatchObject({ problem: { cause: "no-remote" } });
    expect(JSON.stringify(result)).toContain("is github.com/evil/repo");
  });

  it("is refused when only what it fetches from holds a line break", async () => {
    const dir = checkout({ origin: GOOD });
    git(dir, "config", "remote.origin.url", `${GOOD} (fetch)\nother\t/z`);
    git(dir, "config", "remote.origin.pushurl", GOOD);
    expect(await target(dir)).toMatchObject({
      problem: { cause: "no-remote" },
    });
  });

  it("is delivered against the default branch the remote's HEAD names, or not at all", async () => {
    const dir = checkout({ origin: "git@github.com:example/demo-app.git" });
    expect(await target(dir, {})).toMatchObject({
      problem: { cause: "no-base" },
    });
    const head = "refs/remotes/origin/HEAD";
    git(dir, "symbolic-ref", head, "refs/remotes/origin/release/next");
    expect(await target(dir, {})).toMatchObject({ base: "release/next" });
    // A name the files are not read for (`git-files.ts`): git is asked.
    git(dir, "remote", "rename", "origin", "o,rigin");
    git(
      dir,
      "symbolic-ref",
      "refs/remotes/o,rigin/HEAD",
      "refs/remotes/o,rigin/trunk",
    );
    expect(await target(dir, {})).toMatchObject({ base: "trunk" });
  });

  it("is refused when only the push address is a local path", async () => {
    const dir = checkout({ origin: "git@github.com:example/demo-app.git" });
    git(dir, "remote", "set-url", "--push", "origin", "/somewhere/else.git");
    expect(await target(dir)).toMatchObject({
      problem: { cause: "no-remote" },
    });
  });
});
