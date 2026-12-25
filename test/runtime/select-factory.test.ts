/**
 * The factory a command acts on, in a checkout this machine maps (D-delivery-tests-3): its remotes
 * are read only where they can change the answer. The other rules are in `registry.test.ts`.
 */
import { join } from "node:path";
import { expect, it } from "vitest";
import { selectFactory } from "../../src/registry/registry.js";
import { cli, gitIn, makeRepo, useTemp, writeFactory } from "./helpers.js";

const temp = useTemp();

it("takes the one registered factory a mapped checkout belongs to, whatever its remotes say", async () => {
  const home = temp("home");
  const env = { ...process.env, OFS_HOME: home };
  const only = writeFactory(temp("only"), {
    name: "only-factory",
    repositories: [{ owner: "acme-test", name: "shared" }],
  });
  const checkout = makeRepo(join(temp("mapped"), "shared"), "/a/path.git");
  const map = ["--checkout", `acme-test/shared=${checkout}`];
  expect((await cli(["register", only, ...map], { home })).code).toBe(0);
  expect((await selectFactory({ cwd: checkout, env })).name).toBe(
    "only-factory",
  );
  // With a second factory the remote still counts beside the mapping: both drive it.
  const second = writeFactory(temp("second"), {
    name: "second-factory",
    repositories: [{ owner: "acme-test", name: "other" }],
  });
  expect((await cli(["register", second], { home })).code).toBe(0);
  expect((await selectFactory({ cwd: checkout, env })).name).toBe(
    "only-factory",
  );
  const url = "https://github.com/acme-test/other.git";
  gitIn(checkout, "remote", "set-url", "origin", url);
  await expect(selectFactory({ cwd: checkout, env })).rejects.toThrow(
    /several registered factories drive github.com\/acme-test\/other/,
  );
});
