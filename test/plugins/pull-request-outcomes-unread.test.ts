/**
 * The pull request outcomes example when it cannot read what it asks for
 * (examples/plugins/pull-request-outcomes/README.md, "When something cannot be read"): the values say
 * why they are not known, what was known stays, and the job goes on or fails by the rule. As in
 * `pull-request-outcomes.test.ts`, the plugin runs in the test's process and nothing opens a
 * connection.
 */
import { afterEach, describe, expect, it } from "vitest";
import { useTemp } from "../runtime/helpers.js";
import { MadeUpGitHub, sha, TOKEN } from "./made-up-github.js";
import {
  created,
  DAY,
  delivered,
  HOUR,
  MINUTE,
  OutcomesHost,
} from "./outcomes-host.js";

const temp = useTemp();
const hosts: OutcomesHost[] = [];
afterEach(() => {
  for (const host of hosts.splice(0)) host.close();
});

const NOW = Date.parse("2026-03-06T09:00:00.000Z");
const ago = (ms: number) => new Date(NOW - ms).toISOString();

/** Of `acme/shop`: 1 is merged, 2 is open, and 3 is merged; each is of the task of its number. */
async function setup() {
  const github = new MadeUpGitHub();
  const host = new OutcomesHost({
    env: { OFS_HOME: temp("home") },
    factory: "made-up",
    github,
    now: NOW,
  });
  hosts.push(host);
  const merged = (n: number) => ({ at: ago(DAY - n * MINUTE), sha: sha(n) });
  const by = { by: "dana", state: "APPROVED", at: ago(DAY + HOUR) };
  const from = ago(2 * DAY);
  for (const n of [1, 3]) {
    github.pull(`acme/shop#${n}`, {
      created: from,
      merged: merged(n),
      reviews: [by],
    });
    github.commit(merged(n).at, sha(n), `Change ${n} (#${n})`);
  }
  github.pull("acme/shop#2", { created: from, reviews: [by] });
  await host.deliver(
    [1, 2, 3].flatMap((n) => [
      created(`t-${n}`, ago(2 * DAY + HOUR)),
      delivered(`t-${n}`, from, `acme/shop#${n}`),
    ]),
  );
  return { github, host };
}

/** What each measure that GitHub decides says of a task: a value, or why there is none. */
const NAMES = [
  "shipped",
  "abandoned",
  "open-to-first-review",
  "first-review-to-shipped",
  "reverted",
] as const;
const says = (host: OutcomesHost, task: string) =>
  NAMES.map((name) => {
    const record = host.value(name, task);
    return record?.value ?? record?.unknown;
  });
const each = (words: unknown) => NAMES.map(() => words);

const REFUSED = 'github.com refused the credential "token" (401)';
const MERGED = [1, 0, 23 * HOUR, expect.any(Number), 0];

/** Every number as Metrics shows it. */
const numbers = (host: OutcomesHost) =>
  (["opened", "request-to-open", ...NAMES] as const).map((name) =>
    host.number(name),
  );

describe("a credential that is refused", () => {
  it("is the reason of every value, and the job fails from the second time on", async () => {
    const { host } = await setup();
    host.token = "another-token";
    await host.run();
    for (const task of ["t-1", "t-2", "t-3"])
      expect(says(host, task)).toEqual(each(REFUSED));
    expect(host.number("shipped")).toEqual({
      value: null,
      counted: 0,
      without: 3,
    });
    expect(host.number("opened").value).toBe(3);
    await expect(host.run()).rejects.toThrow(REFUSED);

    // A person sets another, and the job goes on.
    host.token = TOKEN;
    await host.runAll();
    expect(says(host, "t-1")).toEqual(MERGED);
    expect(host.number("shipped").value).toBe(2);
    // Refused once more, it is written down again before the job fails.
    host.token = "another-token";
    await host.run();
    await expect(host.run()).rejects.toThrow(REFUSED);
  });

  it("changes no number that was known", async () => {
    const { host } = await setup();
    await host.runAll();
    const before = numbers(host);
    host.token = "another-token";
    await host.run();
    expect(numbers(host)).toEqual(before);
    expect(host.value("shipped", "t-2")?.unknown).toMatch(/still open/);
  });
});

describe("an address that does not answer", () => {
  it("is the reason of every value; the job goes on, and all is there when it answers again", async () => {
    const { github, host } = await setup();
    github.instead = () =>
      Object.assign(new TypeError("fetch failed"), {
        cause: { code: "ENOTFOUND" },
      });
    // Six times is more than the failures after which the host pauses a plugin.
    for (let run = 0; run < 6; run += 1) {
      github.asked.length = 0;
      await host.run();
      expect(github.asked).toHaveLength(1);
      host.now += 15 * MINUTE;
    }
    for (const task of ["t-1", "t-2", "t-3"])
      expect(says(host, task)).toEqual(
        each("github.com did not answer (ENOTFOUND)"),
      );
    github.instead = () => undefined;
    await host.runAll();
    expect(says(host, "t-1")).toEqual(MERGED);
    expect(host.number("shipped").value).toBe(2);
  });

  it("changes no number that was known", async () => {
    const { github, host } = await setup();
    await host.runAll();
    const before = numbers(host);
    github.instead = () => new TypeError("fetch failed");
    await host.run();
    expect(numbers(host)).toEqual(before);
  });

  it("keeps no other repository from its turn when only one of them never answers", async () => {
    const { github, host } = await setup();
    github.pull("acme/zoo#1", {
      created: ago(DAY),
      merged: { at: ago(HOUR), sha: sha(9) },
    });
    github.commit(ago(HOUR), sha(9), "Animals (#1)", "acme/zoo@main");
    await host.deliver([delivered("t-9", ago(DAY), "acme/zoo#1")]);
    github.instead = (path) =>
      path.includes("/acme/shop/") ? new TypeError("fetch failed") : undefined;
    await host.run();
    await host.run();
    expect(host.value("shipped", "t-9")?.value).toBe(1);
  });

  it("is said to be no address when the setting holds none that a token may be sent to", async () => {
    const { github, host } = await setup();
    host.address = "http://github.example";
    await host.run();
    expect(github.asked).toEqual([]);
    expect(says(host, "t-1")).toEqual(each(expect.stringMatching(/https/)));
  });
});

const waits = () =>
  new Response('{"message":"You have exceeded a secondary rate limit"}', {
    status: 429,
    headers: { "retry-after": "60" },
  });

describe("a request for which GitHub always asks to wait", () => {
  it("holds up no other pull request when it is about one", async () => {
    const { github, host } = await setup();
    github.instead = (path) =>
      path.includes("/pulls/1") ? waits() : undefined;
    for (let run = 0; run < 3; run += 1) {
      await host.run();
      host.now += 15 * MINUTE;
    }
    expect(host.value("shipped", "t-1")?.unknown).toMatch(/asked to wait/);
    expect(host.value("shipped", "t-3")?.value).toBe(1);
  });

  it("is not needed to find a revert when it is about what the branch gained", async () => {
    const { github, host } = await setup();
    await host.runAll();
    const reverts = `Undo\n\nThis reverts commit ${sha(1)}.`;
    github.commit(new Date(host.now).toISOString(), sha(7), reverts);
    github.instead = (path) =>
      path.includes("/compare/") ? waits() : undefined;
    for (let run = 0; run < 3; run += 1) {
      host.now += 15 * MINUTE;
      await host.run();
    }
    expect(host.value("reverted", "t-1")?.value).toBe(1);
    expect(host.value("reverted", "t-3")?.value).toBe(0);
  });
});

describe("a pull request that is gone", () => {
  it("is not known, with the reason, and holds up no other", async () => {
    const { github, host } = await setup();
    github.pulls.delete("acme/shop#1");
    await host.runAll();
    expect(says(host, "t-1")).toEqual(
      each(
        "github.com does not have pull request acme/shop#1, or does not show it to the credential (404)",
      ),
    );
    expect(says(host, "t-3")).toEqual(MERGED);
    expect(host.number("shipped")).toEqual({
      value: 1,
      counted: 1,
      without: 2,
    });
    expect(host.number("opened").value).toBe(3);
  });

  it("keeps no other repository from its turn when asking for all that are gone takes a whole run", async () => {
    const { github, host } = await setup();
    github.pulls.clear();
    const shipped = { at: ago(HOUR), sha: sha(9) };
    github.pull("acme/zoo#1", { created: ago(DAY), merged: shipped });
    github.commit(shipped.at, sha(9), "Animals (#1)", "acme/zoo@main");
    await host.deliver([
      ...[4, 5, 6].map((n) => delivered(`t-${n}`, ago(DAY), `acme/shop#${n}`)),
      delivered("t-9", ago(DAY), "acme/zoo#1"),
    ]);
    // Four requests take the 40 seconds a run has for asking, and six are gone.
    github.instead = () => void (host.now += 10_000);
    for (let run = 0; run < 8; run += 1) {
      await host.run();
      host.now += 15 * MINUTE;
    }
    expect(host.value("shipped", "t-9")?.value).toBe(1);
  });

  it("leaves no nought behind when the task has another that was abandoned", async () => {
    const { github, host } = await setup();
    github.pull("acme/shop#4", { created: ago(DAY), closed: ago(HOUR) });
    await host.deliver([delivered("t-1", ago(DAY), "acme/shop#4")]);
    github.pulls.delete("acme/shop#1");
    await host.runAll();
    expect(host.value("abandoned", "t-1")?.value).toBe(1);
    expect(host.value("shipped", "t-1")?.unknown).toMatch(/does not have/);
  });

  it("is told apart from a branch that is gone, of which only the revert is not known", async () => {
    const { github, host } = await setup();
    github.branches.clear();
    await host.runAll();
    expect(host.value("shipped", "t-1")?.value).toBe(1);
    expect(host.value("reverted", "t-1")?.unknown).toBe(
      "github.com does not have the commits of main in acme/shop, or does not show it to the credential (404)",
    );
  });

  it("is told apart from one of another forge, of which nothing is asked", async () => {
    const { github, host } = await setup();
    const elsewhere = delivered("t-8", ago(DAY), "acme/shop#8");
    if (elsewhere.type !== "task.delivered") throw new Error("no delivery");
    const url = "https://forge.example/acme/shop/-/merge_requests/8";
    await host.deliver([
      { ...elsewhere, pullRequest: { ...elsewhere.pullRequest, url } },
    ]);
    await host.runAll();
    expect(host.value("shipped", "t-8")?.unknown).toMatch(/not at github\.com/);
    expect(github.asked.some((path) => path.includes("8"))).toBe(false);
  });
});
