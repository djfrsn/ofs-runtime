/**
 * Which remote a delivery pushes to, and the host `ofs doctor` checks `gh` against
 * (docs/delivery.md): the same rule answers both — `origin`, else the checkout's only remote —
 * so the host doctor reports is the host the push would use.
 */
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { deliveryHost } from "../../src/deliver/doctor.js";
import {
  chooseRemoteName,
  deliveryTarget,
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

describe("the host ofs doctor checks gh against", () => {
  it("is the host of origin", async () => {
    const dir = checkout({ origin: "git@github.com:example/demo-app.git" });
    expect(await deliveryHost(dir)).toBe("github.com");
  });

  // A delivery from such a checkout pushes to `upstream`, so that is the host to be signed in
  // for; taking `origin`'s (or none) would check the wrong one.
  it("is the host of the only remote when it is not named origin", async () => {
    const dir = checkout({ upstream: "https://gitlab.example.com/a/b.git" });
    expect(await deliveryHost(dir)).toBe("gitlab.example.com");
  });

  it("is none for a local remote, several remotes without origin, or no remote", async () => {
    const local = checkout({ origin: temp("bare") });
    expect(await deliveryHost(local)).toBeUndefined();
    const several = checkout({
      upstream: "https://github.com/a/b.git",
      fork: "https://github.com/c/b.git",
    });
    expect(await deliveryHost(several)).toBeUndefined();
    const none = checkout({ origin: "https://github.com/a/b.git" });
    git(none, "remote", "remove", "origin");
    expect(await deliveryHost(none)).toBeUndefined();
  });
});

/** The target of a delivery from `dir`, for a task whose log names `example/demo-app`. */
function target(dir: string) {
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
    spec: { base: "main", draft: false, review: false, ready: false },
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

  it("is refused when only the push address is a local path", async () => {
    const dir = checkout({ origin: "git@github.com:example/demo-app.git" });
    git(dir, "remote", "set-url", "--push", "origin", "/somewhere/else.git");
    expect(await target(dir)).toMatchObject({
      problem: { cause: "no-remote" },
    });
  });
});
