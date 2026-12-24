/** Which processes count as a git that may hold a lock (`src/registry/git-holders.ts`). */
import { describe, expect, it } from "vitest";
import { holdersOf, mayLock } from "../../src/registry/git-holders.js";

describe("the processes that may hold a lock", () => {
  it.each([
    ["git", "git commit -m x", true],
    ["git-remote-https", "git-remote-https origin", true],
    ["gitk", "gitk", false],
    ["node", "node git commit", false],
    ["git", "git -c core.fsmonitor= fsmonitor--daemon run", false],
    // As git 2.54 starts them itself.
    [
      "git",
      "/usr/libexec/git-core/git fsmonitor--daemon run --detach --ipc-threads=8",
      false,
    ],
    ["git", "git credential-cache--daemon /home/p/.cache/git/socket", false],
    ["git", "git credential-cache--daemon --debug /home/p/socket", false],
    ["git", "git commit -m about fsmonitor--daemon run", true],
    ["git", "git commit -m about fsmonitor--daemon run --detach --x=8", true],
  ])("%s as %s", (name, args, may) => {
    expect(mayLock(name, args)).toBe(may);
  });

  it("are not known on a system that does not show them", async () => {
    const holders = holdersOf("win32");
    expect(await holders.gits()).toBeUndefined();
    expect(await holders.openers("x")).toBeUndefined();
  });
});
