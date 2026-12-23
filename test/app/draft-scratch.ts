/**
 * A factory in a scratch git repository whose `origin` is a bare repository in a temporary folder,
 * with the tests' fake `gh`: what publishing a draft is tested on. Nothing here can reach a real
 * remote, and the helper asserts so before it returns.
 */
import { isAbsolute, join } from "node:path";
import { expect } from "vitest";
import { registerFactory } from "../../src/registry/registry.js";
import { passFakeGh } from "../helpers/delivery.js";
import { createsPr, fakeGh, type FakeGh } from "../helpers/fake-gh.js";
import { gitIn, personEnv, writeFactory } from "../runtime/helpers.js";

export const DRAFT_PR_URL = "https://github.com/example/drafts/pull/7";

export interface Scratch {
  home: string;
  /** The person's working copy, with the factory at its root. */
  repo: string;
  /** The bare repository that is its `origin`; undefined for a repository without a remote. */
  remote: string | undefined;
  gh: FakeGh;
  name: string;
}

/** A factory in a git repository of its own, registered in a home of its own. */
export async function scratch(
  temp: (prefix: string) => string,
  name: string,
  options: { remote?: boolean; gh?: boolean } = {},
): Promise<Scratch> {
  const home = temp("home");
  const repo = writeFactory(temp("repo"), { name, repositories: [] });
  gitIn(repo, "init", "-q", "-b", "main");
  gitIn(repo, "add", "-A");
  gitIn(repo, "commit", "-q", "-m", "the factory");
  let remote: string | undefined;
  if (options.remote !== false) {
    remote = join(temp("remote"), "drafts.git");
    gitIn(repo, "clone", "-q", "--bare", repo, remote);
    gitIn(repo, "remote", "add", "origin", remote);
    gitIn(repo, "fetch", "-q", "origin");
    gitIn(repo, "remote", "set-head", "origin", "main");
    // The one thing that keeps a publish of these tests on this machine.
    expect(
      isAbsolute(gitIn(repo, "remote", "get-url", "--push", "origin")),
    ).toBe(true);
  }
  await registerFactory(repo, { env: personEnv({ OFS_HOME: home }) });
  const gh = fakeGh(temp("gh"), [createsPr(DRAFT_PR_URL)], {
    found: options.gh !== false,
  });
  passFakeGh(home, gh);
  return { home, repo, remote, gh, name };
}
