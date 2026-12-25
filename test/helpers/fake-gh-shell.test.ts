/**
 * `fakeGh`, which the tests of a delivery and of a landing are built on, says and records exactly what a test
 * scripted, on every system: it is a shell script on most and a copy of `node` on Windows.
 */
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { useTemp } from "../runtime/helpers.js";
import { fakeGh, type FakeGh } from "./fake-gh.js";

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
  const gh = fakeGh(temp("gh"), [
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
  const gh = fakeGh(temp("gh"), replies);
  const said = () => call(gh, ["pr", "list"]).out;
  expect([said(), said(), said()]).toEqual(["none", "one", "one"]);
  gh.script(replies);
  expect([said(), said()]).toEqual(["none", "one"]);
  // The calls before it stay in the log.
  expect(gh.calls().map((one) => one.reply)).toEqual([0, 1, 1, 0, 1]);
});

it("writes a download into the folder the call names", () => {
  const gh = fakeGh(temp("gh"), [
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

it("answers a call that waits for a file once the test writes it", async () => {
  const until = join(temp("until"), "it's there");
  const gh = fakeGh(temp("gh"), [{ match: ["api"], stdout: "now", until }]);
  const child = spawn("gh", ["api"], { env: { ...process.env, ...gh.env } });
  let out = "";
  child.stdout.on("data", (text: Buffer) => (out += text.toString()));
  const ended = new Promise((resolve) => child.on("close", resolve));
  // The call is recorded when it is made, and answered later.
  await vi.waitFor(() => expect(gh.calls()).toHaveLength(1), {
    timeout: 20_000,
    interval: 5,
  });
  expect(out).toBe("");
  writeFileSync(until, "");
  expect(await ended).toBe(0);
  expect(out).toBe("now");
});
