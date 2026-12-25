/**
 * `shellGh`, which the mending and landing tests are built on, says and records exactly what a test
 * scripted, on every system: it is a shell script on most and a copy of `node` on Windows.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { useTemp } from "../runtime/helpers.js";
import type { FakeGh } from "./fake-gh.js";
import { shellGh } from "./fake-gh-shell.js";

const temp = useTemp();

function call(gh: FakeGh, args: string[], cwd = temp("cwd"), env = {}) {
  const inherited = { ...process.env };
  for (const name of ["GH_TOKEN", "GH_HOST", "GITHUB_TOKEN"])
    delete inherited[name];
  const ran = spawnSync("gh", args, {
    cwd,
    encoding: "utf8",
    env: { ...inherited, ...gh.env, ...env },
  });
  return { code: ran.status, out: ran.stdout, err: ran.stderr };
}

/** What a shell would read as its own, in an argument or in an answer. */
const ODD = 'it\'s "$HOME" `id` \\n %s *\n\ttwo é\n';

it("answers word for word and records the call: its arguments, folder and identity", () => {
  const gh = shellGh(temp("gh"), [
    { match: ["api", ODD], stdout: ODD, stderr: `${ODD}!`, exitCode: 3 },
    { match: ["api"], stdout: "any\n" },
  ]);
  const cwd = temp("cwd");
  const env = { GH_TOKEN: ODD, GH_HOST: "example.test" };
  const odd = call(gh, ["api", ODD, "", "-f", "a=b c"], cwd, env);
  expect(odd).toEqual({ code: 3, out: ODD, err: `${ODD}!` });
  expect(call(gh, ["api"])).toEqual({ code: 0, out: "any\n", err: "" });
  const none = call(gh, ["pr", "list"]);
  expect(none.code).toBe(9);
  expect(none.err).toBe("fake gh: no scripted reply for: pr list\n");

  const calls = gh.calls();
  expect(calls[0]).toEqual({
    args: ["api", ODD, "", "-f", "a=b c"],
    cwd,
    reply: 0,
    env: { GH_TOKEN: ODD, GH_HOST: "example.test" },
  });
  expect(calls.map(({ args, reply }) => [args.length, reply])).toEqual([
    [5, 0],
    [1, 1],
    [2, -1],
  ]);
});

it("gives a one-shot reply once, and again after the test scripted anew", () => {
  const replies = [
    { match: ["pr", "list"], stdout: "none", once: true },
    { match: ["pr"], stdout: "one" },
  ];
  const gh = shellGh(temp("gh"), replies);
  const said = () => call(gh, ["pr", "list"]).out;
  expect([said(), said(), said()]).toEqual(["none", "one", "one"]);
  gh.script(replies);
  expect([said(), said()]).toEqual(["none", "one"]);
  // The calls before it stay in the log.
  expect(gh.calls().map((one) => one.reply)).toEqual([0, 1, 1, 0, 1]);
});

it("writes a download into the folder the call names", () => {
  const gh = shellGh(temp("gh"), [
    { match: ["run", "download", "8"], download: { name: "b", text: "" } },
    { match: ["run", "download"], download: { name: "a.json", text: ODD } },
  ]);
  const cwd = temp("cwd");
  mkdirSync(join(cwd, "there"));
  const args = ["run", "download", "7", "--dir", join("there", "new"), "-n"];
  expect(call(gh, args, cwd).code).toBe(0);
  expect(readFileSync(join(cwd, "there", "new", "a.json"), "utf8")).toBe(ODD);
  expect(gh.calls()[0]?.args).toEqual(args);
  // An empty file is a file too.
  expect(call(gh, ["run", "download", "8", "--dir", "there"], cwd).code).toBe(
    0,
  );
  expect(readFileSync(join(cwd, "there", "b"), "utf8")).toBe("");
});
